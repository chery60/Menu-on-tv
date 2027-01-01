import { randomUUID } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { NextRequest } from 'next/server';
import { getAccountsRepository } from '@/features/accounts/repository';
import { currentAccess, hasRestaurant, type RestaurantAccess } from '@/features/accounts/session';
import { comeBack, enter, setOwnPin } from '@/features/counter/run';
import { takePayment } from '@/features/orders/billing';
import { placeCounterOrder } from '@/features/orders/counter';
import { personOf } from '@/features/orders/done-by';
import { moveOrders } from '@/features/orders/kitchen';
import { offlineSaleSchema, type OfflineSale } from '@/features/orders/offline-contract';
import { recordSale } from '@/features/orders/offline-sales';
import { getOrderingRepository } from '@/features/orders/ordering-repository';
import { getOrdersRepository } from '@/features/orders/orders-store';
import type { OrdersRepository } from '@/features/orders/orders-repository';
import type { Order } from '@/features/orders/schema';
import type { PayRequest } from '@/features/orders/settle';
import { sendTestOrder } from '@/features/orders/studio';
import { cart, dishes, MINUTE, openCafe, pass, PRICES, setClock, START, type Cafe } from '@/features/orders/verify-harness';
import { closeStorage, openStorage, query, startPostgres, stopPostgres, STORES } from '@/features/orders/verify-storage';
import { generateToken, hashSecret } from '@/features/screens/tokens';
import type { CountedShift, CountShift, NoShift, OpenShift, ShiftActionState, ShiftRecord } from './contract';

/** Shifts through the real actions, on both kinds of storage (MT-118, checks 11 to 13, 17, 18 and 20). */

vi.mock('server-only', () => ({}));
vi.mock('next/cache', () => ({ refresh: vi.fn() }));
vi.mock('next/server', async (original) => ({ ...(await original<{ NextRequest: typeof NextRequest }>()), connection: async () => undefined, after: () => undefined }));
vi.mock('@/lib/document-store', async (original) => (await import('@/features/orders/verify-storage')).switchable(await original<typeof import('@/lib/document-store')>()));
const session = vi.hoisted(() => ({ token: null as string | null }));
vi.mock('next/headers', () => ({
  headers: async () => new Headers({ host: 'localhost:3000' }),
  cookies: async () => ({ get: (name: string) => (session.token && name === 'mt_session' ? { name, value: session.token } : undefined) }),
}));
const { startShiftAction, moveCashAction, countShiftAction, endShiftAction } = await import('@/app/studio/bills/shifts/actions');
const { loadDrawer, loadOpenShift, loadPassedOver, loadShift, loadShifts } = await import('./studio');

const NONE_WAITING = { waiting: 0, needsLook: { sales: 0, cashPaise: 0 } };
const RUPEE = 100;
let phones = 9_700_000_000;

beforeAll(startPostgres, 60_000);
afterAll(stopPostgres);

describe.each(STORES)('shifts, on %s', (store) => {
  let cafe: Cafe;
  let ravi: string;
  const logs: string[] = [];
  const now = (): Date => new Date();

  /** A new person at the cafe, signed in. Gives their session. */
  const join = async (name: string): Promise<string> => {
    const accounts = getAccountsRepository();
    const phone = { channel: 'phone', value: `+91${(phones += 1)}` } as const;
    await accounts.addPerson(cafe.id, phone, 'staff', now(), name);
    const started = await accounts.startSignIn(phone, now());
    const verified = started.status === 'sent' && (await accounts.verifySignIn(started.challengeId, started.code, now()));
    if (!verified || verified.status !== 'signed-in') throw new Error('expected to sign in');
    return verified.token;
  };
  /** As someone else, for one thing. */
  const as = async <T>(token: string | null, run: () => Promise<T>): Promise<T> => {
    const before = session.token;
    session.token = token;
    try {
      return await run();
    } finally {
      session.token = before;
    }
  };
  const access = async (): Promise<RestaurantAccess> => {
    const found = await currentAccess();
    if (!hasRestaurant(found)) throw new Error('Nobody is signed in.');
    return found;
  };
  const drawer = async <S extends NoShift | OpenShift | CountedShift>(status: S['status']): Promise<S> => {
    const page = await loadDrawer(await access(), now());
    expect(page.drawer.status).toBe(status);
    return page.drawer as S;
  };
  const everyShift = async (before: number | null) => {
    const page = await loadShifts(await access(), before);
    if (!page) throw new Error('This person doesn’t see every shift.');
    return page;
  };
  const open = () => drawer<OpenShift>('open');
  const counted = () => drawer<CountedShift>('counted');
  const none = () => drawer<NoShift>('none');
  const worked = async (action: Promise<ShiftActionState>): Promise<void> => {
    expect(await action).toEqual({ status: 'ok' });
    pass(1);
  };

  const start = (rupees: number) => worked(startShiftAction({ key: randomUUID(), cashPaise: rupees * RUPEE }));
  const moveCash = async (kind: 'in' | 'out', rupees: number, reason: string) => worked(moveCashAction({ key: randomUUID(), shiftId: (await open()).shiftId, kind, paise: rupees * RUPEE, reason }));
  const count = async (rupees: number, change: Partial<CountShift> = {}) => countShiftAction({ key: randomUUID(), shiftId: change.shiftId ?? (await open()).shiftId, countedPaise: rupees * RUPEE, onDevice: NONE_WAITING, ...change });
  const end = async (rupees: number, why = '') => {
    const shift = await counted();
    return endShiftAction({ key: randomUUID(), shiftId: shift.shiftId, count: shift.count, staysPaise: rupees * RUPEE, why });
  };

  const order = async (dish: string): Promise<Order> => {
    const placed = await placeCounterOrder(cafe.restaurant, cart(dishes(dish), { service: 'takeaway' }), now(), personOf(await access()));
    pass(1);
    return placed;
  };
  /** Sold and paid for by whoever is signed in. */
  const sell = async (dish: string, method: 'cash' | 'upi' | 'card' = 'cash', change: Partial<PayRequest> = {}): Promise<Order> => {
    const sold = await order(dish);
    await takePayment(cafe.restaurant, { key: randomUUID(), orderIds: [sold.id], leftOutIds: [], seenTotalPaise: sold.totalPaise, discount: null, payments: [{ method, paise: sold.totalPaise }], ...change }, true, now(), personOf(await access()));
    pass(1);
    return sold;
  };
  const giveBack = async (sold: Order, method: 'cash' | 'upi' = 'cash') => {
    const by = personOf(await access());
    await moveOrders(cafe.restaurant, { type: 'cancel', orderId: sold.id, reason: 'Ran out' }, true, now(), by);
    pass(1);
    await moveOrders(cafe.restaurant, { type: 'refunded', orderId: sold.id, key: randomUUID(), method, amountPaise: sold.totalPaise }, true, now(), by);
    pass(1);
  };

  beforeEach(async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    setClock(START);
    await openStorage(store);
    logs.splice(0);
    for (const level of ['info', 'warn', 'error'] as const) vi.spyOn(console, level).mockImplementation((line) => void logs.push(String(line)));
    cafe = await openCafe();
    session.token = cafe.token;
    ravi = await join('Ravi');
  });
  afterEach(async () => {
    session.token = null;
    vi.useRealTimers();
    vi.restoreAllMocks();
    await closeStorage();
  });

  it('add up a shift, and say nothing about it before the count (check 11)', async () => {
    session.token = ravi;
    await start(500);
    await sell('kebab');
    const naan = await sell('naan');
    await sell('biryani', 'upi');
    await sell('idli');
    await giveBack(naan);
    await moveCash('out', 100, 'Paid for milk');
    await moveCash('in', 30, 'Change from the bank');
    const [taken, back] = [PRICES.kebab + PRICES.naan + PRICES.idli, PRICES.naan];
    const expected = 50_000 + taken - back - 10_000 + 3_000;
    // Neither them nor the owner: no total, no sale and no word of what should be there.
    for (const token of [ravi, cafe.token]) {
      const page = await as(token, async () => JSON.stringify([await loadDrawer(await access(), now()), await loadShifts(await access(), null)]));
      expect(page).not.toMatch(/expected|taken|givenBack/i);
      for (const secret of [taken, taken - back, expected]) expect(page).not.toContain(String(secret));
    }
    const { shiftId } = await open();
    expect(await as(cafe.token, async () => loadShift(await access(), shiftId))).toBeNull();

    expect(await count(700)).toEqual({ status: 'ok' });
    const shift = await counted();
    expect(shift).toMatchObject({ count: 1, canCountAgain: true, startPaise: 50_000, countedPaise: 70_000, result: { startPaise: 50_000, takenPaise: taken, givenBackPaise: back, expectedPaise: expected, countedPaise: 70_000, latePaise: 0, staysPaise: null } });
    expect(shift.result?.takenOut).toMatchObject([{ reason: 'Paid for milk', paise: 10_000 }]);
    expect(shift.result?.putIn).toMatchObject([{ reason: 'Change from the bank', paise: 3_000 }]);
    pass(1);
    await worked(end(500));
    expect(await none()).toMatchObject({ leftPaise: 50_000, cashSince: false, last: { staysPaise: 50_000, expectedPaise: expected } });
  });

  it('count cash taken by someone else on another device, under their name (check 12)', async () => {
    await start(100);
    await as(ravi, () => sell('kebab'));
    await sell('naan');
    await as(ravi, () => sell('idli', 'card'));
    await worked(count(100));
    const { shiftId, result } = await counted();
    expect(result).toMatchObject({ takenPaise: PRICES.kebab + PRICES.naan, expectedPaise: 10_000 + PRICES.kebab + PRICES.naan });
    const record = (await loadShift(await access(), shiftId))?.record;
    expect(record?.cashBy).toMatchObject([{ by: { kind: 'person', name: 'Ravi' }, takenPaise: PRICES.kebab, givenBackPaise: 0 }, { by: { kind: 'person' }, takenPaise: PRICES.naan }]);
    expect(record).toMatchObject({ cardPaise: PRICES.idli, upiPaise: 0 });
  });

  /** A dosa for cash without internet: the order, and its payment. */
  const dosaInCut = (ref: number): readonly [OfflineSale, OfflineSale] => {
    const secret = generateToken();
    const common = { at: now().toISOString(), told: true };
    const line = { itemId: 'dosa', categoryId: 'mains', name: 'Masala dosa', nameHi: '', diet: 'veg', size: '', paise: PRICES.dosa, quantity: 1, note: '' };
    return [
      offlineSaleSchema.parse({ ...common, kind: 'order', secret, ref: `KTP-${ref}`, service: 'takeaway', table: null, pickupName: '', lines: [line], totalPaise: PRICES.dosa }),
      offlineSaleSchema.parse({ ...common, kind: 'payment', key: randomUUID(), ref: `KTP-${ref + 1}`, orders: [{ secret }], seenTotalPaise: PRICES.dosa, discount: null, payments: [{ method: 'cash', paise: PRICES.dosa }] }),
    ];
  };
  /** Each name with what our record says against it, and the cash. */
  const hands = (record: ShiftRecord | undefined) =>
    record?.cashBy.map(({ by, takenPaise }) => (by?.kind === 'person' ? [by.name, by.sentBy?.id, by.noted?.id, by.isPicked, takenPaise] : [by?.kind]));

  it('keep cash in someone’s name that isn’t confirmed apart from what is theirs, with who sent it', async () => {
    await start(0);
    await as(ravi, () => sell('kebab'));
    const [raviId, { user }] = [(await as(ravi, access)).user.id, await access()];
    for (const sale of dosaInCut(1)) await recordSale(cafe.restaurant, { sale, sentAt: now().toISOString(), madeById: raviId }, true, now(), { sentById: user.id });
    pass(1);
    await worked(count(0));
    const record = (await loadShift(await access(), (await counted()).shiftId))?.record;
    expect(hands(record)).toEqual([['Ravi', undefined, undefined, undefined, PRICES.kebab], ['Ravi', user.id, undefined, undefined, PRICES.dosa]]);
  });

  describe('on an evening with one cut and two cashiers at one counter', () => {
    /** Asha is in with her PIN when the internet drops. */
    const atCounter = async () => {
      const idOf = async (token: string): Promise<string> => (await as(token, access)).user.id;
      const ids = { asha: await idOf(await join('Asha')), ravi: await idOf(ravi) };
      await setOwnPin(cafe.id, ids.asha, '4826');
      await setOwnPin(cafe.id, ids.ravi, '9072');
      const at = await getOrderingRepository().findCounter(await getOrderingRepository().addCounter(cafe.id, now()));
      if (!at) throw new Error('expected a counter');
      const comeIn = async (who: keyof typeof ids) => expect(await enter(at, ids[who], who === 'asha' ? '4826' : '9072', now())).toEqual({ status: 'in' });
      await start(0);
      await comeIn('asha');
      return {
        ids,
        comeIn,
        report: (...sales: readonly OfflineSale[]) => comeBack(at, sales.flatMap((sale) => (sale.kind === 'payment' ? [{ key: sale.key, offPaise: 0 }] : sale.cancelled ? [{ key: hashSecret(sale.secret), offPaise: 0 }] : [])), now()),
        send: async (sales: readonly OfflineSale[], madeById: string, sentById: string, beside: object = {}) => {
          for (const sale of sales) await recordSale(cafe.restaurant, { sale, sentAt: now().toISOString(), madeById, cancelledById: madeById, counterId: at.counterId, ...beside }, false, now(), { sentById, counterId: at.counterId });
        },
      };
    };
    const shiftRecord = async () => {
      pass(1);
      await worked(count(0));
      return (await loadShift(await access(), (await counted()).shiftId))?.record;
    };

    // Closed before it could report: it does so once it is opened again, still before anyone comes in.
    it.each([['at once', 1], ['hours later, as the tablet was closed', 4 * 60]])('have every name confirmed when the counter reports %s and the next one sends it', async (_when, minutes) => {
      const { ids, comeIn, report, send } = await atCounter();
      const sales = [...dosaInCut(1), ...dosaInCut(3)];
      const [cancelled] = dosaInCut(5).map((sale) => ({ ...sale, cancelled: true }) as OfflineSale);
      pass(minutes);
      await report(...sales, cancelled);
      await comeIn('ravi');
      await send([...sales, cancelled], ids.asha, ids.ravi);
      const own = dosaInCut(7);
      await report(...own);
      await send(own, ids.ravi, ids.ravi);
      const record = await shiftRecord();
      expect(hands(record)).toEqual([['Asha', undefined, undefined, undefined, 2 * PRICES.dosa], ['Ravi', undefined, undefined, undefined, PRICES.dosa]]);
      expect(record?.cancellations).toMatchObject([{ by: { kind: 'person', id: ids.asha, name: 'Asha' } }]);
      expect(JSON.stringify(record)).not.toMatch(/sentBy|noted/);
    });

    it('keep apart what is Ravi’s, what was renamed to him and what he took after his name was tapped', async () => {
      const { ids, comeIn, report, send } = await atCounter();
      const [renamed, picked] = [dosaInCut(1), dosaInCut(3)];
      await report(...renamed, ...picked);
      await comeIn('ravi');
      await send(renamed, ids.ravi, ids.ravi);
      await send(picked, ids.ravi, ids.ravi, { pickedAfter: [ids.asha] });
      const own = dosaInCut(5);
      await report(...own);
      await send(own, ids.ravi, ids.ravi);
      expect(hands(await shiftRecord())).toEqual([['Ravi', ids.ravi, ids.asha, undefined, PRICES.dosa], ['Ravi', ids.ravi, ids.asha, true, PRICES.dosa], ['Ravi', undefined, undefined, undefined, PRICES.dosa]]);
    });
  });

  it('have cash that is given back days after the sale', async () => {
    const sold = await sell('kebab');
    await moveOrders(cafe.restaurant, { type: 'cancel', orderId: sold.id, reason: 'Ran out' }, true, now(), personOf(await access()));
    setClock(now().getTime() + 5 * 24 * 60 * MINUTE);
    await start(500);
    await moveOrders(cafe.restaurant, { type: 'refunded', orderId: sold.id, key: randomUUID(), method: 'cash', amountPaise: PRICES.kebab }, true, now(), personOf(await access()));
    pass(1);
    await worked(count(500));
    expect((await counted()).result).toMatchObject({ takenPaise: 0, givenBackPaise: PRICES.kebab, expectedPaise: 50_000 - PRICES.kebab, latePaise: 0 });
  });

  it('are never needed to take money, and the next start says cash came in (check 13)', async () => {
    expect(await none()).toMatchObject({ leftPaise: null, cashSince: false, last: null });
    await sell('kebab', 'upi');
    expect(await none()).toMatchObject({ cashSince: false });
    await sell('kebab');
    expect(await none()).toMatchObject({ cashSince: true });
    await start(220);
    await worked(count(220));
    // What was in the drawer at the start isn't counted twice.
    expect(await counted()).toMatchObject({ cashSince: false, result: { takenPaise: 0, expectedPaise: 22_000 } });
    await sell('idli');
    expect(await counted()).toMatchObject({ cashSince: true });
    await worked(end(220));
    await start(280);
    expect((await open()).startPaise).toBe(28_000);
  });

  it('can’t be counted with a sale waiting on the device, and list one that reaches us later (check 17)', async () => {
    await start(0);
    const taken = now().toISOString();
    pass(1);
    expect(await count(0, { onDevice: { ...NONE_WAITING, waiting: 1 } })).toEqual({ status: 'error', message: expect.stringMatching(/hasn’t reached us/) });
    await worked(count(0));
    const before = (await counted()).result;
    expect(before?.needsLook).toBeNull();

    pass(20);
    const secret = generateToken();
    const [, , , table] = cafe.tables;
    const line = { itemId: 'dosa', categoryId: 'mains', name: 'Masala dosa', nameHi: '', diet: 'veg', size: '', paise: PRICES.dosa, quantity: 1, note: '' };
    const sales = [
      { kind: 'order', secret, at: taken, ref: 'KTP-1', service: 'dine-in', table: { id: table.id, name: table.name }, pickupName: '', lines: [line], totalPaise: PRICES.dosa, told: true },
      { kind: 'payment', key: randomUUID(), at: taken, ref: 'KTP-2', orders: [{ secret }], seenTotalPaise: PRICES.dosa, discount: null, payments: [{ method: 'cash', paise: PRICES.dosa }], told: true },
    ];
    for (const sale of sales) await recordSale(cafe.restaurant, { sale: offlineSaleSchema.parse(sale), sentAt: now().toISOString() }, true, now());
    const after = await counted();
    expect(after.result).toEqual({ ...before, latePaise: PRICES.dosa });
    expect(after.cashSince).toBe(false);
    expect((await everyShift(null)).shifts).toMatchObject([{ counted: { expectedPaise: 0, countedPaise: 0, latePaise: PRICES.dosa } }]);
    // The next shift doesn't have it either.
    await worked(end(0));
    await start(120);
    await worked(count(120));
    expect((await counted()).result).toMatchObject({ takenPaise: 0, latePaise: 0 });
  });

  /** Cash taken without internet at that time, which reaches us now. */
  const sellCut = async (at: number): Promise<void> => {
    const secret = generateToken();
    const line = { itemId: 'dosa', categoryId: 'mains', name: 'Masala dosa', nameHi: '', diet: 'veg', size: '', paise: PRICES.dosa, quantity: 1, note: '' };
    const common = { at: new Date(at).toISOString(), told: true };
    const sales = [
      { ...common, kind: 'order', secret, ref: 'KTP-1', service: 'takeaway', table: null, pickupName: '', lines: [line], totalPaise: PRICES.dosa },
      { ...common, kind: 'payment', key: randomUUID(), ref: 'KTP-2', orders: [{ secret }], seenTotalPaise: PRICES.dosa, discount: null, payments: [{ method: 'cash', paise: PRICES.dosa }] },
    ];
    for (const sale of sales) await recordSale(cafe.restaurant, { sale: offlineSaleSchema.parse(sale), sentAt: now().toISOString() }, true, now());
  };

  it('list cash from between two shifts under the earlier one', async () => {
    await start(500);
    const first = (await open()).shiftId;
    await worked(count(500));
    await worked(end(500));
    pass(30);
    const between = now().getTime();
    pass(30);
    await start(500);
    const second = (await open()).shiftId;
    await sellCut(between);
    // At the very moment the second one started: cash after a start is that shift's.
    await sellCut(Date.parse((await open()).startedAt));
    pass(1);
    await worked(count(500));
    const late = async (shiftId: string) => (await loadShift(await access(), shiftId))?.result;
    expect(await late(first)).toMatchObject({ takenPaise: 0, expectedPaise: 50_000, countedPaise: 50_000, latePaise: 2 * PRICES.dosa });
    expect(await late(second)).toMatchObject({ takenPaise: 0, latePaise: 0 });
    expect((await everyShift(null)).shifts.map(({ counted: row }) => row?.latePaise)).toEqual([0, 2 * PRICES.dosa]);
  });

  it('have no cash from before a restaurant’s first shift, whenever it reaches us', async () => {
    const before = now().getTime();
    pass(30);
    await start(500);
    await sellCut(before);
    pass(1);
    await worked(count(500));
    expect((await counted()).result).toMatchObject({ takenPaise: 0, expectedPaise: 50_000, latePaise: 0 });
  });

  it('take a sale dated in the future as sold now, and say at the next start that there was one after the last count', async () => {
    await start(0);
    await sellCut(now().getTime() + 90 * MINUTE);
    pass(1);
    await worked(count(120));
    expect((await counted()).result).toMatchObject({ takenPaise: PRICES.dosa, latePaise: 0 });
    pass(1);
    await sellCut(now().getTime() + 90 * MINUTE);
    // Nobody started the next one yet, so it is nobody's so far.
    expect(await counted()).toMatchObject({ cashSince: true, result: { latePaise: 0 } });
    await worked(end(120));
    pass(1);
    await start(240);
    expect((await everyShift(null)).shifts[1].counted).toMatchObject({ latePaise: PRICES.dosa });
  });

  it('are counted with a sale that needs a look, which is told beside the result and changes nothing', async () => {
    await start(500);
    const { shiftId } = await open();
    const needsLook = { sales: 1, cashPaise: 28_000 };
    await worked(count(780, { onDevice: { waiting: 0, needsLook } }));
    expect((await counted()).result).toMatchObject({ takenPaise: 0, expectedPaise: 50_000, countedPaise: 78_000, latePaise: 0, needsLook });
    expect((await loadShift(await access(), shiftId))?.result.needsLook).toEqual(needsLook);
    // Somebody sorted it out before the second count.
    await worked(count(780, { shiftId, again: { why: '' } }));
    expect((await counted()).result?.needsLook).toBeNull();
    for (const wrong of [{ sales: -1, cashPaise: 0 }, { sales: 1, cashPaise: 0.5 }]) expect(await count(780, { shiftId, onDevice: { waiting: 0, needsLook: wrong } })).toMatchObject({ status: 'error' });
  });

  it('keep one count when two people end the shift at once, and tell the other (check 18)', async () => {
    await start(500);
    const { shiftId } = await open();
    const both = await Promise.all([count(500, { shiftId }), count(480, { shiftId })]);
    expect(both.filter(({ status }) => status === 'ok')).toHaveLength(1);
    expect(both.find(({ status }) => status === 'error')).toEqual({ status: 'error', message: expect.stringMatching(/just counted/), isStale: true });
    expect((await loadShift(await access(), shiftId))?.record?.counts).toHaveLength(1);
    const starts = await Promise.all([startShiftAction({ key: randomUUID(), cashPaise: 1 }), startShiftAction({ key: randomUUID(), cashPaise: 2 })]);
    expect(starts.map(({ status }) => status).sort()).toEqual(['error', 'ok']);
  });

  it('record a save that is sent twice once, and say so when the second says something else', async () => {
    const begin = { key: randomUUID(), cashPaise: 50_000 };
    await worked(startShiftAction(begin));
    await worked(startShiftAction(begin));
    const { shiftId } = await open();
    const milk = { key: randomUUID(), shiftId, kind: 'out', paise: 1_000, reason: 'Milk' } as const;
    await worked(moveCashAction(milk));
    await worked(moveCashAction(milk));
    for (const change of [{ paise: 9_000 }, { kind: 'in' } as const]) expect(await moveCashAction({ ...milk, ...change })).toMatchObject({ status: 'error', isStale: true });
    expect((await open()).moves).toHaveLength(1);
    const first = { key: randomUUID(), shiftId, countedPaise: 49_000, onDevice: NONE_WAITING };
    await worked(countShiftAction(first));
    await worked(countShiftAction(first));
    expect((await counted()).count).toBe(1);
    const last = { key: randomUUID(), shiftId, count: 1, staysPaise: 0, why: '' } as const;
    await worked(endShiftAction(last));
    await worked(endShiftAction(last));
    expect((await everyShift(null)).shifts).toHaveLength(1);
  });

  it('can be counted again once, keep both counts and what was said about each', async () => {
    await start(500);
    const { shiftId } = await open();
    await worked(count(50));
    await sell('idli');
    expect(await count(560, { shiftId })).toMatchObject({ status: 'error', isStale: true });
    await worked(count(550, { shiftId, again: { why: 'I missed a zero' } }));
    expect(await counted()).toMatchObject({ count: 2, canCountAgain: false, result: { expectedPaise: 50_000 + PRICES.idli, countedPaise: 55_000 } });
    expect(await count(560, { shiftId, again: { why: '' } })).toMatchObject({ status: 'error', isStale: true });
    expect(await endShiftAction({ key: randomUUID(), shiftId, count: 1, staysPaise: 0, why: '' })).toMatchObject({ status: 'error', isStale: true });
    expect(await end(551)).toMatchObject({ status: 'error', message: expect.stringMatching(/more than you counted/) });
    await worked(end(500, 'A guest got too much back'));
    expect((await loadShift(await access(), shiftId))?.record?.counts).toMatchObject([
      { countedPaise: 5_000, expectedPaise: 50_000, why: 'I missed a zero' },
      { countedPaise: 55_000, expectedPaise: 50_000 + PRICES.idli, why: 'A guest got too much back' },
    ]);
    // Nothing goes on it any more, and a count that matched keeps no reason.
    expect(await moveCashAction({ key: randomUUID(), shiftId, kind: 'in', paise: 100, reason: 'Late' })).toMatchObject({ status: 'error', isStale: true });
    await start(500);
    await worked(count(500));
    await worked(end(0, 'Not needed'));
    const [newest] = (await everyShift(null)).shifts;
    expect((await loadShift(await access(), newest.shiftId))?.record?.counts).toMatchObject([{ why: null }]);
  });

  it('show an owner each discount, refund and cancellation with a name, and no test order', async () => {
    await start(0);
    const { shiftId } = await open();
    await as(ravi, () => sell('kebab', 'cash', { discount: { kind: 'amount', value: 2_000, reason: 'Regular' }, payments: [{ method: 'cash', paise: PRICES.kebab - 2_000 }] }));
    await giveBack(await sell('naan', 'upi'), 'cash');
    const waiting = await order('idli');
    await as(ravi, async () => moveOrders(cafe.restaurant, { type: 'cancel', orderId: waiting.id, reason: 'Changed their mind' }, false, now(), personOf(await access())));
    pass(1);
    await sendTestOrder(cafe.restaurant, now());
    pass(1);
    await worked(count(0));
    const record = (await loadShift(await access(), shiftId))?.record;
    expect(record).toMatchObject({
      upiPaise: PRICES.naan,
      discounts: [{ paise: 2_000, reason: 'Regular', billNumber: 1, by: { name: 'Ravi' } }],
      refunds: [{ paise: PRICES.naan, method: 'cash', billNumber: 2, by: { kind: 'person' } }],
      cancellations: [{ paise: PRICES.naan }, { paise: PRICES.idli, orderNumber: waiting.number, by: { name: 'Ravi' } }],
    });
    expect((await counted()).result).toMatchObject({ takenPaise: PRICES.kebab - 2_000, givenBackPaise: PRICES.naan });
  });

  it('show staff only their own, without names, and nobody another restaurant’s', async () => {
    await start(500);
    await moveCash('out', 20, 'Lemons');
    const { shiftId } = await open();
    await worked(count(470));
    await as(ravi, async () => {
      const theirs = await counted();
      expect(theirs).toMatchObject({ result: null, startedAt: expect.any(String), countedPaise: 47_000 });
      expect(JSON.stringify(theirs)).not.toMatch(/expected|48000/i);
      expect(await loadShift(await access(), shiftId)).toBeNull();
      expect(await loadShifts(await access(), null)).toBeNull();
      await worked(end(400));
      expect((await none()).last).toBeNull();
      await start(400);
      expect(await loadDrawer(await access(), now())).toMatchObject({ seesAll: false });
      const own = await open();
      expect(own).not.toHaveProperty('startedBy');
      await worked(count(400));
      const page = await loadShift(await access(), own.shiftId);
      expect(page?.result).toMatchObject({ expectedPaise: 40_000 });
      expect(page).not.toHaveProperty('record');
      expect(JSON.stringify([page, await loadDrawer(await access(), now())])).not.toContain('"by"');
    });
    const other = await openCafe();
    await as(other.token, async () => {
      expect(await none()).toMatchObject({ last: null, leftPaise: null });
      expect(await loadShift(await access(), shiftId)).toBeNull();
      expect(await count(0, { shiftId })).toMatchObject({ status: 'error', isStale: true });
    });
    await as(null, async () => expect(await startShiftAction({ key: randomUUID(), cashPaise: 0 })).toMatchObject({ status: 'error', message: expect.stringMatching(/signed out/) }));
  });

  it('refuse what isn’t an amount or a reason', async () => {
    for (const cashPaise of [-1, 1.5, Number.NaN, 2 ** 40]) expect(await startShiftAction({ key: 'k', cashPaise })).toMatchObject({ status: 'error' });
    await start(500);
    const { shiftId } = await open();
    expect(await moveCashAction({ key: 'k', shiftId, kind: 'out', paise: 0, reason: 'Milk' })).toMatchObject({ status: 'error' });
    expect(await moveCashAction({ key: 'k', shiftId, kind: 'out', paise: 100, reason: '  ' })).toMatchObject({ status: 'error' });
    expect(await count(0, { again: { why: '' } })).toMatchObject({ status: 'error', isStale: true });
    expect((await open()).moves).toEqual([]);
  });

  it('run past 4 am, and are long after 16 hours', async () => {
    expect(await loadOpenShift(cafe.restaurant, now())).toBeNull();
    await start(0);
    const started = Date.parse((await open()).startedAt);
    setClock(started + 15 * 60 * MINUTE);
    await sell('kebab');
    expect(await loadOpenShift(cafe.restaurant, now())).toMatchObject({ isLong: false });
    setClock(started + 16 * 60 * MINUTE + MINUTE);
    expect(await loadOpenShift(cafe.restaurant, now())).toMatchObject({ isLong: true });
    await sell('kebab');
    await worked(count(0));
    expect((await counted()).result).toMatchObject({ expectedPaise: 2 * PRICES.kebab });
    expect(await loadOpenShift(cafe.restaurant, now())).toBeNull();
  });

  it('start a new day over a shift nobody counted, and never over one that is running', async () => {
    const over = async (shiftId: string) => startShiftAction({ key: randomUUID(), cashPaise: 20_000, over: shiftId });
    setClock('2026-12-29T18:30:00.000Z'); // Midnight in India: the same ordering day until 4.
    session.token = ravi;
    await start(500);
    const lastNight = await open();
    expect(lastNight.isFromBefore).toBe(false);
    setClock('2026-12-29T22:29:00.000Z');
    expect(await over(lastNight.shiftId)).toMatchObject({ status: 'error', isStale: true });
    setClock('2026-12-30T01:30:00.000Z');
    expect(await open()).toMatchObject({ shiftId: lastNight.shiftId, isFromBefore: true, isLong: false });
    expect(await startShiftAction({ key: randomUUID(), cashPaise: 0 })).toMatchObject({ status: 'error', isStale: true });
    expect(await over('another')).toMatchObject({ status: 'error', isStale: true });
    const request = { key: randomUUID(), cashPaise: 20_000, over: lastNight.shiftId };
    await worked(startShiftAction(request));
    await worked(startShiftAction(request));
    expect(await over(lastNight.shiftId)).toMatchObject({ status: 'error', isStale: true });
    const today = await open();
    expect(today).toMatchObject({ startPaise: 20_000, isFromBefore: false });
    // Last night's is over for good: a page left open can't add to it or count it.
    expect(await count(500, { shiftId: lastNight.shiftId })).toMatchObject({ status: 'error', isStale: true });
    await sell('kebab');
    await worked(count(0));
    expect((await counted()).result).toMatchObject({ expectedPaise: 20_000 + PRICES.kebab });
    // Once it is counted, the next one starts as always, and a page that still names last night's starts nothing.
    expect(await over(lastNight.shiftId)).toMatchObject({ status: 'error', isStale: true });
    await start(0);
    session.token = cafe.token;
    expect((await everyShift(null)).shifts.map(({ shiftId, counted: sum, isOver }) => [shiftId === lastNight.shiftId, sum !== null, isOver])).toEqual([
      [false, false, false],
      [false, true, true],
      [true, false, true],
    ]);
    expect(await loadShift(await access(), lastNight.shiftId)).toBeNull();
  });

  it('keep what a drawer nobody counted should have held, only for who sees every shift', async () => {
    session.token = ravi;
    await start(500);
    await sell('kebab');
    await moveCash('out', 100, 'Paid for milk');
    const lastNight = await open();
    setClock('2026-12-30T01:30:00.000Z');
    const answer = await startShiftAction({ key: randomUUID(), cashPaise: 10_000, over: lastNight.shiftId });
    pass(1);
    expect(answer).toEqual({ status: 'ok' });
    const should = 50_000 + PRICES.kebab - 10_000;
    // No hint of it for them: not in the answer, not on the page, and a late count only hears who started.
    expect(await loadShifts(await access(), null)).toBeNull();
    expect(await loadPassedOver(await access(), lastNight.shiftId)).toBeNull();
    const late = await count(500, { shiftId: lastNight.shiftId });
    expect(late).toEqual({ status: 'error', isStale: true, message: 'Ravi started the next shift at 7:00 am, before this one was counted. This page shows it now.' });
    expect(await moveCashAction({ key: randomUUID(), shiftId: lastNight.shiftId, kind: 'in', paise: 100, reason: 'Change' })).toMatchObject({ isStale: true, message: late.message });
    expect(JSON.stringify([answer, late, await loadDrawer(await access(), now())])).not.toContain(String(should));
    // Sold last night on another device, and it reaches us now.
    const sale = offlineSaleSchema.parse({ kind: 'order', secret: generateToken(), ref: 'KTP-1', at: '2026-12-29T15:00:00.000Z', service: 'takeaway', table: null, pickupName: '', told: true, totalPaise: PRICES.naan, lines: [{ itemId: 'naan', categoryId: 'breads', name: 'Naan', nameHi: '', diet: 'veg', size: '', quantity: 1, note: '', paise: PRICES.naan }] });
    const payment = offlineSaleSchema.parse({ kind: 'payment', key: 'late', ref: 'KTP-1', at: '2026-12-29T15:00:00.000Z', orders: [{ secret: sale.kind === 'order' ? sale.secret : '' }], seenTotalPaise: PRICES.naan, discount: null, payments: [{ method: 'cash', paise: PRICES.naan }], told: true });
    for (const one of [sale, payment]) await recordSale(cafe.restaurant, { sale: one, sentAt: now().toISOString() }, true, now());
    await as(cafe.token, async () => {
      const [today, passed] = (await everyShift(null)).shifts;
      expect(today).toMatchObject({ counted: null, isOver: false, passedOver: null });
      expect(passed).toMatchObject({ counted: null, isOver: true, passedOver: { at: today.startedAt, by: { name: 'Ravi' }, expectedPaise: should, nextStartPaise: 10_000, latePaise: PRICES.naan } });
      // Its page says how that is made up, without the cash that came later.
      expect(await loadPassedOver(await access(), lastNight.shiftId)).toMatchObject({
        startedBy: { name: 'Ravi' },
        startPaise: 50_000,
        putIn: [],
        takenOut: [{ paise: 10_000, reason: 'Paid for milk', by: { name: 'Ravi' } }],
        passedOver: passed.passedOver,
        record: { takenPaise: PRICES.kebab, givenBackPaise: 0, cashBy: [{ by: { name: 'Ravi' }, takenPaise: PRICES.kebab, givenBackPaise: 0 }] },
      });
      expect(await loadPassedOver(await access(), today.shiftId)).toBeNull();
    });
    // A counted one has its result instead, and what a passed-over one should have held never changes again.
    await worked(count(0));
    await start(0);
    await as(cafe.token, async () => expect((await everyShift(null)).shifts.map(({ passedOver, counted: sum }) => [passedOver?.expectedPaise, sum !== null])).toEqual([[undefined, false], [undefined, true], [should, false]]));
  });

  it('start the new day also when what the last one should have held can’t be worked out', async () => {
    await start(500);
    const { shiftId } = await open();
    setClock('2026-12-30T01:30:00.000Z');
    const during = vi.spyOn(Object.getPrototypeOf(getOrdersRepository()) as OrdersRepository, 'during').mockRejectedValue(new Error('No answer.'));
    await worked(startShiftAction({ key: randomUUID(), cashPaise: 0, over: shiftId }));
    during.mockRestore();
    expect((await open()).shiftId).not.toBe(shiftId);
    expect((await everyShift(null)).shifts[1]).toMatchObject({ shiftId, counted: null, passedOver: { expectedPaise: null, latePaise: 0 } });
    expect(await loadPassedOver(await access(), shiftId)).toMatchObject({ startPaise: 50_000, passedOver: { expectedPaise: null }, record: null });
  });

  it('list every shift, newest first, a page at a time', async () => {
    for (let index = 0; index < 32; index += 1) {
      await start(index);
      await worked(count(index));
    }
    const page = await everyShift(null);
    expect(page.shifts).toHaveLength(30);
    expect(page.shifts[0].counted?.countedPaise).toBe(3_100);
    const rest = await everyShift(page.before);
    expect(rest.shifts.map((shift) => shift.counted?.countedPaise)).toEqual([100, 0]);
    expect(rest.before).toBeNull();
  });

  it('never put a reason, a note or a name in a log', async () => {
    await start(500);
    await moveCash('out', 10, 'Paid Suresh for milk');
    const { shiftId } = await open();
    await worked(count(480));
    await worked(count(470, { shiftId, again: { why: 'Suresh took it' } }));
    await worked(end(0, 'Ask Suresh'));
    expect(logs.join('\n')).not.toMatch(/Suresh|Ravi/);
  });

  it.runIf(store === 'the JSON file')('keep fields a newer version saved, and give none of them out', async () => {
    await start(500);
    const file = process.env.SHIFTS_DATA_FILE ?? '';
    const saved = JSON.parse(await readFile(file, 'utf8'));
    Object.assign(saved, { later: 'x@file' });
    Object.assign(saved.restaurants[cafe.id][0], { counter: 'x@shift' });
    await writeFile(file, JSON.stringify(saved));
    await worked(count(500));
    await worked(end(0));
    expect(JSON.parse(await readFile(file, 'utf8'))).toMatchObject({ later: 'x@file', restaurants: { [cafe.id]: [{ counter: 'x@shift', entries: [{}, {}] }] } });
    const page = [await loadDrawer(await access(), now()), await everyShift(null)];
    expect(JSON.stringify(page)).not.toContain('x@');
  });

  it.runIf(store === 'Postgres')('are only ever added to, and money is taken while their tables are gone', async () => {
    await start(500);
    await worked(count(500));
    for (const table of ['shifts', 'shift_entries']) {
      await expect(query(`UPDATE ${table} SET key = 'x'`)).rejects.toThrow(/never changed/);
      await expect(query(`DELETE FROM ${table}`)).rejects.toThrow(/never changed/);
    }
    for (const table of ['shifts', 'shift_entries']) await query(`ALTER TABLE ${table} RENAME TO ${table}_away`);
    try {
      await giveBack(await sell('kebab'));
      expect(await loadOpenShift(cafe.restaurant, now())).toBeNull();
    } finally {
      for (const table of ['shifts', 'shift_entries']) await query(`ALTER TABLE ${table}_away RENAME TO ${table}`);
    }
  });
});
