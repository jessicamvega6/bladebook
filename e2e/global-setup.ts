// Before any flow: refuse to run unless the target is dev and dev was built from seed data.

import { refuseUnlessDevOnSeedData } from './lib/mailbox.ts';

export default function globalSetup(): void {
  refuseUnlessDevOnSeedData();
}
