/*
 * MenuOnTV screen service worker (scope /s/). Keeps a TV playing when the internet drops:
 * - Pages, screen bundles and the player's script and styles (fixed names): network first, last good copy
 *   when offline, when the server is slow or answers with an error, or when something else answers in its place.
 * - Nothing is saved that our server didn't send: a router's sign-in page would play back instead of the menu.
 * - Fonts, Next.js static assets and dish photos (never change once made): cache first.
 * - Server-sent events and heartbeats always go to the network.
 */
const CACHE = 'menutelly-screen-v2';
/** Our server's word that a link was removed or isn't known, in the header or in the body (src/features/screens/tv-answer.ts). */
const MARK = 'X-MenuOnTV-Screen';
const LINK_WORDS = /menuontv: this screen (was removed|is not known here)/;
/** How long a page or bundle may take while there is a saved copy to play instead. */
const PATIENCE_MS = 10_000;
/** A request with no answer by then is hung up: a browser opens only a few connections to us, and each one holds one. */
const LIMIT_MS = 15_000;

self.addEventListener('install', () => self.skipWaiting());

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((key) => key.startsWith('menutelly-screen-') && key !== CACHE).map((key) => caches.delete(key))))
      .then(() => self.clients.claim()),
  );
});

// The page tells us what it loaded before this worker took control, so the first visit is cached too.
self.addEventListener('message', (event) => {
  const data = event.data;
  if (!data || data.type !== 'cache' || !Array.isArray(data.urls)) return;
  const urls = data.urls.filter((url) => typeof url === 'string' && new URL(url, self.location.origin).origin === self.location.origin);
  event.waitUntil(caches.open(CACHE).then((cache) => Promise.all(urls.map((url) => fetchInTime(url).then((response) => keep(cache, url, response)).catch(() => undefined)))));
});

const isStatic = (url) => ['/_next/static/', '/api/photos/', '/fonts/'].some((prefix) => url.pathname.startsWith(prefix));
const isFresh = (url) => url.pathname.startsWith('/player/') || (url.pathname.startsWith('/api/s/') && url.pathname.endsWith('/bundle'));

/** `fetch`, hung up when no answer starts within LIMIT_MS. Old TV browsers can't hang up, so there it waits. */
async function fetchInTime(request) {
  if (typeof AbortController === 'undefined') return fetch(request);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), LIMIT_MS);
  const { signal } = controller;
  try {
    // Some browsers refuse options on a page's own request, so that one goes by its address.
    return await (request.mode === 'navigate' ? fetch(request.url, { redirect: 'manual', signal }) : fetch(request, { signal }));
  } finally {
    clearTimeout(timer);
  }
}

const saysLinkGone = async (response) =>
  response.status === 404 && (['removed', 'unknown'].includes(response.headers.get(MARK)) || LINK_WORDS.test(await response.clone().text()));

/**
 * Whether this is what was asked for: a page with a screen in it, a bundle, or a file that is no page or message. Our page
 * that says the link doesn't work counts too: saved over the menu, it keeps old prices off a TV that was removed.
 */
async function isOurs(address, response) {
  const { pathname } = new URL(address, self.location.origin);
  if (pathname.startsWith('/s/') && (await saysLinkGone(response))) return true;
  if (response.status !== 200) return false;
  if (pathname.startsWith('/s/')) return (await response.clone().text()).includes('id="screen-data"');
  if (pathname.endsWith('/bundle')) return (await response.clone().text()).includes('"categories":');
  return !/html|json/.test(response.headers.get('Content-Type') ?? '');
}

/** Saves the answer if it is ours, and says whether it was. */
async function keep(cache, address, response) {
  const ours = await isOurs(address, response);
  if (ours) await cache.put(address, response.clone());
  return ours;
}

async function networkFirst(request) {
  const cache = await caches.open(CACHE);
  const saved = await cache.match(request.url);
  if (!saved) {
    const response = await fetch(request);
    await keep(cache, request.url, response);
    return response;
  }
  // An answer that comes too late is still saved, for the next time.
  const answered = fetchInTime(request).then(async (response) => {
    const ours = await keep(cache, request.url, response);
    // A 304 means the TV already has this version.
    return ours || response.status === 304 || (await saysLinkGone(response)) ? response : saved;
  });
  try {
    return await Promise.race([answered, new Promise((_, tooLate) => setTimeout(() => tooLate(new Error('No answer yet')), PATIENCE_MS))]);
  } catch {
    answered.catch(() => undefined);
    return saved;
  }
}

async function cacheFirst(request) {
  const cache = await caches.open(CACHE);
  const cached = await cache.match(request.url);
  if (cached) return cached;
  const response = await fetchInTime(request);
  await keep(cache, request.url, response);
  return response;
}

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (isStatic(url)) return event.respondWith(cacheFirst(request));
  if (request.mode === 'navigate' || isFresh(url)) return event.respondWith(networkFirst(request));
});
