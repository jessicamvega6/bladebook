// The application stack: built after the account stack, destroyed when dev's work is done.
// Batch 17a holds the websites, the data buckets and access log, SES and
// the firewall. Batch 17b adds the table (built from the seed import), the API, the functions,
// the event backbone and the scheduled jobs.

import { CfnOutput, Stack, Validations } from 'aws-cdk-lib';
import type { CfnElement } from 'aws-cdk-lib';
import type { StackProps } from 'aws-cdk-lib';
import type * as cognito from 'aws-cdk-lib/aws-cognito';
import type * as s3 from 'aws-cdk-lib/aws-s3';
import * as route53 from 'aws-cdk-lib/aws-route53';
import * as ses from 'aws-cdk-lib/aws-ses';
import type { Construct } from 'constructs';
import { dataRemovalPolicy, resourcePrefix } from './config.ts';
import type { EnvConfig } from './config.ts';
import { DataBuckets } from './data-buckets.ts';
import { Firewall } from './firewall.ts';
import { Alarms } from './alarms.ts';
import { MorningDashboard } from './dashboard.ts';
import { Api } from './api.ts';
import { Consumers } from './consumers.ts';
import { Jobs } from './jobs.ts';
import { Email } from './email.ts';
import { LEGAL_NOTICE_EMAILS, LegalNotice } from './legal-notice.ts';
import { SUPPORT_ACCOUNT_EMAILS, SupportAdmin } from './support-admin.ts';
import { BladebookTable, SupportTable } from './table.ts';
import { TenantRoles } from './tenant-roles.ts';
import type { TestAccountsPage } from './test-accounts-page.ts';
import { acknowledgeSdkCallFunction, TestMail } from './test-mail.ts';
import { siteFiles, Website } from './website.ts';

export interface AppStackProps extends StackProps {
  readonly cfg: EnvConfig;
  readonly userPool: cognito.IUserPool;
  readonly coachAppClient: cognito.IUserPoolClient;
  readonly familyAppClient: cognito.IUserPoolClient;
  /** Dev: the account stack's seed bucket, which the table is imported from. */
  readonly seedBucket?: s3.IBucket;
  /** Dev: the account stack's test accounts page, served on the coach website. */
  readonly testAccountsPage?: TestAccountsPage;
  /** I26: the owner's phone for pages, and an address while US texts can't be sent. Deploy-time settings. */
  readonly pagePhone?: string;
  readonly pageEmail?: string;
  /** BladeBook Support (Batch 28b): where tickets are emailed. A deploy-time setting, never in the repository. */
  readonly supportMailbox?: string;
  /** Batch 28c: the IAM Identity Center permission set whose sessions may take on support-admin. Deploy-time. */
  readonly supportAdminPermissionSet?: string;
}

export class AppStack extends Stack {
  readonly coachSite: Website;
  readonly familySite: Website;
  readonly data: DataBuckets;
  readonly firewall?: Firewall;
  readonly table: BladebookTable;
  readonly supportTable: SupportTable;
  readonly supportAdmin?: SupportAdmin;
  readonly tenants: TenantRoles;
  readonly email?: Email;
  readonly api: Api;
  readonly consumers: Consumers;
  readonly jobs: Jobs;
  readonly alarms?: Alarms;
  readonly morning: MorningDashboard;
  readonly testMail?: TestMail;

  constructor(scope: Construct, id: string, props: AppStackProps) {
    super(scope, id, props);
    const { cfg } = props;
    const prefix = resourcePrefix(cfg);
    if (this.region !== 'us-east-1') {
      // The websites' certificates are made in this stack, and CloudFront only reads us-east-1's.
      throw new Error(`${id} must be in us-east-1 (CloudFront certificates); got ${this.region}`);
    }
    const removalPolicy = dataRemovalPolicy(cfg);

    const zones = new Map<string, route53.IHostedZone>();
    const zoneFor = (name: string, zoneId?: string): route53.IHostedZone => {
      let zone = zones.get(name);
      if (!zone) {
        // The zones are made by hand and outlive every build, so they're looked up.
        zone = zoneId
          ? route53.HostedZone.fromHostedZoneAttributes(this, `Zone-${name}`, { hostedZoneId: zoneId, zoneName: name })
          : route53.HostedZone.fromLookup(this, `Zone-${name}`, { domainName: name });
        zones.set(name, zone);
      }
      return zone;
    };

    this.data = new DataBuckets(this, 'Data', { prefix, removalPolicy });

    if (cfg.seedImport && !props.seedBucket) throw new Error(`${id}: seedImport needs the account stack's seed bucket`);
    this.table = new BladebookTable(this, 'Table', {
      tableName: prefix,
      removalPolicy,
      ...(cfg.seedImport ? { seedBucket: props.seedBucket } : {}),
    });

    // BladeBook Support's tickets, in a table of their own so the main table's backups leave them out (Batch 28c).
    this.supportTable = new SupportTable(this, 'SupportTable', { tableName: `${prefix}-support`, removalPolicy });

    // The database gate (ADR-MASTER §16): the API functions reach the tables only through these.
    this.tenants = new TenantRoles(this, 'Tenants', {
      table: this.table.table,
      supportTable: this.supportTable.table,
      ...(cfg.gateTest ? { gateTest: { prefix } } : {}),
    });

    // SES's templates and sending addresses (ADR-MASTER §13); none until the environment has an email domain.
    this.email = cfg.emailDomain ? new Email(this, 'Email', { domain: cfg.emailDomain.name }) : undefined;

    this.api = new Api(this, 'Api', {
      prefix,
      table: this.table.table,
      supportTable: this.supportTable.table,
      tenants: this.tenants,
      accessLog: this.data.accessLog,
      userPool: props.userPool,
      issuer: `https://cognito-idp.${this.region}.amazonaws.com/${props.userPool.userPoolId}`,
      coachAppClientId: props.coachAppClient.userPoolClientId,
      familyAppClientId: props.familyAppClient.userPoolClientId,
      coachSiteUrl: `https://${cfg.sites.coach.host}`,
      familySiteUrl: `https://${cfg.sites.family.host}`,
      ...(this.email ? { mail: { from: this.email.from, noReply: this.email.noReply } } : {}),
      ...(props.supportMailbox ? { supportMailbox: props.supportMailbox } : {}),
      removalPolicy,
    });
    // api-coach sends two emails itself: the business-email confirmation (ADR-MASTER §2, I9) and a coach's
    // support ticket (Batch 28b). api-client sends only a family's support ticket.
    this.email?.sendOnly(this.tenants.apiCoachRole, ['business-email-confirmation', 'support-ticket']);
    this.email?.sendOnly(this.tenants.apiClientRole, ['support-ticket']);

    // The event backbone: stream → Pipe → bus → one rule and consumer per event (ADR-MASTER §2, §3, I6).
    this.consumers = new Consumers(this, 'Consumers', {
      prefix,
      table: this.table.table,
      accessLog: this.data.accessLog,
      archive: this.data.archive,
      coachSiteUrl: `https://${cfg.sites.coach.host}`,
      familySiteUrl: `https://${cfg.sites.family.host}`,
      ...(this.email ? { email: this.email } : {}),
      removalPolicy,
    });

    // The scheduled jobs, on EventBridge Scheduler (ADR-MASTER §2, §14).
    this.jobs = new Jobs(this, 'Jobs', {
      prefix,
      table: this.table.table,
      accessLog: this.data.accessLog,
      coachSiteUrl: `https://${cfg.sites.coach.host}`,
      familySiteUrl: `https://${cfg.sites.family.host}`,
      ...(this.email ? { email: this.email } : {}),
      unpaidThresholdDays: cfg.unpaidThresholdDays,
      scheduleChange: this.consumers.functions.get('consumer-schedule-change')!,
      removalPolicy,
    });

    // What pages the owner (ADR-MASTER §16, §19; I25, I26): production always, dev only with `-c alarms=on`.
    if (cfg.alarms) {
      this.alarms = new Alarms(this, 'Alarms', {
        prefix,
        ...(props.pagePhone ? { pagePhone: props.pagePhone } : {}),
        ...(props.pageEmail ? { pageEmail: props.pageEmail } : {}),
        consumers: this.consumers.functions,
        consumerDeadLetters: this.consumers.deadLetters,
        jobs: this.jobs.functions,
        jobDeadLetters: this.jobs.deadLetters,
        pipe: this.consumers.pipe,
        pipeDeadLetters: this.consumers.pipeDeadLetters,
        ttlArchiver: this.consumers.ttlArchiver,
        accessLog: this.data.accessLog,
        restApi: this.api.restApi,
        apis: [this.api.apiCoach, this.api.apiClient],
        postConfirmationName: `${prefix}-auth-post-confirmation`,
        // Production only (I26): in dev, switching alarms on proves them; the up-check costs per check.
        ...(cfg.retainData ? { upCheck: { siteHost: cfg.sites.coach.host, apiHost: cfg.sites.coach.host } } : {}),
      });
    }

    // The morning dashboard, in every environment (owner, 2026-12-08; Batch 32); its Pages panel only with the alarms.
    this.morning = new MorningDashboard(this, 'Morning', {
      prefix,
      consumers: this.consumers.functions,
      consumerDeadLetters: this.consumers.deadLetters,
      jobs: this.jobs.functions,
      jobDeadLetters: this.jobs.deadLetters,
      restApi: this.api.restApi,
      apis: new Map([['api-coach', this.api.apiCoach], ['api-client', this.api.apiClient]]),
      ...(this.alarms ? { pages: [...this.alarms.paging.values()] } : {}),
    });

    this.coachSite = new Website(this, 'CoachSite', {
      site: cfg.sites.coach,
      zone: zoneFor(cfg.sites.coach.zoneName, cfg.sites.coach.zoneId),
      noindex: cfg.noindex,
      csp: cfg.csp,
      removalPolicy,
      api: this.api,
      files: siteFiles(this, 'coach'),
      signIn: { userPoolId: props.userPool.userPoolId, appClientId: props.coachAppClient.userPoolClientId },
      ...(props.testAccountsPage ? { testAccountsPage: props.testAccountsPage } : {}),
    });
    this.familySite = new Website(this, 'FamilySite', {
      site: cfg.sites.family,
      zone: zoneFor(cfg.sites.family.zoneName, cfg.sites.family.zoneId),
      noindex: cfg.noindex,
      csp: cfg.csp,
      removalPolicy,
      api: this.api,
      files: siteFiles(this, 'family'),
      signIn: { userPoolId: props.userPool.userPoolId, appClientId: props.familyAppClient.userPoolClientId },
    });
    acknowledgeSiteUpload(this, [this.coachSite.bucket, this.familySite.bucket]);


    if (cfg.emailDomain) {
      // DKIM records go in the zone; the identity starts in the SES sandbox.
      new ses.EmailIdentity(this, 'EmailIdentity', {
        identity: ses.Identity.publicHostedZone(zoneFor(cfg.emailDomain.name, cfg.emailDomain.zoneId)),
      });
    }

    if (cfg.testMail) {
      const mailZone = cfg.emailDomain;
      if (!mailZone || !(cfg.testMail.domain === mailZone.name || cfg.testMail.domain.endsWith(`.${mailZone.name}`))) {
        throw new Error(`${cfg.envName}: testMail.domain must be emailDomain's name or under it, so SES has verified it`);
      }
      this.testMail = new TestMail(this, 'TestMail', {
        prefix,
        domain: cfg.testMail.domain,
        zone: zoneFor(mailZone.name, mailZone.zoneId),
        tableSource: cfg.seedImport ? 'seed' : 'live',
        github: { subjectRepo: cfg.github.subjectRepo, environment: cfg.testMail.githubEnvironment },
        removalPolicy,
      });
      acknowledgeSdkCallFunction(this);
      new CfnOutput(this, 'TestMailBucketName', { value: this.testMail.bucket.bucketName });
      new CfnOutput(this, 'TestMailReaderRoleArn', { value: this.testMail.reader.roleArn });
    }

    if (cfg.waf.enabled) {
      this.firewall = new Firewall(this, 'Firewall', { name: prefix, mode: cfg.waf.mode, originSecret: this.api.originSecret, removalPolicy });
      this.firewall.associate('UserPoolAssociation', props.userPool.userPoolArn);
      this.firewall.associate('ApiAssociation', this.api.restApi.deploymentStage.stageArn);
    }

    new CfnOutput(this, 'TableName', { value: this.table.table.tableName });
    new CfnOutput(this, 'SupportTableName', { value: this.supportTable.table.tableName });
    new CfnOutput(this, 'CoachTenantRoleArn', { value: this.tenants.coachTenant.roleArn });
    new CfnOutput(this, 'ClientTenantRoleArn', { value: this.tenants.clientTenant.roleArn });
    new CfnOutput(this, 'CodeLookupRoleArn', { value: this.tenants.codeLookup.roleArn });
    new CfnOutput(this, 'SupportTicketWriterRoleArn', { value: this.tenants.supportTicketWriter.roleArn });

    // BladeBook Support's operator role and its change log (Batch 28c). Dev only for now: its own trail, deleted with
    // it (owner, 2026-12-08). Production's waits for the central log bucket.
    if (cfg.supportTrail === 'own') {
      this.supportAdmin = new SupportAdmin(this, 'SupportAdmin', {
        prefix,
        table: this.table.table,
        supportTable: this.supportTable.table,
        userPool: props.userPool,
        archive: this.data.archive,
        ...(this.email ? { templateArns: this.email.templateArns([...SUPPORT_ACCOUNT_EMAILS, ...LEGAL_NOTICE_EMAILS]) } : {}),
        ...(props.supportAdminPermissionSet ? { permissionSet: props.supportAdminPermissionSet } : {}),
      });
      if (this.supportAdmin.role) new CfnOutput(this, 'SupportAdminRoleArn', { value: this.supportAdmin.role.roleArn });
      // support-admin sends the account its two emails itself, from support@ only (Batch 37; owner, 2026-12-16).
      if (this.supportAdmin.role && this.email) {
        this.email.sendOnly(this.supportAdmin.role, SUPPORT_ACCOUNT_EMAILS, this.email.supportFrom);
        new CfnOutput(this, 'SupportEmailFrom', { value: this.email.supportFrom });
      }
      // The notice of a change to the terms or a privacy policy. From support@, so a reply asking to close the account
      // reaches the support mailbox. After the change log, like support-admin.
      if (this.supportAdmin.ownerSignIn && this.email) {
        const legalNotice = new LegalNotice(this, 'LegalNotice', {
          prefix, table: this.table.table, userPool: props.userPool, trustedBy: this.supportAdmin.ownerSignIn,
        });
        legalNotice.role.node.addDependency(this.supportAdmin.trail);
        this.email.sendOnly(legalNotice.role, LEGAL_NOTICE_EMAILS, this.email.supportFrom);
        new CfnOutput(this, 'LegalNoticeRoleArn', { value: legalNotice.role.roleArn });
      }
      if (props.supportMailbox) new CfnOutput(this, 'SupportMailbox', { value: props.supportMailbox });
      new CfnOutput(this, 'ArchiveBucketName', { value: this.data.archive.bucketName });
      new CfnOutput(this, 'UserPoolId', { value: props.userPool.userPoolId });
    }
    if (this.tenants.gateTest) new CfnOutput(this, 'GateTestRoleArn', { value: this.tenants.gateTest.roleArn });
    new CfnOutput(this, 'CoachSiteUrl', { value: `https://${cfg.sites.coach.host}/` });
    new CfnOutput(this, 'FamilySiteUrl', { value: `https://${cfg.sites.family.host}/` });
    new CfnOutput(this, 'CoachSiteBucket', { value: this.coachSite.bucket.bucketName });
    new CfnOutput(this, 'FamilySiteBucket', { value: this.familySite.bucket.bucketName });
  }
}

/**
 * CDK's own upload function (one per stack, behind both websites' `BucketDeployment`s), whose role CDK writes. Its
 * findings, with the reasons (every finding has a written reason).
 */
function acknowledgeSiteUpload(stack: Stack, buckets: s3.IBucket[]): void {
  const upload = stack.node.children.find((child) => child.node.id.startsWith('Custom::CDKBucketDeployment'));
  if (!upload) throw new Error('no site upload function: did BucketDeployment change?');
  const reason = 'CDK\'s BucketDeployment function, which copies the built website from CDK\'s asset bucket into the site '
    + 'bucket and clears CloudFront\'s copies (17c). Its role is written by CDK, limited to those two buckets and invalidations.';
  Validations.of(upload).acknowledge(
    { id: 'AwsSolutions-IAM4[Policy::arn:<AWS::Partition>:iam::aws:policy/service-role/AWSLambdaBasicExecutionRole]', reason },
    ...['s3:Abort*', 's3:DeleteObject*', 's3:GetBucket*', 's3:GetObject*', 's3:List*']
      .map((action) => ({ id: `AwsSolutions-IAM5[Action::${action}]`, reason })),
    { id: 'AwsSolutions-IAM5[Resource::*]', reason: `${reason} CloudFront invalidations can't be limited to a distribution.` },
    { id: `AwsSolutions-IAM5[Resource::arn:<AWS::Partition>:s3:::cdk-hnb659fds-assets-${stack.account}-${stack.region}/*]`, reason },
    ...buckets.map((bucket) => ({
      id: `AwsSolutions-IAM5[Resource::<${stack.getLogicalId(bucket.node.defaultChild as CfnElement)}.Arn>/*]`, reason,
    })),
    { id: 'AwsSolutions-L1', reason: 'CDK picks the upload function\'s runtime; it moves with aws-cdk-lib.' },
  );
}
