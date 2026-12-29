import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { kitchenBoard } from './board';
import type { BoardTicket, KitchenBoard } from './contract';
import { applyMove } from './lifecycle';
import type { Order, OrderLine } from './schema';
import { setPrepMinutes, stationFor } from './settings';
import { display, kitchenOf, line, order } from './test-fixtures';
import { addDisplay, boardOf, cart, changeOrdering, dishes, linesOf, MINUTE, openCafe, placed, setClock, START, tap, ticketOf, withStations, withTimes, type Cafe } from './verify-harness';
import { closeStorage, openStorage } from './verify-storage';

/**
 * QA's checks of what to cook next (MT-108; MT-107 "What to cook next" and "How we'll know it works" 6). The expected
 * places come from the PRD's own numbers: start-by is the order's slowest dish minus this station's time, quick tickets
 * pass by at most 5 minutes, the same dish by at most 4, the last ticket of an order moves up by 5.
 */

vi.mock('server-only', () => ({}));
vi.mock('@/lib/document-store', async (original) => (await import('./verify-storage')).switchable(await original<typeof import('@/lib/document-store')>()));

const at = (minutes: number): number => START + minutes * MINUTE;

describe('the cooking order, through a kitchen display', () => {
  let cafe: Cafe;

  beforeEach(async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: START });
    await openStorage('the JSON file');
    vi.spyOn(console, 'info').mockImplementation(() => undefined);
    cafe = await openCafe((ordering) => withTimes(ordering));
  });
  afterEach(async () => {
    await closeStorage();
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  let table = 0;
  /** Places an order this many minutes after 1:00 pm. */
  const orderAtMinute = async (minutes: number, ...wanted: string[]): Promise<number> => {
    setClock(at(minutes));
    await boardOf(cafe.kitchen);
    return (await placed(cafe.tables[(table += 1) % 12].link, cart(dishes(...wanted)))).number;
  };
  const board = async (minutes: number): Promise<KitchenBoard> => {
    setClock(at(minutes));
    return (await boardOf(cafe.kitchen)).data;
  };
  const queue = async (minutes: number): Promise<number[]> => (await board(minutes)).tickets.map((ticket) => ticket.number);
  const move = async (type: 'start' | 'done' | 'undo', number: number, station?: string): Promise<void> => {
    const reply = await tap(cafe.kitchen, { type, lineIds: linesOf(ticketOf((await boardOf(cafe.kitchen)).data, number, station)) });
    expect(reply.status).toBe(200);
  };

  it('is first come, first served at one station, also for orders in the same minute', async () => {
    for (const [minutes, dish] of [[0, 'dosa'], [0, 'idli'], [1, 'thali Full'], [1.5, 'naan'], [3, 'dosa']] as const) await orderAtMinute(minutes, dish);
    expect(await queue(4)).toEqual([1, 2, 3, 4, 5]);
    expect((await board(4)).tickets.map((ticket) => ticket.reason)).toEqual([null, null, null, null, null]);
  });

  it('a quick ticket may pass a slow one, but not one placed more than 5 minutes before it, and says why', async () => {
    await changeOrdering(cafe, (ordering) => setPrepMinutes(ordering, 'drinks', 1));
    await orderAtMinute(0, 'biryani');
    await orderAtMinute(2, 'chai');
    const { tickets } = await board(2);
    expect(tickets.map((ticket) => ticket.number)).toEqual([2, 1]);
    expect(tickets[0].reason).toMatchObject({ kind: 'quick' });
    await move('done', 2);
    await orderAtMinute(5.1, 'chai');
    expect(await queue(6)).toEqual([1, 3]);
  });

  it.each([
    [7, [2, 1]],
    [8, [1, 2]],
  ])('a dish of %i minutes is quick only under 8', async (minutes, expected) => {
    await changeOrdering(cafe, (ordering) => setPrepMinutes(ordering, 'drinks', minutes));
    await orderAtMinute(0, 'biryani');
    await orderAtMinute(0.1, 'chai');
    expect(await queue(1)).toEqual(expected);
  });

  it('with Pay first, an order’s place counts from when it was paid', async () => {
    await changeOrdering(cafe, { payFirst: true });
    for (const minutes of [0, 1, 2]) await orderAtMinute(minutes, 'dosa');
    const unpaid = (await board(3)).awaitingPayment;
    for (const [minutes, number] of [[3, 2], [4, 3], [10, 1]]) {
      setClock(at(minutes));
      await tap(cafe.kitchen, { type: 'paid', orderId: unpaid.find((ticket) => ticket.number === number)!.orderId, amountPaise: 12_000 });
    }
    expect(await queue(10)).toEqual([2, 3, 1]);
  });

  it('the dish on now pulls the same dish up by at most 4 minutes, and says why', async () => {
    await orderAtMinute(0, 'dosa');
    await orderAtMinute(1, 'idli');
    await orderAtMinute(4.5, 'dosa');
    await orderAtMinute(5.5, 'dosa');
    expect(await queue(6)).toEqual([1, 2, 3, 4]);
    await move('start', 1);
    const { tickets } = await board(6);
    expect(tickets.map((ticket) => ticket.number)).toEqual([1, 3, 2, 4]);
    expect(ticketOf(await board(6), 3).reason).toMatchObject({ kind: 'same-dish' });
  });

  it('a started ticket stays first and never moves, whatever comes or goes', async () => {
    for (const minutes of [0, 1, 2, 3]) await orderAtMinute(minutes, 'biryani');
    await move('start', 3);
    setClock(at(3.5));
    await move('start', 2);
    expect(await queue(4)).toEqual([3, 2, 1, 4]);
    await orderAtMinute(5, 'chai');
    await orderAtMinute(5, 'biryani');
    expect((await queue(6)).slice(0, 2)).toEqual([3, 2]);
    expect((await queue(60)).slice(0, 2)).toEqual([3, 2]);
    await move('undo', 3);
    expect((await queue(60))[0]).toBe(2);
  });

  it('several dishes on one ticket take as long as the slowest', async () => {
    await orderAtMinute(0, 'dosa', 'biryani', 'chai');
    expect((await board(0)).tickets).toMatchObject([{ dueAt: new Date(at(25)).toISOString() }]);
  });

  describe('with a Grill and a Drinks station', () => {
    beforeEach(() => changeOrdering(cafe, withStations));

    it('the chai waits for the biryani, says when to start, and lets a later chai go first until then', async () => {
      await orderAtMinute(0, 'biryani', 'chai');
      await orderAtMinute(5, 'chai');
      const now = await board(5);
      expect(ticketOf(now, 1, 'Drinks').reason).toEqual({ kind: 'finish-together', startAt: at(21) });
      expect(now.tickets.filter((ticket) => ticket.station === 'Drinks').map((ticket) => ticket.number)).toEqual([2, 1]);
      expect(ticketOf(now, 1, 'Kitchen').reason).toBeNull();
      // From its start-by on, one placed more than 5 minutes later never passes it.
      await orderAtMinute(27, 'chai');
      const drinks = (await board(27)).tickets.filter((ticket) => ticket.station === 'Drinks').map((ticket) => ticket.number);
      expect(drinks.indexOf(1)).toBeLessThan(drinks.indexOf(3));
      expect(ticketOf(await board(27), 1, 'Drinks').reason?.kind).not.toBe('finish-together');
    });

    it('when the rest of an order is ready, its last ticket moves up by 5 minutes and no more, and says why', async () => {
      await orderAtMinute(0, 'dosa');
      await orderAtMinute(2, 'idli');
      await orderAtMinute(6, 'thali Full', 'naan');
      expect((await board(6)).tickets.filter((ticket) => ticket.station === 'Kitchen').map((ticket) => ticket.number)).toEqual([1, 2, 3]);
      await move('done', 3, 'Grill');
      const { tickets } = await board(7);
      expect(tickets.map((ticket) => ticket.number)).toEqual([1, 3, 2]);
      expect(tickets[1].reason).toEqual({ kind: 'rest-ready' });
    });

    it('every credit together still never passes a ticket placed more than 5 minutes before', async () => {
      await changeOrdering(cafe, (ordering) => setPrepMinutes(ordering, 'drinks', 1));
      await orderAtMinute(0, 'chai');
      await orderAtMinute(0.5, 'lassi');
      await orderAtMinute(6, 'chai', 'naan');
      await move('done', 3, 'Grill');
      await move('start', 1);
      const drinks = (await board(7)).tickets.filter((ticket) => ticket.station === 'Drinks').map((ticket) => ticket.number);
      expect(drinks).toEqual([1, 2, 3]);
    });

    it('an order’s slowest dish is never passed by a much later order because its drink was started late', async () => {
      // The biryani is the slowest dish, so its start-by is when the order was placed, whatever the Drinks station does.
      await orderAtMinute(0, 'biryani', 'chai');
      await orderAtMinute(7, 'biryani');
      expect((await board(7)).tickets.filter((ticket) => ticket.station === 'Kitchen').map((ticket) => ticket.number)).toEqual([1, 2]);
      await board(30);
      await move('start', 1, 'Drinks');
      expect((await board(30)).tickets.filter((ticket) => ticket.station === 'Kitchen').map((ticket) => ticket.number)).toEqual([1, 2]);
    });

    it('a ticket that leads only because an older one is held back isn’t called quick', async () => {
      await changeOrdering(cafe, (ordering) => setPrepMinutes(ordering, 'tandoor', 20));
      await orderAtMinute(0, 'biryani', 'naan');
      await orderAtMinute(2, 'naan');
      const grill = (await board(2)).tickets.filter((ticket) => ticket.station === 'Grill');
      expect(grill.map((ticket) => ticket.number)).toEqual([2, 1]);
      expect(grill[0].reason?.kind).not.toBe('quick');
    });

    it('two displays put the same tickets in the same order', async () => {
      const second = await addDisplay(cafe.id, null);
      const drinks = await addDisplay(cafe.id, ['Drinks']);
      for (const [minutes, ...wanted] of [[0, 'biryani', 'chai'], [1, 'chai'], [2, 'lassi', 'naan'], [3, 'dosa', 'lassi'], [4, 'chai']] as [number, ...string[]][]) await orderAtMinute(minutes, ...wanted);
      const all = (await board(5)).tickets.map((ticket) => ticket.id);
      await boardOf(cafe.kitchen);
      expect((await boardOf(second)).data.tickets.map((ticket) => ticket.id)).toEqual(all);
      const own = (await boardOf(drinks)).data.tickets.map((ticket) => ticket.id);
      expect(all.filter((id) => own.includes(id))).toEqual(own);
    });
  });
});

/** Repeatable random numbers, so a failure can be run again from its seed. */
function randomFrom(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let mixed = Math.imul(state ^ (state >>> 15), 1 | state);
    mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4_294_967_296;
  };
}

const PREP: Readonly<Record<string, number>> = { mains: 8, rice: 25, tandoor: 12, drinks: 2 };
const KITCHENS = {
  'one station': kitchenOf({ stations: [{ id: 'kitchen', name: 'Kitchen', categoryIds: [] }], prepMinutes: PREP }),
  'three stations': kitchenOf({ prepMinutes: PREP }),
} as const;
const MENU = [['dosa', 'mains'], ['idli', 'mains'], ['biryani', 'rice'], ['naan', 'tandoor'], ['kebab', 'tandoor'], ['chai', 'drinks'], ['lassi', 'drinks']] as const;

const minutesOf = (dishes: readonly { readonly itemId: string }[]): number => Math.max(...dishes.map(({ itemId }) => PREP[MENU.find(([dish]) => dish === itemId)![1]]));

/**
 * The latest start-by the PRD allows: a ticket waits only for a slower dish of its own order, so they finish together.
 * If that slower dish started late, waiting for it is still allowed; waiting for a quicker one never is.
 */
function startBy(ticket: BoardTicket, { lines }: Order, stationOf: (line: OrderLine) => string): number {
  const own = minutesOf(ticket.lines);
  const queued = Date.parse(ticket.queuedAt);
  const stations = [...new Set(lines.map(stationOf))].filter((station) => station !== ticket.station).map((station) => lines.filter((entry) => stationOf(entry) === station));
  const finishes = stations.filter((dishes) => minutesOf(dishes) > own).map((dishes) => {
    const started = dishes.flatMap((entry) => (entry.startedAt ? [Date.parse(entry.startedAt)] : []));
    return (started.length > 0 ? Math.min(...started) : queued) + minutesOf(dishes) * MINUTE;
  });
  return Math.max(queued, ...finishes.map((finish) => finish - own * MINUTE));
}

const brief = (ticket: BoardTicket, zero: number): string => `#${ticket.number} ${ticket.station} (${ticket.lines.map((entry) => entry.itemId).join('+')}), placed at minute ${((Date.parse(ticket.queuedAt) - zero) / MINUTE).toFixed(1)}`;

/**
 * Three hours of lunch: orders arrive faster than the cooks finish, who mostly take the top ticket and sometimes don't,
 * and undo a tap now and then. Checks the whole board every half minute and gives back what broke.
 */
function rush(kitchen: keyof typeof KITCHENS, seed: number): { readonly problems: readonly string[]; readonly orders: number; readonly passes: number } {
  const random = randomFrom(seed);
  const ordering = { ...KITCHENS[kitchen], devices: [display('all')] };
  let orders: ReadonlyMap<string, Order> = new Map();
  const problems: string[] = [];
  let passes = 0;
  let startedBefore: readonly string[] = [];
  const apply = (type: 'start' | 'done' | 'undo', lineIds: readonly string[], now: number): void => {
    orders = new Map([...orders].map(([id, entry]) => [id, applyMove(entry, { type, lineIds: [...lineIds] }, new Date(now))]));
  };

  for (let half = 0; half < 360; half += 1) {
    const now = START + half * 30_000;
    if (random() < 0.3 && half < 300) {
      const id = `o${orders.size + 1}`;
      const wanted = Array.from({ length: 1 + Math.floor(random() * 3) }, () => MENU[Math.floor(random() * MENU.length)]);
      const lines = wanted.map(([itemId, categoryId], index) => line({ id: `${id}:${index + 1}`, itemId, categoryId, name: itemId }));
      orders = new Map([...orders, [id, order({ id, number: orders.size + 1, lines, placedAt: new Date(now - Math.floor(random() * 30_000)).toISOString() })]]);
    }
    const board = kitchenBoard({ restaurant: 'x', ordering, device: ordering.devices[0], checkIns: { all: new Date(now).toISOString() }, orders: [...orders.values()], now });

    const cooking = board.tickets.filter((ticket) => ticket.cooking);
    if (board.tickets.slice(0, cooking.length).some((ticket) => !ticket.cooking)) problems.push(`minute ${half / 2}: a waiting ticket is above a started one`);
    const kept = cooking.map((ticket) => ticket.id).filter((id) => startedBefore.includes(id));
    if (kept.join() !== startedBefore.filter((id) => kept.includes(id)).join()) problems.push(`minute ${half / 2}: started tickets changed places`);

    const waiting = board.tickets.slice(cooking.length);
    for (const [index, ahead] of waiting.entries()) {
      for (const behind of waiting.slice(index + 1)) {
        if (ahead.station !== behind.station || ahead.queuedAt <= behind.queuedAt) continue;
        passes += 1;
        const due = startBy(behind, orders.get(behind.orderId)!, ({ categoryId }) => stationFor(ordering, categoryId).name);
        const late = Date.parse(ahead.queuedAt) - due;
        if (late > 5 * MINUTE) problems.push(`minute ${half / 2}: ${brief(ahead, START)} passed ${brief(behind, START)}, whose start-by was ${(late / MINUTE).toFixed(1)} minutes before the newer order came`);
        if (due === Date.parse(behind.queuedAt) && ahead.reason === null) problems.push(`minute ${half / 2}: ${brief(ahead, START)} passed ${brief(behind, START)} without saying why`);
      }
    }

    startedBefore = cooking.map((ticket) => ticket.id);
    for (const ticket of cooking) {
      const startedAt = Math.min(...ticket.lines.flatMap((entry) => (entry.startedAt ? [Date.parse(entry.startedAt)] : [])));
      const minutes = minutesOf(ticket.lines);
      if (random() < 0.01) apply('undo', linesOf(ticket), now);
      else if (now - startedAt >= minutes * MINUTE) apply('done', linesOf(ticket), now);
    }
    for (const station of new Set(waiting.map((ticket) => ticket.station))) {
      if (cooking.filter((ticket) => ticket.station === station).length >= 2) continue;
      const own = waiting.filter((ticket) => ticket.station === station);
      const next = random() < 0.9 ? own.find((ticket) => ticket.reason?.kind !== 'finish-together') : own[Math.floor(random() * own.length)];
      if (next) apply('start', linesOf(next), now);
    }
  }
  return { problems, orders: orders.size, passes };
}

describe('a long lunch rush', () => {
  const SEEDS = Array.from({ length: 25 }, (_, index) => index + 1);

  it.each(['one station', 'three stations'] as const)('with %s, no ticket is ever passed by one placed more than 5 minutes later, started ones never move, and every ticket that moved says why', (kitchen) => {
    const runs = SEEDS.map((seed) => ({ seed, ...rush(kitchen, seed) }));
    // Proves the rush is one: many orders, and tickets that do pass each other.
    expect(runs.every((run) => run.orders > 60)).toBe(true);
    expect(runs.reduce((sum, run) => sum + run.passes, 0)).toBeGreaterThan(100);
    const broken = runs.filter((run) => run.problems.length > 0).map((run) => `seed ${run.seed}, ${run.problems.length} times, first: ${run.problems[0]}`);
    expect(broken).toEqual([]);
  }, 60_000);
});
