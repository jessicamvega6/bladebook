// The test email receiver (docs/specs/mvp/end-to-end-flows.md): the end-to-end flows sign up accounts whose addresses
// are on a test-only domain. SES receives that domain's mail and stores each message in one bucket, which deletes it
// after 2 days, and the flows read their codes and links from there. No mailbox password exists anywhere.
//
// The flows' own AWS access is the reader role: GitHub Actions takes it on through OpenID Connect from one GitHub
// environment, and it can list and read this bucket's mail and read the bucket's tags. Nothing else.

import { Duration, RemovalPolicy, Stack, Tags, Validations } from 'aws-cdk-lib';
import type { CfnElement } from 'aws-cdk-lib';
import * as iam from 'aws-cdk-lib/aws-iam';
import * as route53 from 'aws-cdk-lib/aws-route53';
import * as s3 from 'aws-cdk-lib/aws-s3';
import * as ses from 'aws-cdk-lib/aws-ses';
import * as sesActions from 'aws-cdk-lib/aws-ses-actions';
import * as cr from 'aws-cdk-lib/custom-resources';
import { Construct } from 'constructs';

const GITHUB_ISSUER = 'token.actions.githubusercontent.com';

/** Every stored message's key starts with this. */
export const MAIL_PREFIX = 'mail/';
/** How long a message is kept. */
export const MAIL_DAYS = 2;
/**
 * The bucket's tag that says where the environment's table came from. The flows refuse to start unless it reads
 * `seed`, since they must never run against loaded production data.
 */
export const TABLE_SOURCE_TAG = 'bladebook:table-source';

/** The bucket's name is fixed, so the flows find it without reading a stack. */
export function testMailBucketName(prefix: string, account: string): string {
  return `${prefix}-test-mail-${account}`;
}

export function testMailReaderRoleName(prefix: string): string {
  return `${prefix}-e2e-mail-reader`;
}

export interface TestMailProps {
  readonly prefix: string;
  /** The receiving domain, such as `e2e.dev.bladebook.org`. */
  readonly domain: string;
  /** The zone the domain's Mail Exchange (MX) record goes in: the domain's own, or a parent's. */
  readonly zone: route53.IHostedZone;
  /** Where the table's data came from: `seed` when it was imported from the seed file. */
  readonly tableSource: string;
  /** GitHub's name for the repository in its token's `sub`, and the one GitHub environment the reader role trusts. */
  readonly github: { readonly subjectRepo: string; readonly environment: string };
  readonly removalPolicy: RemovalPolicy;
}

export class TestMail extends Construct {
  readonly bucket: s3.Bucket;
  readonly reader: iam.Role;
  readonly ruleSetName: string;

  constructor(scope: Construct, id: string, props: TestMailProps) {
    super(scope, id);
    const stack = Stack.of(this);
    const destroy = props.removalPolicy === RemovalPolicy.DESTROY;

    // Encrypted with S3's own keys, not the aws/s3 KMS key the data buckets use: SES writes as a service, and that
    // key's policy can't be changed to let it. The bucket holds test mail only.
    this.bucket = new s3.Bucket(this, 'Bucket', {
      bucketName: testMailBucketName(props.prefix, stack.account),
      encryption: s3.BucketEncryption.S3_MANAGED,
      blockPublicAccess: s3.BlockPublicAccess.BLOCK_ALL,
      objectOwnership: s3.ObjectOwnership.BUCKET_OWNER_ENFORCED,
      enforceSSL: true,
      versioned: false,
      removalPolicy: props.removalPolicy,
      autoDeleteObjects: destroy,
      lifecycleRules: [{
        id: `delete-after-${MAIL_DAYS}-days`,
        expiration: Duration.days(MAIL_DAYS),
        abortIncompleteMultipartUploadAfter: Duration.days(1),
      }],
    });
    Tags.of(this.bucket).add(TABLE_SOURCE_TAG, props.tableSource);
    Validations.of(this.bucket).acknowledge({
      id: 'AwsSolutions-S1',
      reason: 'Test mail to made-up people, deleted after 2 days: no server access log is kept for it.',
    });

    // One receipt rule: mail to the test domain, sent over TLS, scanned, stored. Mail to any other domain isn't
    // matched by it, and SES turns it away.
    this.ruleSetName = `${props.prefix}-test-mail`;
    const ruleSet = new ses.ReceiptRuleSet(this, 'RuleSet', { receiptRuleSetName: this.ruleSetName });
    ruleSet.addRule('Store', {
      receiptRuleName: 'store',
      recipients: [props.domain],
      tlsPolicy: ses.TlsPolicy.REQUIRE,
      scanEnabled: true,
      actions: [new sesActions.S3({ bucket: this.bucket, objectKeyPrefix: MAIL_PREFIX })],
    });

    // A rule set does nothing until it's the account's active one, and an account has one active set at a time.
    // CloudFormation can't switch it, so a deploy-time call does. Deleting the stack switches it off first, since SES
    // won't delete the active set.
    const activate = new cr.AwsCustomResource(this, 'Activate', {
      installLatestAwsSdk: false,
      onUpdate: {
        service: 'SES',
        action: 'setActiveReceiptRuleSet',
        parameters: { RuleSetName: this.ruleSetName },
        physicalResourceId: cr.PhysicalResourceId.of(`active-receipt-rule-set-${this.ruleSetName}`),
      },
      onDelete: { service: 'SES', action: 'setActiveReceiptRuleSet', parameters: {} },
      policy: cr.AwsCustomResourcePolicy.fromStatements([
        new iam.PolicyStatement({ actions: ['ses:SetActiveReceiptRuleSet'], resources: ['*'] }),
      ]),
    });
    activate.node.addDependency(ruleSet);
    Validations.of(activate).acknowledge({
      id: 'AwsSolutions-IAM5[Resource::*]',
      reason: 'ses:SetActiveReceiptRuleSet can\'t be limited to a rule set. It is the role\'s only action.',
    });

    new route53.MxRecord(this, 'Mx', {
      zone: props.zone,
      recordName: props.domain,
      values: [{ priority: 10, hostName: `inbound-smtp.${stack.region}.amazonaws.com` }],
      ttl: Duration.minutes(5),
    });

    // The flows' AWS access. GitHub's OpenID Connect provider is the deploy-access stack's, which outlives this one.
    this.reader = new iam.Role(this, 'Reader', {
      roleName: testMailReaderRoleName(props.prefix),
      description: `Reads the end-to-end flows' test mail, from the GitHub environment ${props.github.environment}`,
      maxSessionDuration: Duration.hours(1),
      // Exact matches, no wildcards.
      assumedBy: new iam.WebIdentityPrincipal(`arn:aws:iam::${stack.account}:oidc-provider/${GITHUB_ISSUER}`, {
        StringEquals: {
          [`${GITHUB_ISSUER}:aud`]: 'sts.amazonaws.com',
          [`${GITHUB_ISSUER}:sub`]: `repo:${props.github.subjectRepo}:environment:${props.github.environment}`,
        },
      }),
    });
    this.reader.addToPolicy(new iam.PolicyStatement({
      actions: ['s3:ListBucket', 's3:GetBucketTagging'],
      resources: [this.bucket.bucketArn],
    }));
    this.reader.addToPolicy(new iam.PolicyStatement({
      actions: ['s3:GetObject'],
      resources: [this.bucket.arnForObjects(`${MAIL_PREFIX}*`)],
    }));
    Validations.of(this.reader).acknowledge({
      id: `AwsSolutions-IAM5[Resource::<${stack.getLogicalId(this.bucket.node.defaultChild as CfnElement)}.Arn>/${MAIL_PREFIX}*]`,
      reason: 'Every stored message in the one test mail bucket: a message\'s key is SES\'s ID for it, not known beforehand.',
    });
  }
}

/**
 * CDK's function behind `AwsCustomResource` (one per stack), whose role's managed policy and runtime CDK chooses.
 */
export function acknowledgeSdkCallFunction(stack: Stack): void {
  const sdkCall = stack.node.children.find((child) => child.node.id.startsWith('AWS679f53fac002430cb0da5b7982bd2287'));
  if (!sdkCall) throw new Error('no AwsCustomResource function: did AwsCustomResource change?');
  Validations.of(sdkCall).acknowledge(
    {
      id: 'AwsSolutions-IAM4[Policy::arn:<AWS::Partition>:iam::aws:policy/service-role/AWSLambdaBasicExecutionRole]',
      reason: 'CDK\'s deploy-time function that makes one AWS call: the basic execution role is for its own logs.',
    },
    { id: 'AwsSolutions-L1', reason: 'CDK picks this function\'s runtime; it moves with aws-cdk-lib.' },
  );
}
