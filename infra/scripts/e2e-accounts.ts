// Which user pool accounts the end-to-end flows signed up: those whose address is on the test receiving domain.

export interface PoolUser {
  readonly Username: string;
  readonly Attributes?: readonly { readonly Name: string; readonly Value?: string }[];
}

export function emailOf(user: PoolUser): string | undefined {
  return user.Attributes?.find((attribute) => attribute.Name === 'email')?.Value;
}

/** True only for an address whose domain is exactly the test domain: never a look-alike, a subdomain or a parent. */
export function isOnTestDomain(email: string | undefined, testDomain: string): boolean {
  if (!email || !testDomain) return false;
  const at = email.lastIndexOf('@');
  return at > 0 && email.slice(at + 1).toLowerCase() === testDomain.toLowerCase();
}

/** The accounts to delete, by username. */
export function flowAccounts(users: readonly PoolUser[], testDomain: string): string[] {
  return users.filter((user) => isOnTestDomain(emailOf(user), testDomain)).map((user) => user.Username);
}
