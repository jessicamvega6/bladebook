// Where the dev flows run, and the check that they never run anywhere else (docs/specs/mvp/end-to-end-flows.md,
// section 8): dev's websites, dev's test mail bucket, and a table that came from the seed file. The values repeat
// infra/lib/config.ts and infra/lib/test-mail.ts, which need CDK to load; an infra test fails if they drift apart.

export interface Target {
  readonly account: string;
  readonly coachSite: string;
  readonly familySite: string;
  readonly mailDomain: string;
  readonly mailBucket: string;
  readonly mailPrefix: string;
}

export const DEV: Target = {
  account: '793581837527',
  coachSite: 'https://app.dev.bladebook.org',
  familySite: 'https://family.dev.bladebook.org',
  mailDomain: 'e2e.dev.bladebook.org',
  mailBucket: 'bladebook-dev-test-mail-793581837527',
  mailPrefix: 'mail/',
};

/** The bucket's tag that says where the environment's table came from, and the only value the flows accept. */
export const TABLE_SOURCE_TAG = 'bladebook:table-source';
export const SEED = 'seed';

export interface BucketTag { readonly Key: string; readonly Value: string }

/** Throws unless the bucket's tags say this is dev, built from seed data. */
export function checkTarget(tags: readonly BucketTag[]): void {
  const value = (key: string) => tags.find((tag) => tag.Key === key)?.Value;
  if (value('environment') !== 'dev') {
    throw new Error(`the test mail bucket is tagged environment=${value('environment') ?? '(none)'}, not dev: refusing to run`);
  }
  const source = value(TABLE_SOURCE_TAG);
  if (source !== SEED) {
    throw new Error(`dev's table is tagged ${TABLE_SOURCE_TAG}=${source ?? '(none)'}, not ${SEED}: the flows run only on seed data; refusing to run`);
  }
}
