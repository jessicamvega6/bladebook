import '@testing-library/jest-dom/vitest';
import { afterEach, vi } from 'vitest';
import { fakes } from './fakeAuth';
import { forgetMfa } from '../coach/components/PasswordAgain';

// Every test signs in through the fake sign-in (./fakeAuth.ts), never Amplify: shared/auth's one Amplify file is replaced.
vi.mock('../shared/auth/cognito', () => ({
  cognitoAuth: (site: 'coach' | 'family') => fakes[site],
}));

afterEach(() => {
  fakes.coach.reset();
  fakes.family.reset();
  forgetMfa(); // the coach website's page-load answer to "is two-step sign-in on?" (Batch 28a)
});
