import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { GET as BUNDLE } from '@/app/api/s/[token]/bundle/route';
import { GET as EVENTS } from '@/app/api/s/[token]/events/route';
import { getOrdersRepository } from '@/features/orders/orders-store';
import { sendTestOrder } from '@/features/orders/studio';
import { boardOf, cart, changeOrdering, dishes, get, linesOf, openCafe, pass, placed, START, statusOf, tap, ticketOf, type Cafe } from '@/features/orders/verify-harness';
import { closeStorage, openStorage, startPostgres, stopPostgres, STORES } from '@/features/orders/verify-storage';
import { getScreensRepository } from '@/features/screens/repository';
import type { PickupActions } from './contract';
import { loadPickup } from './live';
import type { PickupMessage } from './message';

/**
 * QA's checks of ready numbers and wait times (MT-40, MT-41), from docs/prd/mt-40-ready-numbers-and-wait.md: what a TV and
 * a guest are really sent, on both kinds of storage. The strip itself is checked in a browser once it is built.
 */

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

beforeAll(startPostgres, 60_000);
afterAll(stopPostgres);

describe.each(STORES)('ready numbers as a TV gets them, on %s', (store) => {
  let cafe: Cafe;
  let tv: { readonly id: string; readonly token: string };

  beforeEach(async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: START });
    await openStorage(store);
    for (const level of ['log', 'info', 'warn', 'error'] as const) vi.spyOn(console, level).mockImplementation(() => undefined);
    cafe = await openCafe();
    session.token = cafe.token;
    tv = await screen(cafe.id);
    expect((await actions.setReadyNumbersAction(tv.id, true)).status).toBe('ok');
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
  /** All of a TV's menu, but for the time it was served. */
  const bundle = async (token: string): Promise<string> => (await (await BUNDLE(get(), { params: Promise.resolve({ token }) })).text()).replace(/"servedAt":\d+/, '');

  /** Everything a TV is sent on connecting: past what the server shares between TVs, then until it has said its piece. */
  async function connect(token: string): Promise<{ readonly text: string; readonly said: PickupMessage | null; readonly version: string | undefined }> {
    pass(0.05);
    const controller = new AbortController();
    const reader = (await EVENTS(get(undefined, controller.signal), { params: Promise.resolve({ token }) })).body!.getReader();
    const decoder = new TextDecoder();
    let text = '';
    const reading = (async () => {
      for (let chunk = await reader.read(); !chunk.done; chunk = await reader.read()) text += decoder.decode(chunk.value);
    })();
    // The numbers are read beside the version, so give a TV that gets none the same time.
    for (let turn = 0; turn < 40 && !text.includes('event: pickup'); turn += 1) await new Promise((done) => setTimeout(done, 10));
    controller.abort();
    await reading;
    const data = text.match(/event: pickup\ndata: (.+)/)?.[1];
    return { text, said: data ? (JSON.parse(data) as PickupMessage) : null, version: text.match(/event: version\ndata: (\S+)/)?.[1] };
  }
  const numbers = async (token = tv.token) => (await connect(token)).said?.numbers.map(({ number }) => number) ?? null;

  const takeaway = (words = 'dosa', name = 'Asha Venkatesh') => cart(dishes(words), { service: 'takeaway', pickupName: name });
  async function order(input = takeaway(), at: Pick<Cafe, 'reception' | 'kitchen'> = cafe, link = at.reception) {
    await boardOf(at.kitchen);
    const { secret, number } = await placed(link, input);
    const { data } = await boardOf(at.kitchen);
    const { orderId } = ticketOf(data, number);
    const lineIds = data.tickets.filter((ticket) => ticket.orderId === orderId).flatMap(linesOf);
    return { secret, number, orderId, ready: () => tap(at.kitchen, { type: 'done', lineIds }), undo: () => tap(at.kitchen, { type: 'undo', lineIds }), collected: () => tap(at.kitchen, { type: 'complete', orderId }) };
  }
  /** Orders that each took this many minutes, one after the other, and are gone. */
  async function cook(count: number, minutes: number): Promise<void> {
    for (let turn = 0; turn < count; turn += 1) {
      const one = await order(takeaway('chai'));
      pass(minutes);
      await one.ready();
      await one.collected();
    }
  }
  const minutesLeft = async (secret: string): Promise<number | null | undefined> => {
    const { readyAround } = (await statusOf(secret)).data;
    return typeof readyAround === 'string' ? (Date.parse(readyAround) - Date.now()) / 60_000 : readyAround;
  };

  it('never mixes two restaurants, whoever asks', async () => {
    const other = await openCafe();
    const theirs = await screen(other.id);
    session.token = other.token;
    await actions.setReadyNumbersAction(theirs.id, true);
    await actions.callNumberAction(808);
    await (await order(takeaway(), other)).ready();
    session.token = cafe.token;
    await actions.callNumberAction(57);
    expect(await numbers()).toEqual([57]);
    // Their owner takes 57 down, or turns our TV off: nothing of ours changes.
    session.token = other.token;
    await actions.collectNumberAction(57);
    expect((await actions.setReadyNumbersAction(tv.id, false)).status).toBe('error');
    expect(await numbers()).toEqual([57]);
    expect((await numbers(theirs.token))?.includes(57)).toBe(false);
    expect((await numbers(theirs.token))?.includes(808)).toBe(true);
  });

  it('shows no table’s, no test, no unpaid, no cancelled and no unfinished order', async () => {
    await changeOrdering(cafe, { payFirst: true });
    await boardOf(cafe.kitchen);
    const open = async () => getOrdersRepository().open(cafe.id, new Date());
    /** Pays for an order and finishes it. The kitchen doesn't get it before that. */
    const payAndFinish = async (link: string, input: ReturnType<typeof cart>): Promise<{ readonly id: string; readonly number: number }> => {
      const { number } = await placed(link, input);
      const { id, lines } = (await open()).find((entry) => entry.number === number)!;
      await tap(cafe.kitchen, { type: 'paid', orderId: id, amountPaise: 12_000 });
      await tap(cafe.kitchen, { type: 'done', lineIds: lines.map((line) => line.id) });
      return { id, number };
    };
    const table = await payAndFinish(cafe.tables[0].link, cart(dishes('dosa')));
    await placed(cafe.reception, takeaway());
    await sendTestOrder(cafe.restaurant, new Date());
    const test = (await getOrdersRepository().open(cafe.id, new Date())).find((entry) => entry.test)!;
    await tap(cafe.kitchen, { type: 'done', lineIds: test.lines.map((line) => line.id) });
    const { number: cancelled } = await placed(cafe.reception, takeaway());
    await tap(cafe.kitchen, { type: 'cancel', orderId: (await open()).find((entry) => entry.number === cancelled)!.id, reason: 'No gas' });
    // The table's and the test order are ready for certain, so the TV leaves them out by what they are.
    const states = (await getOrdersRepository().open(cafe.id, new Date())).filter((entry) => entry.state === 'ready').map((entry) => entry.id);
    expect(states).toEqual(expect.arrayContaining([table.id, test.id]));
    expect(await numbers()).toEqual([]);
    // One we do pay for and finish is there.
    const mine = await payAndFinish(cafe.reception, takeaway());
    expect(await numbers()).toEqual([mine.number]);
  });

  it('sends a TV numbers, times and one wait, and nothing that says who or what', async () => {
    const one = await order(cart([{ ...dishes('dosa')[0], note: 'No peanuts for Kabir' }], { service: 'takeaway', pickupName: 'Asha Venkatesh' }));
    await one.ready();
    await actions.callNumberAction(4_321);
    const { text, said } = await connect(tv.token);
    expect(said).toEqual({ numbers: [{ number: 4_321, readyAt: expect.any(Number) }, { number: one.number, readyAt: expect.any(Number) }], waitMinutes: null, now: expect.any(Number) });
    const all = text + (await bundle(tv.token));
    for (const secret of ['Asha', 'Venkatesh', 'Kabir', 'peanuts', one.orderId, one.secret, cafe.id, '4321"']) expect(all).not.toContain(secret);
    expect(await bundle(tv.token)).not.toMatch(/4321|readyAt|waitMinutes/);
  });

  it('leaves the menu and its version alone whatever numbers do, and a TV with it off exactly as it was', async () => {
    const quiet = await screen(cafe.id);
    const [before, plain] = [await bundle(tv.token), await bundle(quiet.token)];
    const { version } = await connect(tv.token);
    const one = await order();
    await one.ready();
    await actions.callNumberAction(57);
    const [withNumbers, without] = [await connect(tv.token), await connect(quiet.token)];
    expect(withNumbers.said?.numbers).toHaveLength(2);
    expect(withNumbers.version).toBe(version);
    expect(await bundle(tv.token)).toBe(before);
    expect(without.said).toBeNull();
    expect(await bundle(quiet.token)).toBe(plain);
    expect(plain).not.toContain('readyNumbers');
  });

  it('lets no number stay: collected, taken back or 15 minutes old, one at a time', async () => {
    const [first, second, third] = [await order(), await order(), await order()];
    await first.ready();
    pass(5);
    await second.ready();
    await third.ready();
    expect((await numbers())?.slice().sort((a, b) => a - b)).toEqual([first.number, second.number, third.number]);
    await second.collected();
    await third.undo();
    expect(await numbers()).toEqual([first.number]);
    pass(9.5);
    expect(await numbers()).toEqual([first.number]);
    pass(0.5);
    expect(await numbers()).toEqual([]);
    // Taken back and finished again, it is new, with its own 15 minutes.
    await first.undo();
    pass(1);
    await first.ready();
    pass(14);
    expect(await numbers()).toEqual([first.number]);
    pass(1);
    expect(await numbers()).toEqual([]);
  });

  it('keeps every number that is called at the same moment', async () => {
    const asked = [11, 22, 33, 44, 55, 66];
    await Promise.all(asked.map((number) => actions.callNumberAction(number)));
    expect((await numbers())?.slice().sort((a, b) => a - b)).toEqual(asked);
    await Promise.all(asked.slice(1).map((number) => actions.collectNumberAction(number)));
    expect(await numbers()).toEqual([11]);
  });

  it('says a wait only from at least five orders of the last two hours', async () => {
    await cook(5, 12);
    expect(await minutesLeft((await order()).secret)).toBeCloseTo(12, 0);
    // From here on all of them are too old, as yesterday's are.
    pass(121);
    expect(await minutesLeft((await order()).secret)).toBeNull();
    await cook(3, 12);
    expect(await minutesLeft((await order()).secret)).toBeNull();
  });

  it('counts down, and works from the last twenty', async () => {
    await cook(3, 30);
    await cook(20, 2);
    const mine = await order();
    expect(await minutesLeft(mine.secret)).toBeCloseTo(2, 0);
    pass(4);
    // Past its time it isn't pushed later: the page says it is taking longer.
    expect(await minutesLeft(mine.secret)).toBeCloseTo(-2, 0);
  });

  it('leaves out of the average what somebody forgot, sold without internet, or tested', async () => {
    const forgotten = await order();
    pass(60);
    await cook(4, 10);
    await forgotten.ready();
    const offline = await order();
    await getOrdersRepository().change(cafe.id, [offline.orderId], (current) => ({ ...current, offline: { ref: 'KTP-1', pricesDiffer: false } }), new Date());
    pass(20);
    await offline.ready();
    await sendTestOrder(cafe.restaurant, new Date());
    const test = (await getOrdersRepository().open(cafe.id, new Date())).find((entry) => entry.test)!;
    pass(1);
    await tap(cafe.kitchen, { type: 'done', lineIds: test.lines.map((line) => line.id) });
    expect(await minutesLeft((await order()).secret)).toBeNull();
    await cook(1, 10);
    expect(await minutesLeft((await order()).secret)).toBeCloseTo(10, 0);
  });

  it('tells the TV a wait from the fifth order in the kitchen, and not one before, nor for orders waiting to be paid', async () => {
    await cook(5, 12);
    for (let count = 0; count < 4; count += 1) await order(takeaway('chai'));
    await changeOrdering(cafe, { payFirst: true });
    await placed(cafe.reception, takeaway('chai'));
    await placed(cafe.reception, takeaway('chai'));
    expect((await connect(tv.token)).said?.waitMinutes).toBeNull();
    await changeOrdering(cafe, { payFirst: false });
    await order(takeaway('chai'));
    expect((await connect(tv.token)).said?.waitMinutes).toBe(12);
  });

  it('a TV off, or a restaurant that never called, costs no reading of the orders', async () => {
    const quiet = await screen(cafe.id);
    const open = vi.spyOn(Object.getPrototypeOf(getOrdersRepository()), 'open');
    await connect(quiet.token);
    expect(open).not.toHaveBeenCalled();
    expect((await loadPickup({ screen: { restaurantId: cafe.id } as never, called: [] }, new Date())).numbers).toEqual([]);
  });
});
