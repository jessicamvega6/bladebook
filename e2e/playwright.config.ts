// The end-to-end flows (docs/specs/mvp/end-to-end-flows.md): a real browser against dev's real websites, signed in
// through real Cognito. One worker and no retries: the flows are one chain, each building on the last, and a second
// try would sign up the same addresses again.
//
// No trace is kept: a trace records what was typed and every token, and a run's files are uploaded from a public
// repository. A failure keeps a screenshot, which shows no password.

import { defineConfig, devices } from '@playwright/test';

export default defineConfig({
  testDir: './flows',
  globalSetup: './global-setup.ts',
  fullyParallel: false,
  workers: 1,
  retries: 0,
  forbidOnly: true,
  // A step may first wait out the firewall's 5-minute window (lib/pace.ts).
  timeout: 12 * 60_000,
  expect: { timeout: 30_000 },
  reporter: [['list']],
  outputDir: 'results',
  use: {
    ...devices['Desktop Chrome'],
    locale: 'en-US',
    timezoneId: 'America/Chicago',
    trace: 'off',
    video: 'off',
    screenshot: 'only-on-failure',
    actionTimeout: 20_000,
    navigationTimeout: 45_000,
  },
});
