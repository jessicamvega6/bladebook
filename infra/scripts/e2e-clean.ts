// Deletes the user pool accounts the end-to-end flows signed up on dev (docs/specs/mvp/end-to-end-flows.md). The flows
// delete nothing themselves, so their AWS access stays the test mail bucket alone; the owner runs this with their own
// sign-in.
//
//   npm run e2e-clean [-- --profile bladebook-dev] [-- --list]
//
// Every account whose address is on dev's test receiving domain is deleted from the user pool; no other account is
// touched. `--list` prints how many there are and deletes nothing. What those accounts wrote to dev's table stays until
// dev is next rebuilt from seed data. It refuses unless the account stack is in dev's AWS account.

import { execFileSync } from 'node:child_process';
import { dev } from '../lib/config.ts';
import { flowAccounts, type PoolUser } from './e2e-accounts.ts';
import { accountOf, DEV_ACCOUNT } from './zap-auth.ts';

const args = process.argv.slice(2);
const option = (name: string, fallback: string): string => {
  const position = args.indexOf(name);
  return position >= 0 && args[position + 1] ? args[position + 1] : fallback;
};
const profile = option('--profile', 'bladebook-dev');
const listOnly = args.includes('--list');

if (!dev.testMail) throw new Error('dev has no test receiving domain (lib/config.ts): nothing to clean');
const testDomain = dev.testMail.domain;

const aws = (...command: string[]): unknown =>
  JSON.parse(execFileSync('aws', [...command, '--profile', profile, '--output', 'json'], { encoding: 'utf8' }) || 'null');

// Dev, and only dev.
const identityStack = (aws('cloudformation', 'describe-stacks', '--stack-name', 'bladebook-dev-identity') as {
  Stacks: { StackId: string; Outputs?: { OutputKey: string; OutputValue: string }[] }[];
}).Stacks[0];
const account = accountOf(identityStack.StackId);
if (account !== DEV_ACCOUNT) throw new Error(`bladebook-dev-identity is in account ${account}, not dev's: refusing`);
const userPoolId = identityStack.Outputs?.find((output) => output.OutputKey === 'UserPoolId')?.OutputValue;
if (!userPoolId) throw new Error('bladebook-dev-identity has no UserPoolId output');

// The AWS CLI follows the pages itself.
const users = (aws('cognito-idp', 'list-users', '--user-pool-id', userPoolId) as { Users: PoolUser[] }).Users;
const usernames = flowAccounts(users, testDomain);

if (listOnly) {
  console.log(`e2e-clean: ${usernames.length} of ${users.length} accounts are on ${testDomain}; nothing deleted (--list)`);
} else {
  for (const username of usernames) {
    aws('cognito-idp', 'admin-delete-user', '--user-pool-id', userPoolId, '--username', username);
  }
  console.log(`e2e-clean: deleted ${usernames.length} accounts on ${testDomain}; ${users.length - usernames.length} other accounts untouched`);
}
