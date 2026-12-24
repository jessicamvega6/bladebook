// Dev's test accounts page (`seed/accounts-page.mjs`), served on the coach website at /test-accounts/ behind a user name
// and password of its own. It shows the test accounts' shared password and the owner's test mailbox, so it is dev only:
// config.ts switches it on for dev, and bladebook-app.ts refuses it wherever data is retained.
//
// The bucket and the password are in the account stack, which outlives the application stack, so rebuilding dev's table
// changes neither. The bucket is the page's own, never the website's: the website's paths can't reach it, whatever way a
// path is spelled.

import { RemovalPolicy, Stack, Validations } from 'aws-cdk-lib';
import * as iam from 'aws-cdk-lib/aws-iam';
import * as s3 from 'aws-cdk-lib/aws-s3';
import * as secrets from 'aws-cdk-lib/aws-secretsmanager';
import { Construct } from 'constructs';

export const TEST_ACCOUNTS_PATH = '/test-accounts';
export const TEST_ACCOUNTS_USER = 'bladebook';
/** The page's one object in its bucket; seed/accounts-page.mjs uploads it. */
export const TEST_ACCOUNTS_OBJECT = 'index.html';

export class TestAccountsPage extends Construct {
  readonly bucket: s3.Bucket;
  readonly password: secrets.Secret;

  constructor(scope: Construct, id: string) {
    super(scope, id);
    // SSE-S3: CloudFront's origin access control can't decrypt with an AWS-managed KMS key.
    this.bucket = new s3.Bucket(this, 'Bucket', {
      encryption: s3.BucketEncryption.S3_MANAGED,
      blockPublicAccess: s3.BlockPublicAccess.BLOCK_ALL,
      objectOwnership: s3.ObjectOwnership.BUCKET_OWNER_ENFORCED,
      enforceSSL: true,
      versioned: false,
      removalPolicy: RemovalPolicy.DESTROY,
      autoDeleteObjects: true,
    });
    // The distribution is in the application stack, which needs this one, so it can't be named here: any distribution
    // in this account may read the page.
    this.bucket.addToResourcePolicy(new iam.PolicyStatement({
      principals: [new iam.ServicePrincipal('cloudfront.amazonaws.com')],
      actions: ['s3:GetObject'],
      resources: [this.bucket.arnForObjects(TEST_ACCOUNTS_OBJECT)],
      conditions: { ArnLike: { 'AWS:SourceArn': `arn:aws:cloudfront::${Stack.of(this).account}:distribution/*` } },
    }));
    // Letters and digits only: it is written into a CloudFront Function's code, inside quotes.
    this.password = new secrets.Secret(this, 'Password', {
      description: 'Opens dev\'s test accounts page.',
      generateSecretString: { passwordLength: 32, excludePunctuation: true },
    });
    Validations.of(this.bucket).acknowledge({
      id: 'AwsSolutions-S1',
      reason: 'Holds one dev-only page about made-up accounts, rewritten by every seed.',
    });
    Validations.of(this.password).acknowledge({
      id: 'AwsSolutions-SMG4',
      reason: 'A dev-only password with no real data behind it; a new account stack makes a new one.',
    });
  }
}

/**
 * The page's Content Security Policy. Its script and styles are inline, so they're allowed here and nowhere else on the
 * site; it can load nothing and send nothing.
 */
export const TEST_ACCOUNTS_CSP = [
  "default-src 'none'",
  "script-src 'unsafe-inline'",
  "style-src 'unsafe-inline'",
  "connect-src 'none'",
  "frame-ancestors 'none'",
  "base-uri 'none'",
  "form-action 'none'",
].join('; ');

/**
 * The end of the page's viewer-request function, after the country check: asks for the user name and password (HTTP
 * Basic, over HTTPS only), then serves the one page whatever the path. An unresolved or empty password lets no one in.
 */
export function testAccountsHandlerCode(password: string): string {
  return `var PASSWORD = '${password}';
function handler(event) {
  var request = event.request;
  if (refused(request)) { return refusal(); }
  var given = request.headers.authorization;
  var usable = PASSWORD.length > 0 && PASSWORD.indexOf('{') === -1;
  var wanted = 'Basic ' + Buffer.from('${TEST_ACCOUNTS_USER}:' + PASSWORD).toString('base64');
  if (!usable || !given || given.value !== wanted) {
    return { statusCode: 401, statusDescription: 'Unauthorized',
      headers: { 'www-authenticate': { value: 'Basic realm="BladeBook dev test accounts", charset="UTF-8"' },
        'cache-control': { value: 'no-store' }, 'x-robots-tag': { value: 'noindex, nofollow' } } };
  }
  delete request.headers.authorization;
  request.uri = '/${TEST_ACCOUNTS_OBJECT}';
  return request;
}`;
}
