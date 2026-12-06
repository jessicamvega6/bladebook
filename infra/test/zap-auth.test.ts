import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { accountOf, addressOf, checkIdToken, testAccount, zapEnvFile } from '../scripts/zap-auth.ts';

const jwt = (claims: object): string =>
  ['e30', Buffer.from(JSON.stringify(claims)).toString('base64url'), 'sig'].join('.');

describe('testAccount', () => {
  it('maps a coach to the coach site and group', () => {
    assert.deepEqual(testAccount('dev-coach-a'), { name: 'dev-coach-a', site: 'coach', group: 'Coach' });
  });
  it('maps a family to the family site and the Client group', () => {
    assert.deepEqual(testAccount('dev-client-10'), { name: 'dev-client-10', site: 'family', group: 'Client' });
  });
  for (const name of ['coach-a', 'dev-coach-ab', 'dev-client-0', 'prod-coach-a', '']) {
    it(`refuses ${JSON.stringify(name)}`, () => {
      assert.throws(() => testAccount(name), /isn't a dev test account/);
    });
  }
});

describe('accountOf', () => {
  it('reads the account from a stack ID', () => {
    assert.equal(accountOf('arn:aws:cloudformation:us-east-1:793581837527:stack/bladebook-dev-app/abc'), '793581837527');
  });
  it('refuses anything else', () => {
    assert.throws(() => accountOf('bladebook-dev-app'), /not a stack ID/);
  });
});

describe('addressOf', () => {
  const untagged = ['box+dev-coach-a@example.test', 'box+dev-coach-b@example.test'];
  const tagged = ['box+dev-client-1@example.test', 'box+dev-client-11@example.test'];

  it('finds the address when the mailbox has no tag', () => {
    assert.equal(addressOf('dev-coach-b', untagged), 'box+dev-coach-b@example.test');
  });
  it('finds the address when the mailbox already carries a tag', () => {
    assert.equal(addressOf('dev-coach-a', ['box+qa-coach-a@example.test']), 'box+qa-coach-a@example.test');
  });
  it('tells client-1 from client-11', () => {
    assert.equal(addressOf('dev-client-1', tagged), 'box+dev-client-1@example.test');
  });
  it('refuses when no address matches', () => {
    assert.throws(() => addressOf('dev-coach-c', untagged), /no matching account/);
  });
  it('refuses when two match', () => {
    assert.throws(() => addressOf('dev-coach-a', ['a+dev-coach-a@x.test', 'b+dev-coach-a@x.test']), /more than one/);
  });
  it('ignores an address with no tag', () => {
    assert.throws(() => addressOf('dev-coach-a', ['coach-a@x.test']), /no matching account/);
  });
});

describe('checkIdToken', () => {
  const coach = testAccount('dev-coach-a');
  const good = { token_use: 'id', aud: 'coach-client', exp: 1_800_000_000, 'cognito:groups': ['Coach'] };

  it('returns the expiry of a good token', () => {
    assert.deepEqual(checkIdToken(jwt(good), coach, 'coach-client'), new Date(1_800_000_000_000));
  });
  it('refuses an access token', () => {
    assert.throws(() => checkIdToken(jwt({ ...good, token_use: 'access' }), coach, 'coach-client'), /not an ID token/);
  });
  it("refuses another app client's token", () => {
    assert.throws(() => checkIdToken(jwt(good), coach, 'family-client'), /another app client/);
  });
  it('refuses a token without the group', () => {
    assert.throws(() => checkIdToken(jwt({ ...good, 'cognito:groups': ['Client'] }), coach, 'coach-client'), /Coach group/);
    assert.throws(() => checkIdToken(jwt({ ...good, 'cognito:groups': undefined }), coach, 'coach-client'), /Coach group/);
  });
  it('refuses something that is not a token', () => {
    assert.throws(() => checkIdToken('nonsense', coach, 'coach-client'), /not a JSON Web Token/);
  });
});

describe('zapEnvFile', () => {
  it('limits the header to the one host', () => {
    const text = zapEnvFile(testAccount('dev-client-1'), 'family.dev.bladebook.org', 'tok', 'acc', new Date(0));
    assert.ok(text.includes('ZAP_AUTH_HEADER=Authorization\n'));
    assert.ok(text.includes('ZAP_AUTH_HEADER_VALUE=Bearer tok\n'));
    assert.ok(text.includes('ZAP_AUTH_HEADER_SITE=family.dev.bladebook.org\n'));
  });
  it('carries the access token for the second header the APIs need (ADR-023, amended 2026-11-25)', () => {
    const text = zapEnvFile(testAccount('dev-client-1'), 'family.dev.bladebook.org', 'tok', 'acc', new Date(0));
    assert.ok(text.includes('BLADEBOOK_ACCESS_HEADER=X-BladeBook-Access\n'));
    assert.ok(text.includes('BLADEBOOK_ACCESS_HEADER_VALUE=acc\n'));
  });
});

describe('the Amplify version', () => {
  // zap-sign-in.ts signs in the way the websites do, so it must use their Amplify, not a version of its own.
  const version = (file: string): string | undefined => {
    const pkg = JSON.parse(readFileSync(new URL(file, import.meta.url), 'utf8')) as {
      dependencies?: Record<string, string>;
      devDependencies?: Record<string, string>;
    };
    return pkg.dependencies?.['aws-amplify'] ?? pkg.devDependencies?.['aws-amplify'];
  };
  it("is the websites' exact version", () => {
    const web = version('../../web/package.json');
    assert.match(web ?? '', /^\d+\.\d+\.\d+$/, "web/package.json pins aws-amplify to an exact version");
    assert.equal(version('../package.json'), web, 'infra/package.json must pin the same aws-amplify as web/package.json');
  });
});
