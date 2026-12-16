/**
 * Typed fetch for /api/coach and /api/client.
 *
 * Retries once on a server error or a dropped connection (ADR-MASTER section 1), but only for a GET or a
 * write marked {@code idempotent}: one that carries an idempotency key in its body, so the retry is recognised
 * as the same request and nothing is done twice (ADR-006 d4b). Booking is the only one so far.
 *
 * Every error body carries the request's `requestId` (ADR-010 d8, Batch 32b). Where references are shown (the coach
 * website and the rinkside page), a server error's or unexpected error's message ends with its first 8 characters,
 * *(ref 7f3a2c1d)*, which Logs Insights finds the request by. The family website doesn't show them.
 */

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly field?: string,
    readonly requestId?: string,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

/** The header that carries the access token. The APIs read the same name (core's `SessionCheck.HEADER`). */
export const ACCESS_HEADER = 'X-BladeBook-Access';

/** One sign-in's two tokens: the ID token says who; the access token lets the API ask Cognito it's still signed in. */
export interface Tokens {
  id: string;
  access: string;
}

/**
 * The tokens, or where to get them: the websites pass the sign-in's `tokens`, so every request carries current ones,
 * refreshed by Cognito when they have expired (ADR-023 d6). The ID token goes in `Authorization` and the access token
 * in `X-BladeBook-Access`, so a signed-out session stops working at once (ADR-023, amended 2026-11-25). Tests may pass
 * a string: an ID token alone.
 */
export type TokenSource = string | Tokens | (() => Promise<string | Tokens | null>);

export interface ApiOptions {
  method?: 'GET' | 'POST' | 'PUT' | 'DELETE';
  body?: unknown;
  token?: TokenSource | null;
  /** The body carries an idempotency key, so a retry after a server error is safe. */
  idempotent?: boolean;
}

const FALLBACK = 'Something went wrong. Try again.';

let referencesShown = false;

/** The coach website and the rinkside page turn this on as they start; the family website leaves it off. */
export function showReferences(on: boolean): void {
  referencesShown = on;
}

export async function apiFetch<T>(path: string, options: ApiOptions = {}): Promise<T> {
  const method = options.method ?? 'GET';
  const headers = new Headers({ Accept: 'application/json' });
  const token = typeof options.token === 'function' ? await options.token() : options.token;
  if (typeof token === 'string') headers.set('Authorization', `Bearer ${token}`);
  else if (token) {
    headers.set('Authorization', `Bearer ${token.id}`);
    headers.set(ACCESS_HEADER, token.access);
  }
  if (options.body !== undefined) headers.set('Content-Type', 'application/json');
  const init: RequestInit = {
    method,
    headers,
    body: options.body === undefined ? undefined : JSON.stringify(options.body),
  };

  const attempts = method === 'GET' || options.idempotent ? 2 : 1;
  let last: unknown;
  for (let i = 0; i < attempts; i++) {
    let res: Response;
    try {
      res = await fetch(path, init);
    } catch {
      last = new ApiError(0, 'NETWORK', 'Can’t reach BladeBook. Check your connection and try again.');
      continue;
    }
    if (res.ok) {
      return (res.status === 204 ? undefined : await res.json()) as T;
    }
    last = await toError(res);
    if (res.status < 500) break;
  }
  throw last;
}

async function toError(res: Response): Promise<ApiError> {
  let body: { error?: string; message?: string; field?: string; requestId?: string };
  try {
    body = (await res.json()) as typeof body;
  } catch {
    return new ApiError(res.status, 'UNKNOWN', FALLBACK);
  }
  const code = body.error ?? 'UNKNOWN';
  const message = body.message ?? FALLBACK;
  // Not for a message about something the coach can fix (a validation error): only a server error or an unexpected one.
  const referenced = referencesShown && body.requestId && (res.status >= 500 || code === 'UNKNOWN');
  return new ApiError(res.status, code, referenced ? `${message} (ref ${body.requestId!.slice(0, 8)})` : message,
    body.field, body.requestId);
}
