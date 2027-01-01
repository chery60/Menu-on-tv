import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/** public/sw.js, run as a TV's browser does: what it saves, and what it plays when our server isn't there (MT-21). */

const ORIGIN = 'https://menuontv.in';
const PAGE = `${ORIGIN}/s/token`;
const BUNDLE = `${ORIGIN}/api/s/token/bundle`;
const PLAYER = `${ORIGIN}/player/player.js`;
const PHOTO = `${ORIGIN}/api/photos/chai`;

let saved: Map<string, Response>;
let network: (url: string, signal?: AbortSignal) => Promise<Response>;
let listeners: Map<string, (event: unknown) => void>;

const reply = (body: string, type: string, mark?: string, status = 200) => async (): Promise<Response> => new Response(status === 304 ? null : body, { status, headers: { 'Content-Type': type, ...(mark ? { 'X-MenuOnTV-Screen': mark } : {}) } });
const page = (menu: string) => reply(`<script id="screen-data">${menu}</script>`, 'text/html');
const MENU = '{"data":{"restaurant":{"categories":[]}}}';

/** What the TV gets for an address. */
async function load(url: string): Promise<string> {
  let answer: Promise<Response> | undefined;
  listeners.get('fetch')!({ request: { url, method: 'GET', mode: url === PAGE ? 'navigate' : 'cors' }, respondWith: (response: Promise<Response>) => (answer = response) });
  const settled = answer!;
  await vi.advanceTimersByTimeAsync(10_000);
  return (await settled).text();
}

beforeEach(() => {
  vi.useFakeTimers();
  saved = new Map();
  listeners = new Map();
  const cache = { match: async (url: string) => saved.get(url)?.clone(), put: async (url: string, response: Response) => void saved.set(url, response) };
  runInNewContext(readFileSync('public/sw.js', 'utf8'), {
    self: { addEventListener: (type: string, listener: (event: unknown) => void) => listeners.set(type, listener), location: { origin: ORIGIN }, skipWaiting: () => undefined },
    caches: { open: async () => cache },
    fetch: (request: string | { readonly url: string }, init?: RequestInit) => network(typeof request === 'string' ? request : request.url, init?.signal ?? undefined),
    AbortController,
    clearTimeout,
    URL,
    setTimeout,
    Promise,
    Error,
  });
});
afterEach(() => {
  vi.useRealTimers();
});

const WRONG: readonly [string, () => Promise<Response>][] = [
  ['a sign-in page', reply('sign in', 'text/html')],
  ['another server’s “no such TV”', reply('no longer works', 'text/html', undefined, 404)],
  ['somebody else’s JSON', reply('{}', 'application/json')],
  ['an error', reply('bad gateway', 'text/html', undefined, 502)],
  ['a dropped connection', async () => Promise.reject(new TypeError('Failed to fetch'))],
  ['nothing at all', () => new Promise(() => undefined)],
];

describe('a TV that loads its page while something else answers', () => {
  it.each(WRONG)('plays its saved copy through %s, and keeps it', async (_, wrong) => {
    const good: Record<string, () => Promise<Response>> = { [PAGE]: page('menu'), [BUNDLE]: reply(MENU, 'application/json'), [PLAYER]: reply('player', 'application/javascript; charset=utf-8') };
    network = (url) => good[url]();
    for (const url of Object.keys(good)) await load(url);
    network = wrong;
    for (const [url, text] of [[PAGE, 'menu'], [BUNDLE, MENU], [PLAYER, 'player']]) expect(await load(url)).toContain(text);
    network = (url) => (url === PAGE ? page('new menu')() : good[url]());
    expect(await load(PAGE)).toContain('new menu');
  });

  it('hangs up on every request that gets no answer, as each holds one of the browser’s six connections', async () => {
    network = page('menu');
    await load(PAGE);
    let open = 0;
    network = (_url, signal) => {
      open += 1;
      return new Promise((_, drop) => signal?.addEventListener('abort', () => drop(new Error(`${(open -= 1)} left`))));
    };
    await load(PAGE);
    listeners.get('fetch')!({ request: { url: PHOTO, method: 'GET', mode: 'no-cors' }, respondWith: (response: Promise<Response>) => response.catch(() => undefined) });
    listeners.get('message')!({ data: { type: 'cache', urls: [PAGE, BUNDLE, PLAYER] }, waitUntil: () => undefined });
    await vi.advanceTimersByTimeAsync(1_000);
    expect(open).toBe(5);
    await vi.advanceTimersByTimeAsync(15_000);
    expect(open).toBe(0);
  });

  it('never saves a wrong answer, from the page’s list or for a photo', async () => {
    network = reply('sign in', 'text/html');
    await load(PHOTO);
    const work: Promise<unknown>[] = [];
    listeners.get('message')!({ data: { type: 'cache', urls: [PAGE, BUNDLE, PLAYER] }, waitUntil: (done: Promise<unknown>) => work.push(done) });
    await Promise.all(work);
    expect([...saved.keys()]).toEqual([]);
    network = reply('photo', 'image/webp');
    expect(await load(PHOTO)).toBe('photo');
    expect([...saved.keys()]).toEqual([PHOTO]);
  });

  it.each([
    ['in the header', 'no longer works', 'removed'],
    ['in the page alone', 'no longer works<!-- menuontv: this screen was removed -->', undefined],
  ])('shows that the TV was removed when our server says so, %s', async (_, text, mark) => {
    network = page('menu');
    await load(PAGE);
    network = reply(text, 'text/html', mark, 404);
    expect(await load(PAGE)).toBe(text);
  });

  const offline = async () => Promise.reject(new TypeError('Failed to fetch'));
  it.each([
    ['was removed', 'menuontv: this screen was removed'],
    ['isn’t known, as one removed before our server kept a list of them', 'menuontv: this screen is not known here'],
  ])('never plays its old menu again once our server says that it %s, in an outage either, and plays when it is back', async (_, words) => {
    network = (url) => (url === PAGE ? page('old menu') : reply(MENU, 'application/json'))();
    for (const url of [PAGE, BUNDLE]) await load(url);
    for (const start of [reply(`card<!-- ${words} -->`, 'text/html', undefined, 404), offline, reply(`card<!-- ${words} -->`, 'text/html', undefined, 404), offline]) {
      network = start;
      expect(await load(PAGE)).toContain('card');
    }
    // The bundle goes to the player, which knows what to do with it, and is not saved over the menu.
    network = reply(`{"details":["${words}"]}`, 'application/json', undefined, 404);
    expect(await load(BUNDLE)).toContain(words);
    network = offline;
    expect(await load(BUNDLE)).toBe(MENU);
    network = page('new menu');
    expect(await load(PAGE)).toContain('new menu');
  });

  it('saves that word when the page asks, for a page that loaded before this worker ran', async () => {
    saved.set(PAGE, await page('old menu')());
    network = reply('card<!-- menuontv: this screen is not known here -->', 'text/html', undefined, 404);
    const work: Promise<unknown>[] = [];
    listeners.get('message')!({ data: { type: 'cache', urls: [PAGE] }, waitUntil: (done: Promise<unknown>) => work.push(done) });
    await Promise.all(work);
    network = offline;
    expect(await load(PAGE)).toContain('card');
  });
});
