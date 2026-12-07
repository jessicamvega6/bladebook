/**
 * "Saved for use without signal" (G-32, Batch 25; ADR-014 amendment of 2026-10-13; C_Rinkside Offline.md, "The offline
 * copy was cleared"). Safari may clear the page's stored data after a week without a visit, the sign-in with it. Opened
 * again with signal, the service worker saves the copy anew; Today then says so, once. A first visit looks the same to
 * the page, and the words are true for both (design, 2026-11-23), so the page never tells the two apart.
 *
 * The page is new to its copy when no service worker controlled it as it loaded. The flag lives in sessionStorage so it
 * outlasts the log-in a cleared page asks for, and goes with the tab.
 */
const KEY = 'bb-rinkside-fresh-copy';
const EVENT = 'bb-rinkside-fresh-copy';

type Workers = Pick<ServiceWorkerContainer, 'controller' | 'register' | 'ready'>;

/** Registers the service worker; if none had the page, marks the copy as just saved once it's ready. */
export function registerOfflineCopy(sw: Workers, url: string, scope: string): Promise<void> {
  const fresh = !sw.controller;
  return sw.register(url, { scope })
    .then(() => (fresh ? sw.ready : null))
    .then((ready) => {
      if (!ready) return;
      sessionStorage.setItem(KEY, '1');
      window.dispatchEvent(new Event(EVENT));
    })
    .catch(() => undefined);
}

export const freshCopy = (): boolean => sessionStorage.getItem(KEY) === '1';

/** Got it. */
export function dismissFreshCopy(): void {
  sessionStorage.removeItem(KEY);
  window.dispatchEvent(new Event(EVENT));
}

/** Calls back when the flag changes (the copy may finish saving after Today has opened). */
export function onFreshCopy(cb: () => void): () => void {
  window.addEventListener(EVENT, cb);
  return () => window.removeEventListener(EVENT, cb);
}
