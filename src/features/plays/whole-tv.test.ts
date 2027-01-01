import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { act, cleanup, render } from '@testing-library/react';
import { createElement } from 'react';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { POST as BEAT } from '@/app/api/s/[token]/beat/route';
import { openCafe, type Cafe } from '@/features/orders/verify-harness';
import { closeStorage, openStorage, startPostgres, stopPostgres, STORES } from '@/features/orders/verify-storage';
import { LivePlayer } from '@/features/screen/components/live-player';
import type { ScreenBundle } from '@/features/screens/bundle';
import { getScreensRepository } from '@/features/screens/repository';
import { getPlaysRepository } from './plays-store';

// The heartbeat route is server code and the player needs a page, so this opens a page inside the server's environment.
await vi.hoisted(async () => {
  // @ts-expect-error -- jsdom comes without types, and only this line needs it
  const { JSDOM } = await import('jsdom');
  const { window } = new JSDOM('<!doctype html><body></body>', { url: 'http://localhost/s/tv', pretendToBeVisual: true });
  const names = ['window', 'document', 'HTMLElement', 'HTMLIFrameElement', 'Node', 'Element', 'MutationObserver', 'getComputedStyle', 'DOMException', 'Storage'] as const;
  for (const name of names) Object.defineProperty(globalThis, name, { value: name === 'window' ? window : window[name], configurable: true, writable: true });
  Object.defineProperty(globalThis, 'navigator', { value: window.navigator, configurable: true });
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
});
vi.mock('server-only', () => ({}));
vi.mock('next/cache', () => ({ refresh: vi.fn() }));
vi.mock('next/server', async (original) => ({ ...(await original<typeof import('next/server')>()), connection: async () => undefined }));
vi.mock('@/lib/document-store', async (original) => (await import('@/features/orders/verify-storage')).switchable(await original<typeof import('@/lib/document-store')>()));

/**
 * A whole TV with the real heartbeat behind it (MT-31, checks 1, 3, 4, 9 and 10): what was on its screen from start to
 * end, watched from outside, is what gets saved, hour by hour. Over 14 minutes it turns an hour, reloads mid-slide, loses
 * its internet, reloads without it, and has answers that never come back.
 */
const START = Date.parse('2027-01-01T11:55:02+05:30');
const HOUR = 3_600_000;
/** India's hours start at half past the UTC hour. */
const hourOf = (time: number): string => new Date(Math.floor((time + HOUR / 2) / HOUR) * HOUR - HOUR / 2).toISOString();
const MENU_MS = 18_000;
const PROMO_MS = 7_000;
/** A TV may draw a change a little late, so a slide that missed this much still counts. */
const SLACK_MS = 1_500;
const STEP_MS = 250;

type Network = 'on' | 'cut' | 'answers lost';
type Tally = Record<string, Record<string, number>>;

const bundle: ScreenBundle = {
  version: 'v1',
  name: 'Counter TV',
  layout: 'split',
  theme: 'paper',
  language: 'en',
  timing: { menuSeconds: MENU_MS / 1000, promoSeconds: PROMO_MS / 1000 },
  qrCodes: {},
  servedAt: START,
  restaurant: {
    name: 'Chai Point',
    tagline: '',
    categories: [{ id: 'chai', name: 'Chai', items: [{ id: 'ginger', name: 'Ginger chai', price: 35, diet: 'veg', emoji: 'x' }] }],
    promos: ['combo', 'new'].map((id) => ({ id: `promo-${id}`, kind: 'combo', label: 'Combo', headline: id, line: '', emoji: 'x' })),
    ads: [],
    ticker: [],
  },
};

const add = (tally: Tally, time: number, label: string): void => {
  const hour = (tally[hourOf(time)] ??= {});
  hour[label] = (hour[label] ?? 0) + 1;
};

beforeAll(startPostgres, 60_000);
afterAll(stopPostgres);

describe.each(STORES)('a TV and its counts, in %s', (store) => {
  let cafe: Cafe;
  let directory: string;
  let token: string;
  let network: Network;
  let pending: Promise<unknown>[];
  let lastSaved: number;
  let bodies: unknown[];

  const saved = async (): Promise<Tally> => {
    const tally: Tally = {};
    for (const { hour, slides } of await getPlaysRepository().read(cafe.id, new Date(0))) {
      for (const [label, [plays]] of Object.entries(slides)) (tally[new Date(hour).toISOString()] ??= {})[label] = (tally[new Date(hour).toISOString()]?.[label] ?? 0) + plays;
    }
    return tally;
  };

  const answer = async (url: string, init?: RequestInit): Promise<Response> => {
    if (network === 'cut') throw new TypeError('Failed to fetch');
    if (!url.endsWith('/beat')) return new Response(null, { status: 304 });
    const at = Date.now();
    bodies.push(JSON.parse(String(init?.body)));
    const response = await BEAT(new Request('http://localhost/api', { method: 'POST', headers: { 'content-type': 'application/json' }, body: init?.body }), { params: Promise.resolve({ token }) });
    expect(response.status).toBe(200);
    const body = (await response.json()) as { data: Record<string, unknown> };
    lastSaved = at;
    if (network === 'answers lost') throw new TypeError('Failed to fetch');
    return Response.json({ ...body, data: { ...body.data, version: bundle.version } });
  };

  const open = (initialBundle = bundle): void => void render(createElement(LivePlayer, { token, initialBundle, pairUrl: 'menu/pair' }));
  /** Plays for so many seconds, with `plan` saying what happens at which second, and returns what was seen whole. */
  async function play(seconds: number, plan: Readonly<Record<number, () => void>>): Promise<Tally> {
    const seen: { time: number; label: string }[] = [];
    let side = null as { label: string; since: number } | null;
    let openedAt = Date.now();
    open();
    for (let at = 0; at <= seconds * 1000; at += STEP_MS) {
      const event = plan[at / 1000];
      if (event) {
        event();
        if (event === reload) [side, openedAt] = [null, Date.now()];
      }
      await act(() => vi.advanceTimersByTimeAsync(STEP_MS));
      if (pending.length > 0) await act(async () => void (await Promise.allSettled(pending.splice(0))));
      const now = Date.now();
      const label = document.querySelector<HTMLElement>('[data-side]')!.dataset.side!;
      if (label !== side?.label) {
        if (side && Math.abs(now - side.since - PROMO_MS) <= SLACK_MS) seen.push({ time: now, label: side.label });
        side = { label, since: now };
      }
      // One menu page stays up all along, so its plays are only to be told from the clock.
      const turned = Math.floor(now / MENU_MS) * MENU_MS;
      if (turned > now - STEP_MS && turned - MENU_MS >= openedAt - SLACK_MS) seen.push({ time: turned, label: 'menu:0' });
    }
    const tally: Tally = {};
    for (const { time, label } of seen) if (time < lastSaved) add(tally, time, label);
    return tally;
  }
  const reload = (): void => {
    window.dispatchEvent(new window.Event('pagehide'));
    cleanup();
    open();
  };
  const become = (next: Network) => (): void => {
    network = next;
  };

  beforeEach(async () => {
    vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'performance'] });
    vi.setSystemTime(START);
    [network, pending, lastSaved, bodies] = ['on', [], 0, []];
    window.localStorage.clear();
    await openStorage(store);
    directory = await mkdtemp(join(tmpdir(), 'menuontv-whole-tv-'));
    process.env.PLAYS_DATA_FILE = join(directory, 'plays.json');
    cafe = await openCafe();
    token = (await getScreensRepository().createScreen(cafe.id, { name: 'Counter TV', layout: 'split', theme: 'paper', language: 'en' }, new Date())).token;
    vi.stubGlobal('fetch', (url: string, init?: RequestInit) => {
      const response = answer(url, init);
      pending.push(response.catch(() => undefined));
      return response;
    });
  });
  afterEach(async () => {
    cleanup();
    vi.useRealTimers();
    vi.unstubAllGlobals();
    delete process.env.PLAYS_DATA_FILE;
    await closeStorage();
    await rm(directory, { recursive: true, force: true });
  });

  it('match what was on the screen, across an hour, a reload, a cut, a reload in the cut and lost answers', async () => {
    const seen = await play(14 * 60, { 242: reload, 360: become('cut'), 420: reload, 540: become('answers lost'), 690: become('on') });
    const counted = Object.values(seen).flatMap((hour) => Object.values(hour)).reduce((sum, plays) => sum + plays, 0);
    expect(Object.keys(seen)).toHaveLength(2);
    expect(counted).toBeGreaterThan(140);
    expect(await saved()).toEqual(seen);
  }, 60_000);

  it('say what played and nothing else', async () => {
    await play(3 * 60, {});
    for (const body of bodies) {
      expect(Object.keys(body as object).sort()).toEqual(['counts', 'sentAt', 'slide', 'version']);
      for (const count of (body as { counts: object[] }).counts) expect(Object.keys(count).sort()).toEqual(['hour', 'run', 'slides']);
      expect(JSON.stringify(body)).not.toContain(token);
    }
    expect(JSON.stringify(bodies)).toContain('promo:promo-combo');
  }, 60_000);

  // A promo leaves at its end, in the middle of its turn too, so its last play is a short one (MT-26 with MT-31).
  it.each([0, 1, 2, 3, 4, 5, 6])('count a promo up to its end and each one after it once, when it ends %i s into a turn', async (into) => {
    const end = (Math.ceil(START / PROMO_MS) + 20) * PROMO_MS + into * 1_000;
    const [ending, ...others] = bundle.restaurant.promos;
    open({ ...bundle, restaurant: { ...bundle.restaurant, promos: [{ ...ending, endsAt: end }, ...others] } });
    const seen: Record<string, [plays: number, seconds: number]> = {};
    let side: { label: string; since: number } | null = null;
    let isFirst = true;
    while (Date.now() < end + 3 * 60_000) {
      await act(() => vi.advanceTimersByTimeAsync(STEP_MS));
      if (pending.length > 0) await act(async () => void (await Promise.allSettled(pending.splice(0))));
      const label = document.querySelector<HTMLElement>('[data-side]')!.dataset.side!;
      if (label === side?.label) continue;
      const before = side as { label: string; since: number } | null;
      side = { label, since: Date.now() };
      if (!before) continue;
      // The first slide was up before the page opened, so the TV may leave it out.
      if (isFirst) isFirst = false;
      else seen[before.label] = [(seen[before.label]?.[0] ?? 0) + 1, (seen[before.label]?.[1] ?? 0) + (Date.now() - before.since) / 1_000];
      if (before.label === 'promo:promo-combo') expect(before.since).toBeLessThan(end);
    }
    const ended = (await getPlaysRepository().read(cafe.id, new Date(0))).flatMap(({ slides }) => Object.entries(slides)).filter(([label]) => label === 'promo:promo-combo');
    const [plays, seconds] = ended.reduce(([p, s], [, [morePlays, moreSeconds]]) => [p + morePlays, s + moreSeconds], [0, 0]);
    expect(seen['promo:promo-combo'][0]).toBeGreaterThan(5);
    expect(plays).toBe(seen['promo:promo-combo'][0]);
    expect(Math.abs(seconds - seen['promo:promo-combo'][1])).toBeLessThanOrEqual(2);
  }, 60_000);

  it('never move a slide when nothing can be sent or kept', async () => {
    const changes = async (): Promise<number[]> => {
      const times: number[] = [];
      let label = '';
      open();
      for (let at = 0; at < 5 * 60_000; at += STEP_MS) {
        await act(() => vi.advanceTimersByTimeAsync(STEP_MS));
        if (pending.length > 0) await act(async () => void (await Promise.allSettled(pending.splice(0))));
        const next = document.querySelector<HTMLElement>('[data-side]')!.dataset.side!;
        if (next !== label) times.push(Date.now() - START);
        label = next;
      }
      cleanup();
      vi.setSystemTime(START);
      return times;
    };
    const usual = await changes();
    vi.stubGlobal('fetch', () => new Promise(() => undefined));
    const full = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('full', 'QuotaExceededError');
    });
    expect(await changes()).toEqual(usual);
    expect(usual.length).toBeGreaterThan(40);
    full.mockRestore();
  }, 60_000);
});
