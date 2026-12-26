import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { build, synthWithSecurityChecks, testDev, testProd } from './helpers.ts';
import type { Built } from './helpers.ts';

// support-admin and its change log (Batch 28c; owner, 2026-12-07 and 2026-12-08).

const dev = build(testDev);
const withRole = build(testDev, { supportAdminPermissionSet: 'AdministratorAccess' });
const prod = build(testProd, { supportAdminPermissionSet: 'AdministratorAccess' });

const roleOf = (built: Built) => Object.values(built.app.findResources('AWS::IAM::Role'))
  .find((role) => role.Properties.RoleName === 'bladebook-dev-support-admin'
    || role.Properties.RoleName === 'bladebook-prod-support-admin');
type Statement = { Sid: string; Action: string | string[]; Resource: unknown; Condition?: Record<string, Record<string, unknown>> };
const policyOf = (built: Built): Statement[] => {
  const [, policy] = Object.entries(built.app.findResources('AWS::IAM::Policy'))
    .find(([id]) => id.startsWith('SupportAdminPolicy'))!;
  return policy.Properties.PolicyDocument.Statement as Statement[];
};
const trails = (built: Built) => Object.values(built.app.findResources('AWS::CloudTrail::Trail'));

describe('support-admin and its change log (Batch 28c)', () => {
  test('passes the security checks with the role', () => {
    const err = synthWithSecurityChecks([testDev], { supportAdminPermissionSet: 'AdministratorAccess' });
    assert.equal(err, undefined, err?.message);
  });

  test('dev has its own trail, with log-file validation, into a bucket deleted with dev', () => {
    const trail = trails(withRole)[0]!;
    assert.equal(trail.Properties.TrailName, 'bladebook-dev-support-changes');
    assert.equal(trail.Properties.EnableLogFileValidation, true);
    assert.equal(trail.Properties.EventSelectors, undefined); // advanced selectors only: CloudTrail refuses both
    assert.match(JSON.stringify(trail.Properties.S3BucketName), /SupportAdminLogBucket/);
    const [, bucket] = Object.entries(withRole.app.findResources('AWS::S3::Bucket')).find(([id]) => id.startsWith('SupportAdminLogBucket'))!;
    assert.equal(bucket.DeletionPolicy, 'Delete');
  });

  test('it records writes only: the support table, archived tickets, and management events', () => {
    const sel = trails(withRole)[0]!.Properties.AdvancedEventSelectors as { FieldSelectors: { Field: string; Equals?: unknown[] }[] }[];
    assert.equal(sel.length, 4);
    // An SES send has no readOnly field; every other selector keeps to writes.
    for (const selector of [sel[0]!, sel[1]!, sel[3]!]) {
      assert.deepEqual(selector.FieldSelectors.find((field) => field.Field === 'readOnly')!.Equals, ['false']);
    }
    assert.match(JSON.stringify(sel[0]), /SupportTable/);
    assert.ok(!/"TableTable|"Table[0-9A-F]/.test(JSON.stringify(sel[0])), 'not the main table');
    assert.match(JSON.stringify(sel[1]), /support-tickets\//);
  });

  test('no role without the permission set (a deploy-time setting); the trail still exists', () => {
    assert.equal(roleOf(dev), undefined);
    assert.equal(trails(dev).length, 1);
  });

  test('production has neither until the central log bucket exists', () => {
    assert.equal(trails(prod).length, 0);
    assert.equal(roleOf(prod), undefined);
  });

  test('only the owner\'s Identity Center sign-in may take it on, for an hour, after its trail exists', () => {
    const role = roleOf(withRole)!;
    assert.equal(role.Properties.MaxSessionDuration, 3600);
    const trust = role.Properties.AssumeRolePolicyDocument.Statement;
    assert.equal(trust.length, 1);
    assert.match(JSON.stringify(trust[0].Condition.ArnLike['aws:PrincipalArn']),
      /:role\/aws-reserved\/sso\.amazonaws\.com\/\*AWSReservedSSO_AdministratorAccess_\*/);
    assert.ok((role.DependsOn as string[]).some((dependency) => dependency.startsWith('SupportAdminTrail')),
      'created after its trail');
  });

  test('it may handle tickets, read one account, turn two-step sign-in off, and archive tickets; nothing else', () => {
    const statements = Object.fromEntries(policyOf(withRole).map((statement) => [statement.Sid, statement]));
    assert.deepEqual(Object.keys(statements).sort(), ['ArchivedTickets', 'ArchivedTicketsList', 'IdentityChecks', 'Tickets', 'TwoStepSignIn']);
    assert.match(JSON.stringify(statements.Tickets!.Resource), /SupportTable/);
    assert.deepEqual(statements.Tickets!.Condition!['ForAllValues:StringEquals']!['dynamodb:LeadingKeys'], ['SUPPORT']);
    assert.deepEqual(statements.IdentityChecks!.Action, ['dynamodb:GetItem', 'dynamodb:Query']);
    assert.deepEqual(statements.IdentityChecks!.Condition!['ForAllValues:StringLike']!['dynamodb:LeadingKeys'],
      ['CLIENT#*', 'COACH#*']);
    assert.deepEqual(statements.TwoStepSignIn!.Action, ['cognito-idp:ListUsers', 'cognito-idp:AdminGetUser',
      'cognito-idp:AdminListGroupsForUser', 'cognito-idp:AdminSetUserMFAPreference', 'cognito-idp:AdminUserGlobalSignOut']);
    assert.match(JSON.stringify(statements.ArchivedTickets!.Resource), /support-tickets\/\*/);
    // Nothing on the log bucket: it can't hide its own changes.
    assert.ok(!JSON.stringify(policyOf(withRole)).includes('LogBucket'));
  });

  test('the trail records the two support emails\' sends and the legal notice\'s, and no other template\'s', () => {
    const sel = trails(withRole)[0]!.Properties.AdvancedEventSelectors as { Name: string; FieldSelectors: { Field: string; Equals?: unknown[] }[] }[];
    const sends = sel.find((x) => x.Name === 'Support emails and legal notices sent')!;
    assert.deepEqual(sends.FieldSelectors.find((f) => f.Field === 'resources.type')!.Equals, ['AWS::SES::Template']);
    const arns = JSON.stringify(sends.FieldSelectors.find((f) => f.Field === 'resources.ARN')!.Equals);
    assert.deepEqual(arns.match(/:template\/[\w-]+/g),
      [':template/support-mfa-confirm', ':template/support-mfa-turned-off', ':template/legal-change']);
  });

  test('it may send the two support emails and no other, from support@ only (Batch 37)', () => {
    const statements = Object.values(withRole.app.findResources('AWS::IAM::Policy'))
      .filter((p) => (p.Properties.Roles as { Ref: string }[]).some((r) => /^SupportAdminRole/.test(r.Ref)))
      .flatMap((p) => p.Properties.PolicyDocument.Statement as Statement[]);
    const ses = statements.filter((x) => [x.Action].flat().some((a) => a.startsWith('ses:')));
    assert.equal(ses.length, 1);
    assert.equal(ses[0]!.Action, 'ses:SendTemplatedEmail');
    assert.deepEqual(ses[0]!.Condition, { StringEquals: { 'ses:FromAddress': 'support@dev.bladebook.org' } });
    assert.deepEqual(JSON.stringify(ses[0]!.Resource).match(/:template\/[\w-]+/g),
      [':template/support-mfa-confirm', ':template/support-mfa-turned-off']);
    assert.ok(!JSON.stringify(ses[0]!.Resource).includes('template/*'));
  });

  test('the support script finds what it needs in the stack outputs', () => {
    for (const name of ['SupportAdminRoleArn', 'SupportTableName', 'TableName', 'ArchiveBucketName', 'UserPoolId',
      'SupportEmailFrom', 'CoachSiteUrl', 'FamilySiteUrl']) {
      withRole.app.hasOutput(name, {});
    }
    withRole.app.hasOutput('SupportEmailFrom', { Value: 'support@dev.bladebook.org' });
    const withMailbox = build(testDev, { supportAdminPermissionSet: 'AdministratorAccess', supportMailbox: 'help@example.com' });
    withMailbox.app.hasOutput('SupportMailbox', { Value: 'help@example.com' });
    assert.deepEqual(withRole.app.findOutputs('SupportMailbox'), {});
  });

  test('rejects a permission set that isn\'t a name', () => {
    assert.throws(() => build(testDev, { supportAdminPermissionSet: 'Admin*' }), /permission set/);
  });
});
