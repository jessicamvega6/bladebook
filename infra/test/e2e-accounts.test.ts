import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { flowAccounts, isOnTestDomain } from '../scripts/e2e-accounts.ts';

const DOMAIN = 'e2e.dev.bladebook.org';
const user = (username: string, email?: string) =>
  ({ Username: username, Attributes: email === undefined ? [] : [{ Name: 'sub', Value: username }, { Name: 'email', Value: email }] });

describe('which accounts the end-to-end flows signed up', () => {
  test('an address on the test domain is one, whatever its case', () => {
    assert.equal(isOnTestDomain(`r1-coach-login@${DOMAIN}`, DOMAIN), true);
    assert.equal(isOnTestDomain('R1-Guardian@E2E.dev.BladeBook.org', DOMAIN), true);
  });
  test('a look-alike, a subdomain, the parent domain or no address is not', () => {
    for (const email of [
      'owner+dev-coach-a@mailbox.test',
      'someone@dev.bladebook.org',
      `someone@x.${DOMAIN}`,
      `someone@not${DOMAIN}`,
      `someone@${DOMAIN}.elsewhere.test`,
      `${DOMAIN}@elsewhere.test`,
      `@${DOMAIN}`,
      '',
      undefined,
    ]) {
      assert.equal(isOnTestDomain(email, DOMAIN), false, String(email));
    }
    assert.equal(isOnTestDomain('someone@', ''), false);
  });
  test('only those accounts are listed for deletion, by username', () => {
    assert.deepEqual(
      flowAccounts([
        user('sub-1', `r1-coach-login@${DOMAIN}`),
        user('sub-2', 'owner+dev-coach-a@mailbox.test'),
        user('sub-3'),
        { Username: 'sub-4' },
        user('sub-5', `r1-adult@${DOMAIN}`),
      ], DOMAIN),
      ['sub-1', 'sub-5'],
    );
  });
});
