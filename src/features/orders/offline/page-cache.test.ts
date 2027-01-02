// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeLocks } from './fixtures';
import { filesNamedIn, hasOfflinePage, keepOfflinePage } from './page-cache';

const HOST = window.location.origin;
/** A browser's cache, and what the server has. */
let kept: Map<string, string>;
let site: Record<string, string>;
let isSignedOut: boolean;
let order: string[];

const cache = {
  match: async (url: string) => (kept.has(new URL(url, HOST).href) ? new Response(kept.get(new URL(url, HOST).href)) : undefined),
  put: async (url: string, response: Response) => {
    order.push(url);
    kept.set(new URL(url, HOST).href, await response.text());
  },
  keys: async () => [...kept.keys()].map((url) => ({ url })),
  delete: async (url: string) => kept.delete(url),
};
const paths = (): readonly string[] => [...kept.keys()].map((url) => url.slice(HOST.length)).toSorted();

const build = (id: string): Record<string, string> => ({
  '/studio/offline': `<link href="/_next/static/chunks/${id}.css"><script src="/_next/static/chunks/${id}.js"></script><script>self.__next_f.push([1,"[\\"/_next/static/chunks/shared.js\\"]"])</script>`,
  [`/_next/static/chunks/${id}.css`]: `@font-face{src:url(../media/${id}.woff2)}a{background:url("data:image/svg+xml,filter='url(%23n)'")}`,
  [`/_next/static/chunks/${id}.js`]: `load("static/chunks/lazy-${id}.js")`,
  [`/_next/static/chunks/lazy-${id}.js`]: `load("static/chunks/${id}.js")`,
  [`/_next/static/media/${id}.woff2`]: 'font',
  '/_next/static/chunks/shared.js': 'shared',
});

beforeEach(() => {
  kept = new Map();
  order = [];
  site = build('one');
  isSignedOut = false;
  fakeLocks();
  vi.stubGlobal('caches', { open: async () => cache, match: cache.match });
  vi.stubGlobal('fetch', async (path: string) => Object.defineProperty(new Response(site[path] ?? 'none', { status: site[path] ? 200 : 404 }), 'redirected', { value: isSignedOut }));
});
afterEach(() => vi.unstubAllGlobals());

describe('the copy of the page for a cut', () => {
  it('has every file the page needs, and goes in last', async () => {
    await keepOfflinePage();
    expect(paths()).toEqual(Object.keys(site).toSorted());
    expect(order.at(-1)).toBe('/studio/offline');
    expect(await hasOfflinePage()).toBe(true);
  });

  it('moves to a new version whole, and drops what that doesn’t need', async () => {
    await keepOfflinePage();
    site = build('two');
    await keepOfflinePage();
    expect(paths()).toEqual(Object.keys(site).toSorted());
  });

  it('stays as it was when a file is missing, the server fails, or nobody is signed in', async () => {
    await keepOfflinePage();
    const before = kept.get(`${HOST}/studio/offline`);
    site = build('two');
    delete site['/_next/static/media/two.woff2'];
    await expect(keepOfflinePage()).rejects.toThrow('two.woff2');
    site = {};
    await keepOfflinePage();
    site = build('three');
    isSignedOut = true;
    await keepOfflinePage();
    expect(kept.get(`${HOST}/studio/offline`)).toBe(before);
    for (const path of Object.keys(build('one'))) expect(paths()).toContain(path);
  });

  it('finds files with a version after their name', () => {
    expect(filesNamedIn('src="/_next/static/chunks/a.js?dpl=x1"', HOST)).toEqual(['/_next/static/chunks/a.js?dpl=x1']);
  });
});

describe('the worker', () => {
  type Answer = Response | undefined;
  const PAGE = 'the page for a cut';

  /** `public/counter-sw.js` as a browser runs it. `line`: what the internet does. */
  function worker(line: () => Promise<Response>, stored: Record<string, string>) {
    const listeners: Record<string, (event: object) => void> = {};
    runInNewContext(readFileSync('public/counter-sw.js', 'utf8'), {
      self: { addEventListener: (type: string, run: (event: object) => void) => (listeners[type] = run), location: { origin: 'https://menu.test' } },
      caches: { match: async (url: string) => (stored[url] ? new Response(stored[url]) : undefined) },
      fetch: line,
      Response: { redirect: (to: string, status: number) => new Response(null, { status, headers: { location: to } }) },
      URL,
      Promise,
      setTimeout,
    });
    return (path: string, more: object = {}): Promise<Answer> | undefined => {
      let answer: Promise<Answer> | undefined;
      listeners.fetch({ request: { url: path.startsWith('http') ? path : `https://menu.test${path}`, method: 'GET', mode: 'navigate', ...more }, respondWith: (given: Promise<Answer>) => (answer = given) });
      return answer;
    };
  }
  const online = async (): Promise<Response> => new Response('live');
  const cut = (): Promise<Response> => Promise.reject(new TypeError('Failed to fetch'));

  it('sends a page that gets no answer to the page for a cut, which opens at once', async () => {
    const load = worker(cut, { '/studio/offline': PAGE });
    expect((await load('/studio/orders'))?.headers.get('location')).toBe('/studio/offline');
    expect(await (await load('/studio/offline?pay=o12'))?.text()).toBe(PAGE);
  });

  it('waits 10 seconds for a line that hangs', async () => {
    vi.useFakeTimers();
    const answer = worker(() => new Promise(() => undefined), { '/studio/offline': PAGE })('/studio/orders');
    const seen = vi.fn();
    void answer?.then(seen);
    await vi.advanceTimersByTimeAsync(9_900);
    expect(seen).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(200);
    expect(seen.mock.calls[0][0].headers.get('location')).toBe('/studio/offline');
    vi.useRealTimers();
  });

  it.each([500, 502, 503])('sends a page our server answers with %i to the page for a cut', async (status) => {
    const load = worker(async () => new Response('broken', { status }), { '/studio/offline': PAGE });
    expect((await load('/studio/orders/new'))?.headers.get('location')).toBe('/studio/offline');
    expect(await (await load('/studio/offline'))?.text()).toBe(PAGE);
  });

  it('leaves every other answer alone, and everything on a device without the page for a cut', async () => {
    const answering = (status: number, stored: Record<string, string>) => worker(async () => new Response(null, { status }), stored)('/studio/orders');
    for (const status of [200, 302, 401, 403, 404]) expect((await answering(status, { '/studio/offline': PAGE }))?.status).toBe(status);
    expect((await answering(500, {}))?.status).toBe(500);
    await expect(worker(cut, {})('/studio/orders')).rejects.toThrow('Failed to fetch');
  });

  it('answers built files from the copy when they are there, and nothing else', async () => {
    const file = 'https://menu.test/_next/static/chunks/a.js';
    const load = worker(online, { '/studio/offline': PAGE, [file]: 'kept' });
    const script = { mode: 'no-cors' };
    expect(await (await load('/_next/static/chunks/a.js', script))?.text()).toBe('kept');
    expect(await (await load('/_next/static/chunks/b.js', script))?.text()).toBe('live');
    for (const path of ['/order-sw.js', '/api/studio/offline', '/studio/orders?_rsc=1', 'https://elsewhere.test/_next/static/chunks/a.js']) expect(load(path, { mode: 'cors' }), path).toBeUndefined();
    expect(load('/studio/orders', { method: 'POST' })).toBeUndefined();
  });
});
