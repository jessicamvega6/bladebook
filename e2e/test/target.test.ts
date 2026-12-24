import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { checkTarget, DEV, SEED, TABLE_SOURCE_TAG } from '../lib/target.ts';

const tags = (environment: string | null, source: string | null) => [
  { Key: 'project', Value: 'bladebook' },
  ...(environment === null ? [] : [{ Key: 'environment', Value: environment }]),
  ...(source === null ? [] : [{ Key: TABLE_SOURCE_TAG, Value: source }]),
];

describe('the flows refuse anything but dev built from seed data', () => {
  test('dev, from the seed file: allowed', () => {
    assert.doesNotThrow(() => checkTarget(tags('dev', SEED)));
  });
  test('production, or no environment tag: refused', () => {
    assert.throws(() => checkTarget(tags('prod', SEED)), /not dev: refusing/);
    assert.throws(() => checkTarget(tags(null, SEED)), /not dev: refusing/);
  });
  test('a table that didn\'t come from the seed file, or an untagged bucket: refused', () => {
    assert.throws(() => checkTarget(tags('dev', 'live')), /only on seed data; refusing/);
    assert.throws(() => checkTarget(tags('dev', 'masked')), /only on seed data; refusing/);
    assert.throws(() => checkTarget(tags('dev', null)), /only on seed data; refusing/);
    assert.throws(() => checkTarget([]), /refusing/);
  });
  test('dev\'s websites, mail domain and bucket are dev\'s', () => {
    assert.equal(new URL(DEV.coachSite).host, 'app.dev.bladebook.org');
    assert.equal(new URL(DEV.familySite).host, 'family.dev.bladebook.org');
    assert.ok(DEV.mailDomain.endsWith('.dev.bladebook.org'));
    assert.ok(DEV.mailBucket.endsWith(DEV.account));
  });
});
