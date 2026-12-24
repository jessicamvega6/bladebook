// One website: a private S3 bucket behind its own CloudFront distribution on its own host.
// The coach and family websites are separate hosts (owner, 2026-11-16) so the browser keeps
// each site's sign-in apart from the other's.
//
// The /api/* behaviour sends API calls to API Gateway on the same host, with the origin secret (I1). Both
// behaviours refuse visitors outside the United States with a CloudFront Function.
// The built website is uploaded by the stack itself (Batch 17c): see `Website`'s upload below.

import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Duration, RemovalPolicy, Stack, Validations } from 'aws-cdk-lib';
import * as acm from 'aws-cdk-lib/aws-certificatemanager';
import * as cloudfront from 'aws-cdk-lib/aws-cloudfront';
import * as origins from 'aws-cdk-lib/aws-cloudfront-origins';
import * as route53 from 'aws-cdk-lib/aws-route53';
import * as targets from 'aws-cdk-lib/aws-route53-targets';
import * as s3 from 'aws-cdk-lib/aws-s3';
import * as s3deploy from 'aws-cdk-lib/aws-s3-deployment';
import { Construct } from 'constructs';
import type { SiteConfig } from './config.ts';
import type { Api } from './api.ts';
import { ORIGIN_HEADER, STAGE } from './api.ts';
import { TEST_ACCOUNTS_CSP, TEST_ACCOUNTS_PATH, testAccountsHandlerCode } from './test-accounts-page.ts';
import type { TestAccountsPage } from './test-accounts-page.ts';

export interface WebsiteProps {
  readonly site: SiteConfig;
  readonly zone: route53.IHostedZone;
  readonly noindex: boolean;
  readonly csp: 'report-only' | 'enforce';
  readonly removalPolicy: RemovalPolicy;
  /** Sends `/api/*` to the API. */
  readonly api?: Api;
  /** The built website to upload: a folder from `siteFiles`. */
  readonly files: string;
  /**
   * What the website's sign-in forms need, uploaded as its `config.json` (I32's batch, 18): CI builds one
   * copy of the websites for every environment, so the user pool can't be built in. Public, as any browser app's are.
   */
  readonly signIn: { readonly userPoolId: string; readonly appClientId: string };
  /** Dev's coach website only: the test accounts page, behind its own password. */
  readonly testAccountsPage?: TestAccountsPage;
}

/** The website's `config.json`, read by `web/src/shared/auth/config.ts` before anything signs in. */
export function siteConfig(region: string, signIn: WebsiteProps['signIn']): Record<string, string> {
  return { region, userPoolId: signIn.userPoolId, appClientId: signIn.appClientId };
}

/**
 * The Content Security Policy (I17; ADR-MASTER section 1): BladeBook's own files only, plus Cognito, which the sign-in
 * forms call directly. No inline scripts or styles (the built pages have none), no framing, plugins, base
 * changes or forms posting elsewhere. Fonts are BladeBook's own (Figtree, web/src/shared/styles/fonts.css).
 */
export function contentSecurityPolicy(region: string): string {
  return [
    "default-src 'self'",
    "script-src 'self'",
    "style-src 'self'",
    "img-src 'self' data:",
    "font-src 'self'",
    `connect-src 'self' https://cognito-idp.${region}.amazonaws.com`,
    "manifest-src 'self'",
    "worker-src 'self'",
    "frame-src 'none'",
    "frame-ancestors 'none'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
  ].join('; ');
}

/** Hashed file names change with their content, so a browser may keep them a year. */
export const ASSET_CACHE = 'public, max-age=31536000, immutable';
/** Pages and rinkside's service worker keep their names, so they're checked again on every visit. */
export const PAGE_CACHE = 'no-cache';

/**
 * The built website, `web/dist-sites/<site>/` from `npm run build` (web/scripts/sites.mjs, I14). Like the Lambda packages, a
 * deploy can't ship without it; the deploy workflow puts the tagged release's copy there. The tests use a stand-in.
 */
export function siteFiles(scope: Construct, site: 'coach' | 'family'): string {
  const here = dirname(fileURLToPath(import.meta.url));
  if (scope.node.tryGetContext('bladebook:placeholderCode')) return join(here, '../test/placeholder-site');
  const dir = join(here, '../../web/dist-sites', site);
  if (!existsSync(join(dir, 'index.html'))) {
    throw new Error(`${dir} is missing: build the websites first (cd web && npm ci && npm run build)`);
  }
  return dir;
}

/** The header the API's firewall counts by: the visitor's address, written by CloudFront, never the visitor (I1). */
export const VIEWER_IP_HEADER = 'x-bladebook-viewer-ip';

/**
 * Where BladeBook is open, by CloudFront's country code: the 50 states and DC, which CloudFront reports as `US`.
 * The territories have their own codes and are refused (owner, 2026-11-17).
 */
export const ALLOWED_COUNTRIES = ['US'] as const;

export const REFUSAL_MESSAGE =
  'BladeBook is only available in the United States. If you\'re travelling, you can use it again when you\'re back.';

/**
 * The start of each viewer-request function: refuses a visitor outside the allowed countries. No country header means
 * CloudFront wasn't asked to pass it, so the visitor is refused too: a mistake shows at once instead of letting
 * everyone in. `api`: a short JSON answer; otherwise a plain page.
 */
function countryCheck(api: boolean): string {
  const body = api
    ? JSON.stringify(JSON.stringify({ message: REFUSAL_MESSAGE }))
    : JSON.stringify(refusalPage());
  const type = api ? 'application/json' : 'text/html; charset=utf-8';
  return `var ALLOWED = ${JSON.stringify(ALLOWED_COUNTRIES)};
function refused(request) {
  var c = request.headers['cloudfront-viewer-country'];
  return !c || ALLOWED.indexOf(c.value) === -1;
}
function refusal() {
  return { statusCode: 403, statusDescription: 'Forbidden',
    headers: { 'content-type': { value: '${type}' }, 'cache-control': { value: 'no-store' } },
    body: { encoding: 'text', data: ${body} } };
}
`;
}

function refusalPage(): string {
  const message = REFUSAL_MESSAGE;
  return '<!doctype html><html lang="en"><head><meta charset="utf-8">'
    + '<meta name="viewport" content="width=device-width, initial-scale=1"><title>BladeBook</title>'
    + '<style>body{font-family:system-ui,sans-serif;margin:0;padding:48px 16px;background:#fff;color:#1b2733}'
    + 'main{max-width:32rem;margin:0 auto}h1{font-size:1.5rem}p{font-size:1.125rem;line-height:1.5}'
    + '@media (prefers-color-scheme:dark){body{background:#10171f;color:#e6edf3}}</style></head>'
    + `<body><main><h1>BladeBook</h1><p>${message}</p></main></body></html>`;
}

/** The site paths' viewer-request function: the country check, then each app's index.html for its pages. */
export function siteRequestCode(appRoots: readonly string[]): string {
  const start = 'function handler(event) {\n  var request = event.request;\n';
  const routing = spaRoutingCode(appRoots);
  if (!routing.includes(start)) throw new Error('spaRoutingCode changed: put the country check back in siteRequestCode');
  return countryCheck(false) + routing.replace(start, `${start}  if (refused(request)) { return refusal(); }\n`);
}

/**
 * The /api/* viewer-request function: the country check, then the visitor's address into `VIEWER_IP_HEADER`,
 * overwriting anything sent, and any origin header the visitor sent removed (CloudFront adds the real one).
 */
export function apiRequestCode(): string {
  return countryCheck(true) + `function handler(event) {
  var request = event.request;
  if (refused(request)) { return refusal(); }
  request.headers['${VIEWER_IP_HEADER}'] = { value: event.viewer.ip };
  delete request.headers['${ORIGIN_HEADER}'];
  return request;
}`;
}

/**
 * CloudFront Function (viewer request): a path with no file extension is a page of one of the
 * single-page apps, so it is served that app's index.html. Exported for the tests.
 */
export function spaRoutingCode(appRoots: readonly string[]): string {
  for (const root of appRoots) {
    if (!root.startsWith('/') || !root.endsWith('/')) {
      throw new Error(`app root must start and end with '/': ${root}`);
    }
  }
  return `var ROOTS = ${JSON.stringify(appRoots)};
function handler(event) {
  var request = event.request;
  var uri = request.uri;
  var lastSlash = uri.lastIndexOf('/');
  if (uri.indexOf('.', lastSlash) !== -1) { return request; }
  for (var i = 0; i < ROOTS.length; i++) {
    var root = ROOTS[i];
    if (uri === root.slice(0, -1) || uri.indexOf(root) === 0) {
      request.uri = root + 'index.html';
      return request;
    }
  }
  return request;
}`;
}

/** The test accounts page's viewer-request function: the country check, then its own user name and password. */
export function testAccountsRequestCode(password: string): string {
  return countryCheck(false) + testAccountsHandlerCode(password);
}

export class Website extends Construct {
  readonly bucket: s3.Bucket;
  readonly distribution: cloudfront.Distribution;

  constructor(scope: Construct, id: string, props: WebsiteProps) {
    super(scope, id);
    const { site, zone } = props;

    // SSE-S3, not aws/s3: CloudFront's origin access control can't decrypt with an
    // AWS-managed KMS key. The bucket holds only the public build.
    this.bucket = new s3.Bucket(this, 'Bucket', {
      encryption: s3.BucketEncryption.S3_MANAGED,
      blockPublicAccess: s3.BlockPublicAccess.BLOCK_ALL,
      objectOwnership: s3.ObjectOwnership.BUCKET_OWNER_ENFORCED,
      enforceSSL: true,
      versioned: false,
      removalPolicy: props.removalPolicy,
      autoDeleteObjects: props.removalPolicy === RemovalPolicy.DESTROY,
    });

    // CloudFront's certificates must be in us-east-1; the stack's region is checked there.
    const certificate = new acm.Certificate(this, 'Certificate', {
      domainName: site.host,
      validation: acm.CertificateValidation.fromDns(zone),
    });

    const headers = new cloudfront.ResponseHeadersPolicy(this, 'Headers', {
      comment: `${site.host} security headers`,
      securityHeadersBehavior: {
        strictTransportSecurity: {
          accessControlMaxAge: Duration.days(730),
          includeSubdomains: true,
          override: true,
        },
        contentTypeOptions: { override: true },
        frameOptions: { frameOption: cloudfront.HeadersFrameOption.DENY, override: true },
        referrerPolicy: {
          referrerPolicy: cloudfront.HeadersReferrerPolicy.STRICT_ORIGIN_WHEN_CROSS_ORIGIN,
          override: true,
        },
        ...(props.csp === 'enforce'
          ? { contentSecurityPolicy: { contentSecurityPolicy: contentSecurityPolicy(Stack.of(this).region), override: true } }
          : {}),
      },
      customHeadersBehavior: {
        customHeaders: [
          { header: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=()', override: true },
          ...(props.noindex ? [{ header: 'X-Robots-Tag', value: 'noindex, nofollow', override: true }] : []),
          ...(props.csp === 'report-only'
            ? [{ header: 'Content-Security-Policy-Report-Only', value: contentSecurityPolicy(Stack.of(this).region), override: true }]
            : []),
        ],
      },
    });

    const routing = new cloudfront.Function(this, 'SpaRouting', {
      runtime: cloudfront.FunctionRuntime.JS_2_0,
      code: cloudfront.FunctionCode.fromInline(siteRequestCode(site.appRoots)),
      comment: `${site.host}: US only; serve each app's index.html for its pages`,
    });
    // A viewer-request function sees the country only if a policy passes it on (S3 ignores it).
    const country = new cloudfront.OriginRequestPolicy(this, 'Country', {
      comment: `${site.host}: pass the visitor's country, for the US-only check`,
      headerBehavior: cloudfront.OriginRequestHeaderBehavior.allowList('CloudFront-Viewer-Country'),
    });

    this.distribution = new cloudfront.Distribution(this, 'Distribution', {
      comment: site.host,
      domainNames: [site.host],
      certificate,
      minimumProtocolVersion: cloudfront.SecurityPolicyProtocol.TLS_V1_2_2021,
      httpVersion: cloudfront.HttpVersion.HTTP2_AND_3,
      priceClass: cloudfront.PriceClass.PRICE_CLASS_100,
      defaultRootObject: 'index.html',
      defaultBehavior: {
        origin: origins.S3BucketOrigin.withOriginAccessControl(this.bucket),
        viewerProtocolPolicy: cloudfront.ViewerProtocolPolicy.REDIRECT_TO_HTTPS,
        allowedMethods: cloudfront.AllowedMethods.ALLOW_GET_HEAD,
        cachePolicy: cloudfront.CachePolicy.CACHING_OPTIMIZED,
        originRequestPolicy: country,
        responseHeadersPolicy: headers,
        functionAssociations: [{ function: routing, eventType: cloudfront.FunctionEventType.VIEWER_REQUEST }],
      },
    });

    if (props.api) {
      const apiRequest = new cloudfront.Function(this, 'ApiRequest', {
        runtime: cloudfront.FunctionRuntime.JS_2_0,
        code: cloudfront.FunctionCode.fromInline(apiRequestCode()),
        comment: `${site.host}/api: US only; pass the visitor's address to the firewall`,
      });
      const { restApi, originSecret } = props.api;
      this.distribution.addBehavior('/api/*', new origins.HttpOrigin(
        `${restApi.restApiId}.execute-api.${Stack.of(this).region}.amazonaws.com`, {
          originPath: `/${STAGE}`,
          protocolPolicy: cloudfront.OriginProtocolPolicy.HTTPS_ONLY,
          // A CloudFormation dynamic reference: the value isn't in the template.
          customHeaders: { [ORIGIN_HEADER]: originSecret.secretValue.unsafeUnwrap() },
        }), {
        viewerProtocolPolicy: cloudfront.ViewerProtocolPolicy.HTTPS_ONLY,
        allowedMethods: cloudfront.AllowedMethods.ALLOW_ALL,
        cachePolicy: cloudfront.CachePolicy.CACHING_DISABLED,
        // Every header but Host (API Gateway needs its own), with CloudFront's, including the country.
        originRequestPolicy: cloudfront.OriginRequestPolicy.ALL_VIEWER_EXCEPT_HOST_HEADER,
        responseHeadersPolicy: headers,
        functionAssociations: [{ function: apiRequest, eventType: cloudfront.FunctionEventType.VIEWER_REQUEST }],
      });
    }

    if (props.testAccountsPage) this.serveTestAccountsPage(site.host, props.testAccountsPage, country);

    // The upload (Batch 17c), done by the stack itself, so GitHub's role still assumes only CDK's roles (I13). The
    // hashed files first, then the pages that name them, then CloudFront's copies are cleared. Nothing is pruned: a
    // page already open in a browser can still fetch the files it was built with.
    const assets = new s3deploy.BucketDeployment(this, 'UploadAssets', {
      sources: [s3deploy.Source.asset(join(props.files, 'assets'))],
      destinationBucket: this.bucket,
      destinationKeyPrefix: 'assets/',
      cacheControl: [s3deploy.CacheControl.fromString(ASSET_CACHE)],
      prune: false,
      memoryLimit: 512,
    });
    const pages = new s3deploy.BucketDeployment(this, 'UploadPages', {
      sources: [
        s3deploy.Source.asset(props.files, { exclude: ['assets', 'config.json'] }),
        s3deploy.Source.jsonData('config.json', siteConfig(Stack.of(this).region, props.signIn)),
      ],
      destinationBucket: this.bucket,
      cacheControl: [s3deploy.CacheControl.fromString(PAGE_CACHE)],
      prune: false,
      memoryLimit: 512,
      distribution: this.distribution,
      distributionPaths: ['/*'],
    });
    pages.node.addDependency(assets);

    const target = route53.RecordTarget.fromAlias(new targets.CloudFrontTarget(this.distribution));
    new route53.ARecord(this, 'AliasA', { zone, recordName: site.host, target });
    new route53.AaaaRecord(this, 'AliasAAAA', { zone, recordName: site.host, target });

    Validations.of(this.bucket).acknowledge({
      id: 'AwsSolutions-S1',
      reason: 'Holds only the public website build; reads go through CloudFront. Object-level CloudTrail data events cover the data buckets (ADR-012 d5).',
    });
    Validations.of(this.distribution).acknowledge(
      { id: 'AwsSolutions-CFR1', reason: 'US only, by a CloudFront Function, not the built-in restriction, whose 403 page would replace the API\'s 403s (ADR-019, I1).' },
      { id: 'AwsSolutions-CFR2', reason: 'ADR-019 (I1): the one WAF is on the API stage and the user pool; a second on CloudFront costs too much for now.' },
      { id: 'AwsSolutions-CFR3', reason: 'Static files only; requests that matter are logged at the API and the WAF (ADR-012, ADR-019).' },
    );
  }

  private serveTestAccountsPage(host: string, page: TestAccountsPage, country: cloudfront.OriginRequestPolicy): void {
    // Named, not passed: the bucket's policy already lets CloudFront read it, and adding to it from here would make
    // the two stacks need each other.
    const bucket = s3.Bucket.fromBucketAttributes(this, 'TestAccountsBucket', {
      bucketName: page.bucket.bucketName, region: Stack.of(this).region,
    });
    const request = new cloudfront.Function(this, 'TestAccountsRequest', {
      runtime: cloudfront.FunctionRuntime.JS_2_0,
      // A CloudFormation dynamic reference: the password isn't in the template.
      code: cloudfront.FunctionCode.fromInline(testAccountsRequestCode(page.password.secretValue.unsafeUnwrap())),
      comment: `${host}${TEST_ACCOUNTS_PATH}: US only; asks for the page's own password`,
    });
    const headers = new cloudfront.ResponseHeadersPolicy(this, 'TestAccountsHeaders', {
      comment: `${host}${TEST_ACCOUNTS_PATH} security headers`,
      securityHeadersBehavior: {
        strictTransportSecurity: { accessControlMaxAge: Duration.days(730), includeSubdomains: true, override: true },
        contentTypeOptions: { override: true },
        frameOptions: { frameOption: cloudfront.HeadersFrameOption.DENY, override: true },
        referrerPolicy: { referrerPolicy: cloudfront.HeadersReferrerPolicy.NO_REFERRER, override: true },
        contentSecurityPolicy: { contentSecurityPolicy: TEST_ACCOUNTS_CSP, override: true },
      },
      customHeadersBehavior: {
        customHeaders: [
          { header: 'Cache-Control', value: 'no-store', override: true },
          { header: 'X-Robots-Tag', value: 'noindex, nofollow', override: true },
        ],
      },
    });
    this.distribution.addBehavior(`${TEST_ACCOUNTS_PATH}*`, origins.S3BucketOrigin.withOriginAccessControl(bucket), {
      viewerProtocolPolicy: cloudfront.ViewerProtocolPolicy.HTTPS_ONLY,
      allowedMethods: cloudfront.AllowedMethods.ALLOW_GET_HEAD,
      cachePolicy: cloudfront.CachePolicy.CACHING_DISABLED,
      originRequestPolicy: country,
      responseHeadersPolicy: headers,
      functionAssociations: [{ function: request, eventType: cloudfront.FunctionEventType.VIEWER_REQUEST }],
    });
  }
}
