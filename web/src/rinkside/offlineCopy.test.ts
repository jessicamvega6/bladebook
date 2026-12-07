import { beforeEach, expect, test, vi } from 'vitest';
import { dismissFreshCopy, freshCopy, onFreshCopy, registerOfflineCopy } from './offlineCopy';

/** A stand-in for navigator.serviceWorker: `controller` is the worker that had the page as it loaded, if any. */
const workers = (controller: object | null, register = () => Promise.resolve({} as ServiceWorkerRegistration)) => {
  const sw = { controller, register: vi.fn(register), ready: Promise.resolve({} as ServiceWorkerRegistration) };
  return sw as unknown as ServiceWorkerContainer & { register: ReturnType<typeof vi.fn> };
};

beforeEach(() => sessionStorage.clear());

test('with no worker yet (a first visit, or Safari cleared it), the copy is marked saved once the worker is ready', async () => {
  const seen = vi.fn();
  const off = onFreshCopy(seen);
  const sw = workers(null);
  await registerOfflineCopy(sw, '/rinkside/sw.js', '/rinkside/');
  expect(sw.register).toHaveBeenCalledWith('/rinkside/sw.js', { scope: '/rinkside/' });
  expect(freshCopy()).toBe(true);
  expect(seen).toHaveBeenCalledTimes(1);
  dismissFreshCopy();
  expect(freshCopy()).toBe(false);
  expect(seen).toHaveBeenCalledTimes(2);
  off();
});

test('a page its worker already had says nothing, even when the worker updates', async () => {
  await registerOfflineCopy(workers({}), '/rinkside/sw.js', '/rinkside/');
  expect(freshCopy()).toBe(false);
});

test('a failed registration says nothing and throws nothing', async () => {
  await expect(registerOfflineCopy(workers(null, () => Promise.reject(new Error('no'))), '/rinkside/sw.js', '/rinkside/')).resolves.toBeUndefined();
  expect(freshCopy()).toBe(false);
});
