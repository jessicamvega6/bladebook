import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { AUTH_BUDGET, AUTH_WINDOW_MS, AuthPacer, COUNTED_OPERATIONS, isCounted } from '../lib/pace.ts';

const COGNITO = 'https://cognito-idp.us-east-1.amazonaws.com/';

describe('which requests the firewall\'s sign-in rule counts', () => {
  test('sign-up and sign-in calls to Cognito', () => {
    for (const operation of COUNTED_OPERATIONS) assert.equal(isCounted(COGNITO, operation), true, operation);
    assert.equal(COUNTED_OPERATIONS.length, 3);
  });
  test('not Cognito\'s other calls, a call with no target, or another host', () => {
    assert.equal(isCounted(COGNITO, 'AWSCognitoIdentityProviderService.ConfirmSignUp'), false);
    assert.equal(isCounted(COGNITO, 'AWSCognitoIdentityProviderService.GetUser'), false);
    assert.equal(isCounted(COGNITO, undefined), false);
    assert.equal(isCounted('https://app.dev.bladebook.org/api/coach/profile', COUNTED_OPERATIONS[0]), false);
    assert.equal(isCounted('https://cognito-idp.us-east-1.amazonaws.com.elsewhere.test/', COUNTED_OPERATIONS[0]), false);
    assert.equal(isCounted('not a url', COUNTED_OPERATIONS[0]), false);
  });
});

describe('pacing a run\'s sign-in calls', () => {
  const pacer = (budget = 8, windowMs = 1000) => new AuthPacer(budget, windowMs);
  test('no wait while the step fits the budget', () => {
    const run = pacer();
    assert.equal(run.waitMs(4, 0), 0);
    for (const sentAt of [0, 10, 20, 30]) run.record(sentAt);
    assert.equal(run.waitMs(4, 40), 0);
  });
  test('a step that would go over waits until enough of the oldest calls have left the window', () => {
    const run = pacer();
    for (const sentAt of [0, 100, 200, 300, 400, 500]) run.record(sentAt);
    // 6 sent and 4 to come is 2 over, so the two oldest (0 and 100) must leave: at 100 + 1000.
    assert.equal(run.waitMs(4, 600), 500);
    assert.equal(run.waitMs(4, 1099), 1);
    assert.equal(run.waitMs(4, 1100), 0);
  });
  test('one call over waits for only the oldest to leave', () => {
    const run = pacer();
    for (const sentAt of [0, 100, 200, 300, 400, 500]) run.record(sentAt);
    assert.equal(run.waitMs(3, 600), 400);
  });
  test('calls that have left the window no longer count', () => {
    const run = pacer();
    for (let sentAt = 0; sentAt < 8; sentAt++) run.record(sentAt);
    assert.equal(run.recent(500), 8);
    assert.equal(run.recent(1007), 0);
    assert.equal(run.waitMs(8, 1007), 0);
  });
  test('a full budget followed by a full step waits a whole window from the last call', () => {
    const run = pacer();
    for (let sentAt = 0; sentAt < 8; sentAt++) run.record(sentAt * 10);
    assert.equal(run.waitMs(8, 100), 70 + 1000 - 100);
  });
  test('a step bigger than the budget is a mistake, not a wait', () => {
    assert.throws(() => pacer().waitMs(9, 0), /never fit/);
  });
  test('the run\'s budget and window are the cautious ones', () => {
    assert.ok(AUTH_BUDGET < 10);
    assert.ok(AUTH_WINDOW_MS > 300_000);
  });
  test('room() returns once there is room', async () => {
    const run = new AuthPacer(2, 60);
    run.record();
    run.record();
    const begun = Date.now();
    await run.room(2);
    assert.ok(Date.now() - begun >= 50);
    assert.equal(run.waitMs(2), 0);
  });
});
