// BladeBook Support's operator role and its change log (Batch 28c; FeatureDecriptions/Support.md
// 2026-12-03). `<prefix>-support-admin` is the one role the support runbooks run as: it reads and closes tickets, reads
// one account's records for the identity checks, turns two-step sign-in off and signs every session out, and moves
// closed tickets to the archive. Nothing else.
//
// Every change it can make is recorded by a CloudTrail trail, with log-file validation on, in a bucket it can't touch:
// writes to the support table and to the archive's `support-tickets/` objects as data events, the two support emails'
// sends as data events (Batch 37), and the account's write management events (Cognito's admin calls among them). Its reads aren't logged (owner, 2026-12-03).
//
// Where the trail writes: dev's own log bucket, in this stack, deleted with dev (owner, 2026-12-08). Production's goes
// to the central log bucket in the data-loading stack, built once the production account exists; until
// then production has neither the trail nor the role. The role is created after its trail (owner, 2026-12-07).
//
// Who may take it on: the owner's IAM Identity Center sign-in, named by its permission set, a deploy-time setting
// (`supportAdminPermissionSet`). Identity Center asks for the owner's MFA at sign-in; its sessions don't carry the
// `aws:MultiFactorAuthPresent` key a trust policy could check, so the MFA is Identity Center's.

import { Duration, RemovalPolicy, Stack, Validations } from 'aws-cdk-lib';
import type { CfnElement } from 'aws-cdk-lib';
import * as cloudtrail from 'aws-cdk-lib/aws-cloudtrail';
import type * as cognito from 'aws-cdk-lib/aws-cognito';
import type * as dynamodb from 'aws-cdk-lib/aws-dynamodb';
import * as iam from 'aws-cdk-lib/aws-iam';
import * as s3 from 'aws-cdk-lib/aws-s3';
import { Construct } from 'constructs';

/** Where the archived tickets go in the archive bucket (docs/runbooks/support-ticket-archive.md). */
export const SUPPORT_TICKETS_PREFIX = 'support-tickets/';

/** The two emails support-admin sends an account's login email (Batch 37; docs/runbooks/mfa-support.md steps 3, 4). */
export const SUPPORT_ACCOUNT_EMAILS = ['support-mfa-confirm', 'support-mfa-turned-off'];

/** What support-admin may do in Cognito: find the account and its groups, turn two-step sign-in off, sign it out. */
export const SUPPORT_ADMIN_COGNITO_ACTIONS = [
  'cognito-idp:ListUsers',
  'cognito-idp:AdminGetUser',
  'cognito-idp:AdminListGroupsForUser',
  'cognito-idp:AdminSetUserMFAPreference',
  'cognito-idp:AdminUserGlobalSignOut',
];

export interface SupportAdminProps {
  readonly prefix: string;
  readonly table: dynamodb.ITable;
  readonly supportTable: dynamodb.ITable;
  readonly userPool: cognito.IUserPool;
  readonly archive: s3.IBucket;
  /** The SES templates support-admin sends (Batch 37), whose sends the trail records. Unset: no email domain. */
  readonly templateArns?: string[];
  /** The IAM Identity Center permission set whose sessions may take the role on. Unset: no role, the trail only. */
  readonly permissionSet?: string;
}

/** Dev's trail, its log bucket, and support-admin. */
export class SupportAdmin extends Construct {
  readonly logBucket: s3.Bucket;
  readonly trail: cloudtrail.Trail;
  readonly role?: iam.Role;
  /** The owner's Identity Center sign-in, for the other roles only the owner takes on. */
  readonly ownerSignIn?: iam.IPrincipal;

  constructor(scope: Construct, id: string, props: SupportAdminProps) {
    super(scope, id);
    const { account } = Stack.of(this);

    // ------------------------------------------------------------------------------------------------- the log bucket
    // Dev only, deleted with dev (owner, 2026-12-08). SSE-S3: CloudTrail can't use the AWS-managed aws/s3 KMS key, and
    // architecture.md §7 rules out a customer-managed one. support-admin has no permission on it.
    this.logBucket = new s3.Bucket(this, 'LogBucket', {
      encryption: s3.BucketEncryption.S3_MANAGED,
      blockPublicAccess: s3.BlockPublicAccess.BLOCK_ALL,
      objectOwnership: s3.ObjectOwnership.BUCKET_OWNER_ENFORCED,
      enforceSSL: true,
      versioned: false,
      removalPolicy: RemovalPolicy.DESTROY,
      autoDeleteObjects: true,
    });
    Validations.of(this.logBucket).acknowledge({
      id: 'AwsSolutions-S1',
      reason: 'It holds the trail\'s own logs; access logs of the log bucket would only log the trail writing them.',
    });

    // ---------------------------------------------------------------------------------------------------- the trail
    this.trail = new cloudtrail.Trail(this, 'Trail', {
      trailName: `${props.prefix}-support-changes`,
      bucket: this.logBucket,
      enableFileValidation: true,
      isMultiRegionTrail: false,
      includeGlobalServiceEvents: true,
      sendToCloudWatchLogs: false,
    });
    const field = (name: string, op: Record<string, string[]>) => ({ Field: name, ...op });
    const cfnTrail = this.trail.node.defaultChild as cloudtrail.CfnTrail;
    // CloudTrail takes basic or advanced selectors, not both: CDK writes an empty basic list, so it goes.
    cfnTrail.addPropertyDeletionOverride('EventSelectors');
    cfnTrail.addPropertyOverride('AdvancedEventSelectors', [
      {
        Name: 'Writes to the support table',
        FieldSelectors: [
          field('eventCategory', { Equals: ['Data'] }),
          field('resources.type', { Equals: ['AWS::DynamoDB::Table'] }),
          field('resources.ARN', { Equals: [props.supportTable.tableArn] }),
          field('readOnly', { Equals: ['false'] }),
        ],
      },
      {
        Name: 'Archived tickets written or restored',
        FieldSelectors: [
          field('eventCategory', { Equals: ['Data'] }),
          field('resources.type', { Equals: ['AWS::S3::Object'] }),
          field('resources.ARN', { StartsWith: [`${props.archive.bucketArn}/${SUPPORT_TICKETS_PREFIX}`] }),
          field('readOnly', { Equals: ['false'] }),
        ],
      },
      // The support emails to an account (Batch 37): an SES send is a data event, logged against its template.
      ...(props.templateArns?.length ? [{
        Name: 'Support emails and legal notices sent',
        FieldSelectors: [
          field('eventCategory', { Equals: ['Data'] }),
          field('resources.type', { Equals: ['AWS::SES::Template'] }),
          field('resources.ARN', { Equals: props.templateArns }),
        ],
      }] : []),
      {
        // Cognito's admin calls (turning two-step sign-in off, signing out) are write management events.
        Name: 'Write management events',
        FieldSelectors: [
          field('eventCategory', { Equals: ['Management'] }),
          field('readOnly', { Equals: ['false'] }),
        ],
      },
    ]);

    if (!props.permissionSet) return;

    // ------------------------------------------------------------------------------------------------ support-admin
    if (!/^[\w+=,.@-]{1,32}$/.test(props.permissionSet)) {
      throw new Error(`supportAdminPermissionSet must be a permission set's name; got ${props.permissionSet}`);
    }
    this.ownerSignIn = new iam.AccountRootPrincipal().withConditions({
      ArnLike: {
        'aws:PrincipalArn':
          `arn:aws:iam::${account}:role/aws-reserved/sso.amazonaws.com/*AWSReservedSSO_${props.permissionSet}_*`,
      },
    });
    const role = new iam.Role(this, 'Role', {
      roleName: `${props.prefix}-support-admin`,
      description: 'support-admin: the support runbooks only. Every change it makes is in the support-changes trail (Batch 28c).',
      maxSessionDuration: Duration.hours(1),
      assumedBy: this.ownerSignIn,
    });
    this.role = role;
    role.node.addDependency(this.trail); // never without its change log (owner, 2026-12-07)

    const statements = [
      new iam.PolicyStatement({
        sid: 'Tickets',
        actions: ['dynamodb:GetItem', 'dynamodb:Query', 'dynamodb:PutItem', 'dynamodb:UpdateItem', 'dynamodb:DeleteItem'],
        resources: [props.supportTable.tableArn],
        conditions: { 'ForAllValues:StringEquals': { 'dynamodb:LeadingKeys': ['SUPPORT'] } },
      }),
      // The identity checks: one account's items, read only (docs/runbooks/mfa-support.md step 2).
      new iam.PolicyStatement({
        sid: 'IdentityChecks',
        actions: ['dynamodb:GetItem', 'dynamodb:Query'],
        resources: [props.table.tableArn],
        conditions: { 'ForAllValues:StringLike': { 'dynamodb:LeadingKeys': ['CLIENT#*', 'COACH#*'] } },
      }),
      new iam.PolicyStatement({
        sid: 'TwoStepSignIn',
        actions: SUPPORT_ADMIN_COGNITO_ACTIONS,
        resources: [props.userPool.userPoolArn],
      }),
      new iam.PolicyStatement({
        sid: 'ArchivedTickets',
        actions: ['s3:PutObject', 's3:GetObject', 's3:RestoreObject'],
        resources: [`${props.archive.bucketArn}/${SUPPORT_TICKETS_PREFIX}*`],
      }),
      new iam.PolicyStatement({
        sid: 'ArchivedTicketsList',
        actions: ['s3:ListBucket'],
        resources: [props.archive.bucketArn],
        conditions: { StringLike: { 's3:prefix': [`${SUPPORT_TICKETS_PREFIX}*`] } },
      }),
    ];
    const policy = new iam.Policy(this, 'Policy', { statements });
    policy.attachToRole(role);
    Validations.of(policy).acknowledge({
      id: `AwsSolutions-IAM5[Resource::<${Stack.of(this).getLogicalId(props.archive.node.defaultChild as CfnElement)}.Arn>/${SUPPORT_TICKETS_PREFIX}*]`,
      reason: 'The archive\'s support-tickets/ objects only; tickets are named by their ID when archived.',
    });
  }
}
