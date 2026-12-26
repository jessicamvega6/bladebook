/**
 * Where the coach website's home is (ruling I14; Batch 17c). Built, it's the root of the coach host (app.bladebook.org),
 * with rinkside at /rinkside/. Locally all three apps share one server, so it's /coach/. scripts/sites.mjs checks no
 * built page still links to /coach/.
 */
export const COACH_HOME = import.meta.env.DEV ? '/coach/' : '/';

/**
 * The other website's address, ready for a `#/…` route. The two hosts differ only in
 * their first name (app.… and family.…, on dev too).
 */
export const otherSite = (side: 'coach' | 'family', host = window.location.host) => {
  if (import.meta.env.DEV) return side === 'coach' ? '/family/' : '/coach/';
  return side === 'coach' ? `https://${host.replace(/^app\./, 'family.')}/` : `https://${host.replace(/^family\./, 'app.')}/`;
};
