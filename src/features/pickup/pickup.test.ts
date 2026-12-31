import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { GET as EVENTS } from '@/app/api/s/[token]/events/route';
import { getAccountsRepository } from '@/features/accounts/repository';
import type { OrderingActions } from '@/features/orders/setup-contract';
import { guestOrderVersion } from '@/features/orders/guest';
import { getOrdersRepository } from '@/features/orders/orders-store';
import { sendTestOrder } from '@/features/orders/studio';
import { boardOf, cart, changeOrdering, dishes, get, linesOf, MINUTE, openCafe, pass, placed, START, statusOf, tap, ticketOf, type Cafe } from '@/features/orders/verify-harness';
import { closeStorage, openStorage, startPostgres, stopPostgres, STORES } from '@/features/orders/verify-storage';
import { getScreensRepository, MAX_CALLED } from '@/features/screens/repository';
import sweepCalledNumbers, { config } from '../../../netlify/functions/sweep-called-numbers';
import type { PickupActions } from './contract';
import { loadPickupDesk } from './desk';
import type { PickupMessage } from './message';

/** Ready numbers and how long orders take (MT-40, MT-41), from the kitchen's tap to what a TV and a guest are told, on both kinds of storage. */

vi.mock('server-only', () => ({}));
vi.mock('@/lib/document-store', async (original) => (await import('@/features/orders/verify-storage')).switchable(await original<typeof import('@/lib/document-store')>()));
vi.mock('next/cache', () => ({ refresh: vi.fn() }));
vi.mock('next/server', async (original) => ({ ...(await original<typeof import('next/server')>()), connection: async () => undefined }));
const session = vi.hoisted(() => ({ token: null as string | null }));
vi.mock('next/headers', () => ({
  headers: async () => new Headers({ host: 'localhost:3000' }),
  cookies: async () => ({ get: (name: string) => (session.token && name === 'mt_session' ? { name, value: session.token } : undefined), set: () => undefined, delete: () => undefined }),
}));
const actions: PickupActions = await import('@/app/studio/pickup/actions');
const { updateOrderingAction }: Pick<OrderingActions, 'updateOrderingAction'> = await import('@/app/studio/orders/actions');

beforeAll(startPostgres, 60_000);
afterAll(stopPostgres);

/** A TV's stream as it reads it: every message, and only what it says now. */
async function watch(token: string) {
  const controller = new AbortController();
  const response = await EVENTS(get(undefined, controller.signal), { params: Promise.resolve({ token }) });
  const reader = response.body!.getReader();
  const decoder = new TextDecoder();
  let text = '';
  const reading = (async () => {
    for (let chunk = await reader.read(); !chunk.done; chunk = await reader.read()) text += decoder.decode(chunk.value);
  })();
  const told = () => [...text.matchAll(/event: pickup\ndata: (.+)/g)].map(([, data]) => JSON.parse(data) as PickupMessage);
  return { text: () => text, told, numbers: () => told().at(-1)?.numbers.map(({ number }) => number), versions: () => [...text.matchAll(/event: version/g)].length, close: async () => (controller.abort(), reading) };
}
const realTimeout = setTimeout;
const realWait = (ms: number) => new Promise((done) => realTimeout(done, ms));
/** One check of an open stream, past what the server shares between TVs, with real time for the reads behind it. For when nothing should be sent. */
const check = async (ms = 2_000): Promise<void> => {
  await vi.advanceTimersByTimeAsync(ms);
  await realWait(100);
};
/** Real time, since no fake clock moves the reads behind a stream. */
async function until<T>(read: () => T, wanted: T): Promise<void> {
  for (let turn = 0; turn < 300 && JSON.stringify(read()) !== JSON.stringify(wanted); turn += 1) await realWait(10);
  expect(read()).toEqual(wanted);
}
type Stream = Awaited<ReturnType<typeof watch>>;
/** What the TV has heard after its next check. */
const hears = async (stream: Stream, numbers: readonly number[]): Promise<void> => {
  await vi.advanceTimersByTimeAsync(2_000);
  await until(stream.numbers, numbers);
};
const hearsWait = async (stream: Stream, minutes: number | null): Promise<void> => {
  await vi.advanceTimersByTimeAsync(2_000);
  await until(() => stream.told().at(-1)?.waitMinutes, minutes);
};

describe.each(STORES)('ready numbers, on %s', (store) => {
  let cafe: Cafe;
  let tv: { readonly id: string; readonly token: string };

  beforeEach(async () => {
    vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval', 'setTimeout', 'clearTimeout'], now: START });
    await openStorage(store);
    for (const level of ['info', 'warn', 'error'] as const) vi.spyOn(console, level).mockImplementation(() => undefined);
    cafe = await openCafe();
    session.token = cafe.token;
    tv = await screen(cafe.id);
  });
  afterEach(async () => {
    session.token = null;
    await closeStorage();
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  async function screen(restaurantId: string) {
    const made = await getScreensRepository().createScreen(restaurantId, { name: 'Counter TV', layout: 'split', theme: 'night', language: 'en' }, new Date());
    return { id: made.screen.id, token: made.token };
  }
  const takeaway = (words = 'dosa') => cart(dishes(words), { service: 'takeaway', pickupName: 'Asha' });
  const order = async (input = takeaway(), link = cafe.reception) => {
    // A display that was asked for its board counts as on.
    await boardOf(cafe.kitchen);
    const { secret, number } = await placed(link, input);
    const { tickets } = (await boardOf(cafe.kitchen)).data;
    const { orderId } = ticketOf((await boardOf(cafe.kitchen)).data, number);
    const lineIds = tickets.filter((ticket) => ticket.orderId === orderId).flatMap(linesOf);
    return { secret, number, orderId, ready: () => tap(cafe.kitchen, { type: 'done', lineIds }), undo: () => tap(cafe.kitchen, { type: 'undo', lineIds }), collected: () => tap(cafe.kitchen, { type: 'complete', orderId }) };
  };
  const turnOn = () => actions.setReadyNumbersAction(tv.id, true);
  const staff = async (): Promise<void> => {
    // A code can be asked for again after a minute.
    pass(1.1);
    const accounts = getAccountsRepository();
    await accounts.addPerson(cafe.id, { channel: 'phone', value: '+919811111111' }, 'staff', new Date());
    const started = await accounts.startSignIn({ channel: 'phone', value: '+919811111111' }, new Date());
    const verified = started.status === 'sent' && (await accounts.verifySignIn(started.challengeId, started.code, new Date()));
    if (!verified || verified.status !== 'signed-in') throw new Error('expected to sign in');
    session.token = verified.token;
  };

  it('puts a number up at the next check, takes it down when it is collected or taken back, and never touches the menu', async () => {
    await turnOn();
    const stream = await watch(tv.token);
    await hears(stream, []);
    const mine = await order();
    await mine.ready();
    await hears(stream, [mine.number]);
    expect(stream.told().at(-1)).toEqual({ numbers: [{ number: mine.number, readyAt: expect.any(Number) }], waitMinutes: null, now: expect.any(Number) });
    const first = stream.told().at(-1)!.numbers[0].readyAt;
    await mine.undo();
    await hears(stream, []);
    pass(3);
    await mine.ready();
    await hears(stream, [mine.number]);
    expect(stream.told().at(-1)!.numbers[0].readyAt).toBeGreaterThanOrEqual(first + 3 * MINUTE);
    await mine.collected();
    await hears(stream, []);
    const before = stream.told().length;
    await check(10_000);
    expect([stream.told().length, stream.versions()]).toEqual([before, 1]);
    await stream.close();
  });

  it('sends only numbers, times and one wait, and says it all again when a TV comes back', async () => {
    await turnOn();
    await (await order()).ready();
    for (let count = 0; count < 5; count += 1) await order(takeaway('chai: my own note'));
    const streams = [await watch(tv.token), await watch(tv.token)];
    for (const stream of streams) {
      await hears(stream, [1]);
      expect(stream.text().replace(/event: version\ndata: \S+/g, '')).toMatch(/^(?:retry: \d+|event: pickup\ndata: \{"numbers":\[\{"number":\d+,"readyAt":\d+\}\],"waitMinutes":null,"now":\d+\}|\s)+$/);
      await stream.close();
    }
  });

  it('shows takeaway only: no table’s order, no test, and nothing for a TV with it off or of another restaurant', async () => {
    await turnOn();
    const other = await openCafe();
    const [off, theirs] = [await screen(cafe.id), await screen(other.id)];
    session.token = other.token;
    expect((await actions.setReadyNumbersAction(tv.id, false)).status).toBe('error');
    await actions.setReadyNumbersAction(theirs.id, true);
    session.token = cafe.token;
    await (await order(cart(dishes('dosa')), cafe.tables[0].link)).ready();
    await sendTestOrder(cafe.restaurant, new Date());
    const [test] = (await getOrdersRepository().open(cafe.id, new Date())).filter((entry) => entry.test);
    await tap(cafe.kitchen, { type: 'done', lineIds: test.lines.map((line) => line.id) });
    const mine = await order();
    await mine.ready();
    await actions.callNumberAction(57);
    const [on, quiet, elsewhere] = [await watch(tv.token), await watch(off.token), await watch(theirs.token)];
    // The typed number was called last, at the same moment.
    await hears(on, [57, mine.number]);
    await hears(elsewhere, []);
    await check();
    expect(quiet.told()).toEqual([]);
    for (const stream of [on, quiet, elsewhere]) await stream.close();
  });

  it.each([
    ['sold without internet', { offline: { ref: 'KTP-1', pricesDiffer: false } }],
    ['whose paper was printed without internet', { paperRef: 'KTP-1' }],
  ])('leaves out an order %s, until staff type its number', async (_, onPaper) => {
    await turnOn();
    const stream = await watch(tv.token);
    const [paper, usual] = [await order(), await order()];
    await getOrdersRepository().change(cafe.id, [paper.orderId], (current) => ({ ...current, ...onPaper }), new Date());
    await paper.ready();
    await usual.ready();
    await hears(stream, [usual.number]);
    expect((await loadPickupDesk(cafe.id, new Date())).showing.map(({ number }) => number)).toEqual([usual.number]);
    await actions.callNumberAction(paper.number);
    await hears(stream, [paper.number, usual.number]);
    await stream.close();
  });

  it('lets staff call and collect numbers, also with ordering off, and never touch a switch', async () => {
    await changeOrdering(cafe, { mode: 'off' });
    await staff();
    expect(await actions.callNumberAction(57)).toMatchObject({ status: 'error', message: expect.stringMatching(/No TV shows ready numbers/) });
    expect((await turnOn()).message).toMatch(/only an owner/i);
    expect((await updateOrderingAction({ tellWait: false })).message).toMatch(/only an owner/i);
    session.token = cafe.token;
    await turnOn();
    await staff();
    const stream = await watch(tv.token);
    expect(await actions.callNumberAction(57)).toMatchObject({ status: 'ok' });
    for (const wrong of [0, -1, 5.5, 12_345, NaN, '57', null, { number: 57 }]) expect((await actions.callNumberAction(wrong as number)).message).toBe('Use one to four digits.');
    await hears(stream, [57]);
    await actions.collectNumberAction(57);
    await hears(stream, []);
    await stream.close();
    session.token = null;
    expect((await actions.callNumberAction(57)).status).toBe('error');
  });

  it('shows a number once for a till’s and one of ours, until both are collected', async () => {
    await turnOn();
    const mine = await order();
    await mine.ready();
    pass(1);
    await actions.callNumberAction(mine.number);
    const stream = await watch(tv.token);
    await hears(stream, [mine.number]);
    expect((await loadPickupDesk(cafe.id, new Date())).showing.map(({ orderId }) => orderId)).toEqual([null, mine.orderId]);
    await mine.collected();
    await hears(stream, [mine.number]);
    await actions.collectNumberAction(mine.number);
    await hears(stream, []);
    await stream.close();
  });

  it('takes numbers down after 15 minutes, keeps at most fifty of a restaurant’s, and stores none for an hour', async () => {
    await turnOn();
    const screens = getScreensRepository();
    for (let number = 1; number <= MAX_CALLED; number += 1) expect(await screens.callNumber(cafe.id, number, new Date())).toBe('called');
    expect((await actions.callNumberAction(99)).message).toBe('50 numbers are up already. Mark some as collected first.');
    expect(await actions.callNumberAction(50)).toMatchObject({ status: 'ok' });
    expect((await loadPickupDesk(cafe.id, new Date())).showing).toHaveLength(MAX_CALLED);
    pass(15);
    expect((await loadPickupDesk(cafe.id, new Date())).showing).toEqual([]);
    expect(await actions.callNumberAction(99)).toMatchObject({ status: 'ok' });
    expect(await screens.calledNumbers(cafe.id)).toHaveLength(1);
    pass(15);
    await screens.recordBeat(tv.token, { version: null, slide: null }, new Date());
    expect(await screens.calledNumbers(cafe.id)).toEqual([]);
    await actions.callNumberAction(7);
    pass(15);
    await sweepCalledNumbers();
    expect(await screens.calledNumbers(cafe.id)).toEqual([]);
    expect(config.schedule).toBe('*/30 * * * *');
  });

  it('keeps its switch when the screen is edited, and changes the menu’s version only when it is on', async () => {
    const version = async () => {
      const stream = await watch(tv.token);
      await until(stream.versions, 1);
      await stream.close();
      return stream.text().match(/event: version\ndata: (\S+)/)?.[1];
    };
    const plain = await version();
    await turnOn();
    const roomy = await version();
    expect(roomy).not.toBe(plain);
    const input = { name: 'Counter TV', layout: 'split', theme: 'night', language: 'en' } as const;
    expect(await getScreensRepository().updateScreen(cafe.id, tv.id, input, new Date())).toMatchObject({ readyNumbers: true });
    expect(await version()).toBe(roomy);
    await actions.setReadyNumbersAction(tv.id, false);
    expect(await version()).toBe(plain);
  });

  it('tells the TV and the guest how long orders take, only when it knows, and not when the owner says no', async () => {
    await turnOn();
    const made: Awaited<ReturnType<typeof order>>[] = [];
    const cook = async (minutes: number): Promise<void> => {
      made.push(await order(takeaway('chai')));
      pass(minutes);
      await made.at(-1)!.ready();
      await made.at(-1)!.collected();
    };
    for (const minutes of [10, 12, 12, 14]) await cook(minutes);
    const early = await order();
    expect((await statusOf(early.secret)).data.readyAround).toBeNull();
    await tap(cafe.kitchen, { type: 'cancel', orderId: early.orderId, reason: 'x' });
    await cook(12);

    const mine = await order();
    const status = (await statusOf(mine.secret)).data;
    expect(Date.parse(status.readyAround ?? '') - Date.now()).toBe(12 * MINUTE);
    pass(4);
    const later = (await statusOf(mine.secret)).data;
    expect(later.readyAround).toBe(status.readyAround);
    expect(await guestOrderVersion(mine.secret, new Date())).toBe(later.version);

    const stream = await watch(tv.token);
    for (let count = 0; count < 3; count += 1) await order(takeaway('chai'));
    await hearsWait(stream, null);
    await order(takeaway('chai'));
    await hearsWait(stream, 12);
    await mine.ready();
    expect((await statusOf(mine.secret)).data).not.toHaveProperty('readyAround');
    await order(takeaway('chai'));
    await updateOrderingAction({ tellWait: false });
    await hearsWait(stream, null);
    expect((await statusOf((await order(takeaway('chai'))).secret)).data).not.toHaveProperty('readyAround');
    await stream.close();
  });

  it('says nothing about time to a guest whose order waits for payment', async () => {
    await changeOrdering(cafe, { payFirst: true });
    await boardOf(cafe.kitchen);
    const { secret } = await placed(cafe.reception, takeaway());
    expect((await statusOf(secret)).data).not.toHaveProperty('readyAround');
  });

  it('still tells the TV about its menu when the orders can’t be read', async () => {
    await turnOn();
    const broken = vi.spyOn(Object.getPrototypeOf(getOrdersRepository()), 'open').mockRejectedValue(new Error('down'));
    const stream = await watch(tv.token);
    await check();
    expect([stream.versions(), stream.told()]).toEqual([1, []]);
    broken.mockRestore();
    await getScreensRepository().updateScreen(cafe.id, tv.id, { name: 'Door TV', layout: 'split', theme: 'night', language: 'en' }, new Date());
    await hears(stream, []);
    await until(stream.versions, 2);
    await stream.close();
  });
});
