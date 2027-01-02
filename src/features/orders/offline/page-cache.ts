/** Fills the cache that `public/counter-sw.js` answers from: the page for a cut and every file it needs (MT-115, ADR-014). */

export const OFFLINE_PAGE = '/studio/offline';
/** The worker reads the same one. */
export const PAGE_CACHE = 'menuontv-counter';
/** A file that hangs would keep every tab from filling the cache. */
const FILE_MS = 60_000;
const FILES = '/_next/static/';
const MATCH: CacheQueryOptions = { ignoreVary: true };

export const hasOfflinePage = async (): Promise<boolean> => {
  try {
    return (await caches.match(OFFLINE_PAGE, { cacheName: PAGE_CACHE, ...MATCH })) !== undefined;
  } catch {
    return false;
  }
};

/** Every one of our built files a page, a style or a script names: in full, from `static/` as scripts name theirs, or next to a style. */
export function filesNamedIn(text: string, from: string): readonly string[] {
  const full = [...text.matchAll(/\/_next\/static\/[\w\-./~%?=&]+/g)].map(([path]) => path);
  const short = [...text.matchAll(/["'`](static\/(?:chunks|media)\/[\w\-./~%?=&]+)/g)].map(([, path]) => `/_next/${path}`);
  const beside = [...text.matchAll(/url\(\s*["']?(\.{1,2}\/[^"')\s]+)/g)].map(([, path]) => path);
  const found = [...full, ...short, ...beside].map((path) => new URL(path, from));
  return [...new Set(found.filter(({ pathname }) => pathname.startsWith(FILES) && /\.\w+$/.test(pathname)).map(({ pathname, search }) => pathname + search))];
}

/** The file out of the cache or from the server. Its name changes with what is in it, so a kept one is never old. */
async function keepFile(cache: Cache, path: string): Promise<Response> {
  const kept = await cache.match(path, MATCH);
  if (kept) return kept;
  const response = await fetch(path, { signal: AbortSignal.timeout(FILE_MS) });
  if (response.status !== 200 || response.redirected) throw new Error(`No ${path}`);
  await cache.put(path, response.clone());
  return response;
}

/** Fetches the page and its files. The page goes in last and what it no longer names goes after that, so whatever happens, the page that is kept has all of its files. */
async function fill(): Promise<void> {
  const response = await fetch(OFFLINE_PAGE, { cache: 'no-cache', signal: AbortSignal.timeout(FILE_MS) });
  // Signed out, it leads to the sign-in page.
  if (response.status !== 200 || response.redirected) return;
  const cache = await caches.open(PAGE_CACHE);
  const named = new Set<string>();
  let next = filesNamedIn(await response.clone().text(), window.location.origin);
  while (next.length > 0) {
    next.forEach((path) => named.add(path));
    const inside = await Promise.all(
      next.map(async (path) => {
        const file = await keepFile(cache, path);
        return /\.(css|js)(\?|$)/.test(path) ? filesNamedIn(await file.text(), new URL(path, window.location.origin).href) : [];
      }),
    );
    next = [...new Set(inside.flat())].filter((path) => !named.has(path));
  }
  await cache.put(OFFLINE_PAGE, response);
  for (const { url } of await cache.keys()) {
    const { pathname, search } = new URL(url);
    if (pathname !== OFFLINE_PAGE && !named.has(pathname + search)) await cache.delete(url, MATCH);
  }
}

/** One tab at a time, or one could drop the files of the page another just stored. */
export const keepOfflinePage = async (): Promise<void> => navigator.locks.request('menuontv.counter.page', { ifAvailable: true }, (lock) => (lock ? fill() : undefined));
