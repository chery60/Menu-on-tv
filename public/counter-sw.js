/*
 * MenuOnTV counter service worker (scope /studio). Keeps the counter selling when the internet drops (MT-115, ADR-014):
 * - A page that gets no answer in 10 seconds, or an error of our server (5xx), goes to /studio/offline, which opens from
 *   the cache. Nothing there may go back to a page by itself before it knows that the page works, or it goes round for ever.
 * - Built files come from the cache when they are there. Their names change with what is in them.
 * - Everything else is left alone, /order-sw.js above all: pages ask for it to learn whether there is internet.
 * The owner pages fill the cache (src/features/orders/offline/page-cache.ts), not this worker: most versions of MenuOnTV
 * leave this file as it is, so it can't notice a new one.
 * When this file does change, the browser sees it after the next page load here, and the new worker takes over at once.
 */
const CACHE = 'menuontv-counter';
const PAGE = '/studio/offline';
const WAIT_MS = 10_000;

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()));

const kept = (url) => caches.match(url, { cacheName: CACHE, ignoreVary: true });

async function openPage(request) {
  const page = await kept(PAGE);
  if (!page) return fetch(request);
  // At once, also on a line that hangs. The page itself fetches a newer copy for next time.
  if (new URL(request.url).pathname === PAGE) return page;
  const answer = fetch(request).then(
    (response) => (response.status >= 500 ? null : response),
    () => null,
  );
  const late = new Promise((resolve) => setTimeout(resolve, WAIT_MS, null));
  return (await Promise.race([answer, late])) ?? Response.redirect(PAGE, 302);
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (request.mode === 'navigate') event.respondWith(openPage(request));
  else if (url.pathname.startsWith('/_next/static/')) event.respondWith(kept(request.url).then((file) => file ?? fetch(request)));
});
