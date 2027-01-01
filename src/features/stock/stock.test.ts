import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { NextRequest } from 'next/server';
import { getAccountsRepository } from '@/features/accounts/repository';
import type { Role } from '@/features/accounts/roles';
import { currentAccess, hasRestaurant, type RestaurantAccess } from '@/features/accounts/session';
import { findItem, isSoldOut } from '@/features/menu/edit';
import { getMenusRepository } from '@/features/menu/repository';
import type { OrderChange } from '@/features/orders/counter-contract';
import { takePayment } from '@/features/orders/billing';
import { changeCounterOrder, placeCounterOrder } from '@/features/orders/counter';
import { cancelWaiting } from '@/features/orders/kitchen';
import { offlineSaleSchema } from '@/features/orders/offline-contract';
import { recordSale } from '@/features/orders/offline-sales';
import { getOrdersRepository } from '@/features/orders/orders-store';
import type { KitchenMove } from '@/features/orders/schema';
import { sendTestOrder } from '@/features/orders/studio';
import { boardOf, cancelOf, cart, dishes, editMenu, linesOf, openCafe, pass, placed, setClock, START, tap, ticketOf, type Cafe } from '@/features/orders/verify-harness';
import sweepOrders from '../../../netlify/functions/sweep-orders';
import { closeStorage, openStorage, query, startPostgres, stopPostgres, STORES } from '@/features/orders/verify-storage';
import { generateToken } from '@/features/screens/tokens';
import type { OwnerIngredientPage, OwnerStock, RecordKind, StockActionState, StockUnit } from './contract';
import { catchUp } from './follow';
import { getStockLedger } from './store';

/** Stock through the real routes and actions, on both kinds of storage (MT-116). */

vi.mock('server-only', () => ({}));
vi.mock('next/cache', () => ({ refresh: vi.fn() }));
const later = vi.hoisted(() => ({ tasks: [] as (() => Promise<void>)[] }));
vi.mock('next/server', async (original) => ({ ...(await original<{ NextRequest: typeof NextRequest }>()), connection: async () => undefined, after: (task: () => Promise<void>) => void later.tasks.push(task) }));
vi.mock('@/lib/document-store', async (original) => (await import('@/features/orders/verify-storage')).switchable(await original<typeof import('@/lib/document-store')>()));
const session = vi.hoisted(() => ({ token: null as string | null }));
vi.mock('next/headers', () => ({
  headers: async () => new Headers({ host: 'localhost:3000' }),
  cookies: async () => ({ get: (name: string) => (session.token && name === 'mt_session' ? { name, value: session.token } : undefined) }),
}));
const actions = await import('@/app/studio/stock/actions');
const { loadIngredient, loadLowStock, loadStock } = await import('./studio');

beforeAll(startPostgres, 60_000);
afterAll(stopPostgres);

describe.each(STORES)('stock, on %s', (store) => {
  let cafe: Cafe;
  const now = (): Date => new Date();
  /** What Next.js runs once the reply is sent. */
  const replied = async (): Promise<void> => {
    for (const task of later.tasks.splice(0)) await task();
  };
  const access = async (): Promise<RestaurantAccess> => {
    const found = await currentAccess();
    if (!hasRestaurant(found)) throw new Error('Nobody is signed in.');
    return found;
  };
  const worked = async (action: Promise<StockActionState>): Promise<StockActionState> => {
    const state = await action;
    expect(state).toMatchObject({ status: 'ok' });
    return state;
  };
  const track = async (name: string, unit: StockUnit = 'kg'): Promise<string> => (await worked(actions.addIngredientAction({ name, unit }))).ingredientId ?? '';
  const teach = (itemId: string, ingredientId: string, amount: string | null, size = '') => worked(actions.saveUsesAction([{ itemId, size, ingredientId, amount }]));
  const record = (kind: RecordKind, ingredientId: string, amount: string, change: { readonly key?: string; readonly seenCountAt?: string | null } = {}) =>
    actions.recordStockAction({ kind, key: change.key ?? generateToken(), entries: [{ ingredientId, amount, seenCountAt: change.seenCountAt ?? null }] });
  /** What is left now, without looking for missed orders. */
  const left = async (id: string): Promise<number | null | undefined> => {
    await replied();
    return (await getStockLedger().levels(cafe.id)).get(id)?.level;
  };
  const owner = async (): Promise<OwnerStock> => (await loadStock(await access(), now())) as OwnerStock;
  const page = async (id: string) => (await loadIngredient(await access(), id, now())) as OwnerIngredientPage;
  const order = async (lines: string, change: object = { service: 'takeaway' }) => placeCounterOrder(cafe.restaurant, cart(dishes(...lines.split(', ')), change), now());
  const pay = (id: string, totalPaise: number, key = generateToken()) => takePayment(cafe.restaurant, { key, orderIds: [id], leftOutIds: [], seenTotalPaise: totalPaise, discount: null, payments: [{ method: 'cash', paise: totalPaise }] }, true, now());
  const lines = async (number: number): Promise<string[]> => linesOf(ticketOf((await boardOf(cafe.kitchen)).data, number));
  const does = async (move: KitchenMove): Promise<void> => void expect((await tap(cafe.kitchen, move)).status).toBe(200);
  const amend = (orderId: string, change: Partial<OrderChange>) => changeCounterOrder(cafe.restaurant, { orderId, key: generateToken(), add: [], remove: [], seenTotalPaise: 0, ...change }, now());
  /** Someone else at the same restaurant, signed in from now on. */
  const asStaff = async (role: Role = 'staff'): Promise<void> => {
    const phone = `+9198${String(Math.floor(Math.random() * 1e8)).padStart(8, '0')}`;
    const accounts = getAccountsRepository();
    await accounts.addPerson(cafe.id, { channel: 'phone', value: phone }, role, now());
    const started = await accounts.startSignIn({ channel: 'phone', value: phone }, now());
    if (started.status !== 'sent') throw new Error('expected a code');
    const verified = await accounts.verifySignIn(started.challengeId, started.code, now());
    if (verified.status !== 'signed-in') throw new Error('expected to sign in');
    session.token = verified.token;
  };

  /** 1 kg counted, and 100 g in a dosa. */
  const paneer = async (): Promise<string> => {
    const id = await track('Paneer');
    await worked(record('counted', id, '1 kg'));
    await teach('dosa', id, '100 g');
    pass(1);
    return id;
  };

  beforeEach(async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    setClock(START);
    for (const level of ['info', 'warn', 'error'] as const) vi.spyOn(console, level).mockImplementation(() => undefined);
    later.tasks = [];
    await openStorage(store);
    cafe = await openCafe();
    session.token = cafe.token;
  });
  afterEach(async () => {
    session.token = null;
    vi.useRealTimers();
    vi.restoreAllMocks();
    await closeStorage();
  });

  describe('an order', () => {
    it('takes its dishes when they start, once, however often it is tapped, paid or completed', async () => {
      const id = await paneer();
      const { id: orderId, number } = await order('2 dosa');
      expect(await left(id)).toBe(1_000);
      const [lineId] = await lines(number);
      await does({ type: 'start', lineIds: [lineId] });
      expect(await left(id)).toBe(800);
      await tap(cafe.kitchen, { type: 'start', lineIds: [lineId] });
      await does({ type: 'done', lineIds: [lineId] });
      const key = generateToken();
      await pay(orderId, 24_000, key);
      await pay(orderId, 24_000, key);
      await does({ type: 'complete', orderId });
      expect(await left(id)).toBe(800);
      expect((await page(id)).movements[0]).toEqual({ kind: 'used', day: '2026-12-29', amount: 200 });
    });

    it('takes them at Done without Start, and gives them back with two Undos', async () => {
      const id = await paneer();
      const [lineId] = await lines((await order('dosa')).number);
      await does({ type: 'done', lineIds: [lineId] });
      expect(await left(id)).toBe(900);
      await does({ type: 'undo', lineIds: [lineId] });
      expect(await left(id)).toBe(900);
      await does({ type: 'undo', lineIds: [lineId] });
      expect(await left(id)).toBe(1_000);
      expect((await page(id)).movements.map(({ kind }) => kind)).toEqual(['counted']);
    });

    it('keeps what was started when it is cancelled, and nothing else', async () => {
      const id = await paneer();
      const both = await order('dosa: one, dosa: two');
      await does({ type: 'start', lineIds: [(await lines(both.number))[0]] });
      await does({ type: 'cancel', orderId: both.id, reason: 'They left' });
      expect(await left(id)).toBe(900);
      await does({ type: 'cancel', orderId: (await order('dosa')).id, reason: 'They left' });
      expect(await left(id)).toBe(900);
    });

    it('paid before it starts takes its stock, and gives it back when it is cancelled', async () => {
      const id = await paneer();
      const paid = await order('3 dosa');
      await pay(paid.id, 36_000);
      expect(await left(id)).toBe(700);
      await does({ type: 'cancel', orderId: paid.id, reason: 'They left' });
      expect(await left(id)).toBe(1_000);
    });

    it('paid at a counter where no display ever touched it stays taken after the 6 hours, and comes back if it is brought back and cancelled', async () => {
      const id = await paneer();
      const paid = await order('2 dosa');
      await pay(paid.id, 24_000);
      expect(await left(id)).toBe(800);
      pass(7 * 60);
      await getOrdersRepository().sweep(now());
      await catchUp(cafe.restaurant, now());
      expect(await left(id)).toBe(800);
      await does({ type: 'reopen', orderId: paid.id });
      await does({ type: 'cancel', orderId: paid.id, reason: 'Never made' });
      expect(await left(id)).toBe(1_000);
    });

    it('gives back what ran out or was taken off, and takes a dish that is added later', async () => {
      const id = await paneer();
      const { id: orderId, number } = await order('2 dosa, chai');
      const [dosa] = await lines(number);
      await does({ type: 'start', lineIds: [dosa] });
      expect(await left(id)).toBe(800);
      // One more dosa for the same table, which the kitchen starts after the first.
      await amend(orderId, { add: dishes('dosa'), seenTotalPaise: 39_000 });
      const added = (await lines(number)).filter((lineId) => lineId !== dosa);
      await does({ type: 'start', lineIds: added });
      expect(await left(id)).toBe(700);
      await does({ type: 'undo', lineIds: added });
      const extra = (await getOrdersRepository().byIds(cafe.id, [orderId], now()))[0].lines.at(-1);
      await amend(orderId, { remove: [extra?.id ?? ''], seenTotalPaise: 27_000 });
      expect(await left(id)).toBe(800);
      await does({ type: 'unavailable', lineId: dosa });
      expect(await left(id)).toBe(1_000);
    });

    it('that a guest cancels, or staff clear with the rest of a flood, gives back nothing it didn’t take', async () => {
      const id = await paneer();
      const guest = await placed(cafe.tables[0].link, cart(dishes('dosa')));
      expect((await cancelOf(guest.secret)).data.state).toBe('cancelled');
      await placed(cafe.tables[0].link, cart(dishes('dosa')));
      expect(await cancelWaiting(cafe.restaurant, cafe.tables[0].id, now(), { kind: 'person', id: 'u1', name: null })).toBe(1);
      expect(await left(id)).toBe(1_000);
    });

    it('takes nothing when it is a test or has no recipe', async () => {
      const id = await paneer();
      await sendTestOrder(cafe.restaurant, now());
      const [test] = await getOrdersRepository().open(cafe.id, now());
      expect(test).toMatchObject({ test: true, lines: [{ itemId: 'dosa' }] });
      await does({ type: 'done', lineIds: await lines(test.number) });
      await does({ type: 'done', lineIds: await lines((await order('biryani')).number) });
      expect(await left(id)).toBe(1_000);
      expect((await page(id)).movements).toHaveLength(1);
    });

    it('is still taken, and can go below zero, when there is less than it needs', async () => {
      const id = await paneer();
      const big = await order('12 dosa');
      await pay(big.id, big.totalPaise);
      expect(await left(id)).toBe(-200);
    });
  });

  describe('an order sold without internet', () => {
    const line = { itemId: 'dosa', categoryId: 'mains', name: 'Masala dosa', nameHi: '', diet: 'veg', size: '', paise: 12_000, quantity: 1, note: '' };
    const sale = (at: string, secret = generateToken()) => ({ kind: 'order', secret, ref: 'KTP-1', at, service: 'takeaway', table: null, pickupName: '', lines: [line], totalPaise: 12_000, told: true });
    const send = async (body: object): Promise<void> => {
      await recordSale(cafe.restaurant, { sale: offlineSaleSchema.parse(body), sentAt: now().toISOString() }, true, now());
      await replied();
    };

    it('is taken once, however often it and its payment are sent', async () => {
      const id = await paneer();
      const at = now().toISOString();
      const sold = sale(at);
      const payment = { kind: 'payment', key: generateToken(), ref: 'KTP-2', at, orders: [{ secret: sold.secret }], seenTotalPaise: 12_000, discount: null, payments: [{ method: 'cash', paise: 12_000 }], told: true };
      pass(20);
      for (const body of [sold, sold, payment, payment, sold]) await send(body);
      expect(await left(id)).toBe(900);
    });

    it('changes nothing when the ingredient was counted after it was sold', async () => {
      const id = await paneer();
      const at = now().toISOString();
      pass(30);
      const seenCountAt = (await owner()).ingredients[0].lastCount?.at;
      await worked(record('counted', id, '3 kg', { seenCountAt }));
      pass(30);
      await send(sale(at));
      expect(await left(id)).toBe(3_000);
      expect((await page(id)).movements[0]).toEqual({ kind: 'used', day: '2026-12-29', amount: 100 });
      await send(sale(now().toISOString()));
      expect(await left(id)).toBe(2_900);
    });
  });

  describe('a recipe', () => {
    it('first saved after a dish was made takes nothing for it', async () => {
      const id = await track('Paneer');
      await worked(record('counted', id, '1 kg'));
      const made = await order('dosa');
      await does({ type: 'start', lineIds: await lines(made.number) });
      pass(5);
      await teach('dosa', id, '100 g');
      await pay(made.id, 12_000);
      expect(await left(id)).toBe(1_000);
    });

    it('changed after a dish was made gives back the old amount and takes the new one next', async () => {
      const id = await paneer();
      const [lineId] = await lines((await order('dosa')).number);
      await does({ type: 'start', lineIds: [lineId] });
      // Stock hasn’t heard of that one yet: it takes what the recipe said when it was made.
      later.tasks = [];
      pass(5);
      await teach('dosa', id, '150 g');
      expect(await left(id)).toBe(900);
      await does({ type: 'undo', lineIds: [lineId] });
      expect(await left(id)).toBe(1_000);
      pass(1);
      await does({ type: 'start', lineIds: [lineId] });
      expect(await left(id)).toBe(850);
    });

    it('of a size that was renamed is asked about, and one answer gives it to the new name', async () => {
      const id = await track('Paneer');
      await worked(record('counted', id, '1 kg'));
      await teach('thali', id, '50 g', 'Half');
      await editMenu(cafe, (menu) => ({ ...menu, categories: menu.categories.map((category) => ({ ...category, items: category.items.map((item) => (item.id === 'thali' ? { ...item, prices: item.prices.map((price) => (price.label === 'Half' ? { ...price, label: 'Small' } : price)) } : item)) })) }));
      const thali = async () => (await owner()).dishes.find(({ itemId }) => itemId === 'thali');
      expect((await thali())?.lost).toEqual([{ size: 'Half', uses: [{ ingredientId: id, amount: 50 }], couldBeFor: ['Small', 'Full'] }]);
      await worked(actions.copyRecipeAction({ itemId: 'thali', size: 'Half' }, { itemId: 'thali', size: 'Small' }));
      expect(await thali()).toMatchObject({ lost: [], sizes: [{ size: 'Small', uses: [{ amount: 50 }] }, { size: 'Full', uses: [] }] });
    });

    it('of a dish that left the menu is gone from the pages, and food already ordered still takes it', async () => {
      const id = await paneer();
      const made = await order('dosa');
      await editMenu(cafe, (menu) => ({ ...menu, categories: menu.categories.map((category) => ({ ...category, items: category.items.filter((item) => item.id !== 'dosa') })) }));
      await pay(made.id, 12_000);
      expect(await left(id)).toBe(900);
      const stock = await owner();
      expect(stock.dishes.some(({ itemId }) => itemId === 'dosa')).toBe(false);
      expect(stock.ingredients[0].dishes).toEqual([]);
    });
  });

  describe('what people enter', () => {
    it('adds, takes away and sets what is left, and says who and when', async () => {
      const id = await track('Milk', 'litre');
      await worked(record('bought', id, '5'));
      expect((await owner()).ingredients[0]).toMatchObject({ level: null, isLow: false, lastCount: null });
      await worked(record('counted', id, '2.5 litres'));
      pass(1);
      await asStaff();
      await worked(record('bought', id, '500 ml'));
      await worked(record('wasted', id, '200 ml'));
      const staff = await loadIngredient(await access(), id, now());
      expect(staff).toMatchObject({ role: 'staff', ingredient: { level: 2_800 }, movements: [{ kind: 'wasted', amount: 200, who: 'You' }, { kind: 'bought', amount: 500, who: 'You' }, { kind: 'counted', amount: 2_500, who: 'Owner' }, { kind: 'bought', amount: 5_000, who: 'Owner' }] });
      session.token = cafe.token;
      const seen = await page(id);
      expect(seen.movements[3]).toMatchObject({ kind: 'bought', day: '2026-12-29', at: new Date(START).toISOString(), who: `+91 ${cafe.phone.slice(3, 8)} ${cafe.phone.slice(8)}` });
      expect(seen.movements[0]).toMatchObject({ who: expect.stringMatching(/^\+91 98/) });
    });

    it('is recorded once when it is sent twice, also after a count, and not at all when it differs', async () => {
      const id = await paneer();
      const key = generateToken();
      const seenCountAt = (await owner()).ingredients[0].lastCount?.at;
      for (let again = 0; again < 3; again += 1) await worked(record('counted', id, '2 kg', { key, seenCountAt }));
      expect((await page(id)).movements.filter(({ kind }) => kind === 'counted')).toHaveLength(2);
      expect(await record('counted', id, '3 kg', { key, seenCountAt })).toMatchObject({ status: 'error', message: expect.stringContaining('first try was saved') });
      expect(await left(id)).toBe(2_000);
    });

    it('all counts when two people save at once, and one save sent twice at once counts once', async () => {
      const id = await paneer();
      const key = generateToken();
      await Promise.all([record('bought', id, '1 kg'), record('bought', id, '2 kg'), record('wasted', id, '100 g', { key }), record('wasted', id, '100 g', { key })].map(worked));
      expect(await left(id)).toBe(3_900);
    });

    it('asks before it replaces a count nobody here has seen, saving nothing, and keeps both', async () => {
      const id = await paneer();
      const milk = await track('Milk', 'litre');
      const seenCountAt = (await owner()).ingredients.find((entry) => entry.id === id)?.lastCount?.at;
      await worked(record('counted', id, '2 kg', { seenCountAt }));
      pass(2);
      const key = generateToken();
      const mine = (seen: string | null | undefined) => actions.recordStockAction({ kind: 'counted', key, entries: [{ ingredientId: id, amount: '2.5 kg', seenCountAt: seen }, { ingredientId: milk, amount: '4', seenCountAt: null }] });
      const told = await mine(seenCountAt);
      expect(told).toMatchObject({ status: 'error', newerCounts: [{ ingredientId: id, amount: 2_000 }] });
      expect([await left(id), await left(milk)]).toEqual([2_000, undefined]);
      await worked(mine(told.newerCounts?.[0].at));
      expect([await left(id), await left(milk)]).toEqual([2_500, 4_000]);
      expect((await page(id)).movements.map((entry) => entry.kind === 'counted' && entry.amount)).toEqual([2_500, 2_000, 1_000]);
    });

    it('is refused with what to type instead, for each box, and nothing is saved', async () => {
      const [id, buns] = [await paneer(), await track('Buns', 'piece')];
      const state = await actions.recordStockAction({ kind: 'bought', key: 'k', entries: [{ ingredientId: id, amount: '1 kg' }, { ingredientId: buns, amount: '0.5' }] });
      expect(state).toMatchObject({ status: 'error', problems: { [buns]: expect.stringContaining('whole pieces') } });
      expect(Object.keys(state.problems ?? {})).toEqual([buns]);
      expect(await left(id)).toBe(1_000);
      expect((await record('wasted', id, '0')).status).toBe('error');
      expect((await record('bought', 'someone-else’s', '1')).status).toBe('error');
    });
  });

  describe('low stock', () => {
    it('says so at the mark, and one tap sells its dishes out until Undo, but for those that were already', async () => {
      const id = await paneer();
      await teach('idli', id, '20 g');
      await worked(actions.changeIngredientAction({ ingredientId: id, warnAt: '900 g' }));
      expect(await loadLowStock(cafe.restaurant, now())).toEqual([]);
      await pay((await order('dosa')).id, 12_000);
      await replied();
      await asStaff();
      await worked(actions.sellOutDishesAction(['idli']));
      const [low] = await loadLowStock(cafe.restaurant, now());
      expect(low).toMatchObject({ name: 'Paneer', level: 900, dishes: [{ itemId: 'dosa', soldOut: false }, { itemId: 'idli', soldOut: true }] });
      const soldOut = async () => {
        const menu = await getMenusRepository().get(cafe.id, now());
        return ['dosa', 'idli'].filter((itemId) => isSoldOut(findItem(menu, itemId)?.item as Parameters<typeof isSoldOut>[0], '2026-12-29'));
      };
      const tapped = await worked(actions.sellOutDishesAction(['dosa', 'idli', 'gone']));
      expect(tapped.soldOut).toEqual(['dosa']);
      expect(await soldOut()).toEqual(['dosa', 'idli']);
      await worked(actions.undoSellOutAction(tapped.soldOut ?? []));
      expect(await soldOut()).toEqual(['idli']);
    });
  });

  describe('who may do what', () => {
    it.each(['manager', 'cashier', 'kitchen'] as const)('takes what a %s writes down, and keeps it in a way an older version reads (MT-118)', async (role) => {
      const id = await paneer();
      await asStaff(role);
      await worked(record('wasted', id, '100 g'));
      expect(await left(id)).toBe(900);
      // The table's own check, and an older version's, know an owner and staff. Someone who may not see names reads that.
      await asStaff();
      expect((await loadIngredient(await access(), id, now()))?.movements[0]).toMatchObject({ kind: 'wasted', amount: 100, who: 'Staff' });
    });

    it('gives staff no price, cost or recipe amount, and no owner’s action', async () => {
      const id = await paneer();
      await worked(actions.changeIngredientAction({ ingredientId: id, price: '437' }));
      expect((await owner()).dishes[0].sizes[0].cost).toEqual({ kind: 'cost', paise: 4_370 });
      await asStaff();
      const [list, one] = [await loadStock(await access(), now()), await loadIngredient(await access(), id, now())];
      expect(list).toMatchObject({ role: 'staff', ingredients: [{ level: 1_000, dishes: [{ name: 'Masala dosa' }] }] });
      for (const text of [JSON.stringify(list), JSON.stringify(one)]) {
        for (const hidden of ['43700', '4370', 'pricePaise', 'cost', 'uses', cafe.phone.slice(-5)]) expect(text).not.toContain(hidden);
      }
      const dosa = { itemId: 'dosa', size: '' };
      for (const refused of [actions.addIngredientAction({ name: 'Milk', unit: 'litre' }), actions.changeIngredientAction({ ingredientId: id, price: '1' }), actions.stopTrackingAction(id), actions.saveUsesAction([{ ...dosa, ingredientId: id, amount: '1 g' }]), actions.copyRecipeAction(dosa, { itemId: 'idli', size: '' })]) {
        expect(await refused).toMatchObject({ status: 'error', message: expect.stringContaining('owner') });
      }
      session.token = null;
      expect((await record('bought', id, '1')).status).toBe('error');
      session.token = cafe.token;
      expect(await owner()).toMatchObject({ ingredients: [{ name: 'Paneer', pricePaise: 43_700, level: 1_000 }] });
    });

    it('keeps restaurants apart', async () => {
      const id = await paneer();
      const other = await openCafe();
      session.token = other.token;
      expect(await owner()).toMatchObject({ ingredients: [] });
      expect(await page(id)).toBeNull();
      for (const refused of [record('bought', id, '1'), actions.changeIngredientAction({ ingredientId: id, name: 'Mine' }), actions.stopTrackingAction(id)]) expect((await refused).status).toBe('error');
      expect(await left(id)).toBe(1_000);
    });
  });

  it('that stops being tracked leaves its recipes, and a new one can have its name', async () => {
    const id = await paneer();
    await worked(actions.stopTrackingAction(id));
    await pay((await order('dosa')).id, 12_000);
    await replied();
    const again = await track('Paneer');
    expect((await owner()).ingredients).toMatchObject([{ id: again, level: null, dishes: [] }]);
  });

  it('that can’t be saved stops no order, and is right once Stock opens again', async () => {
    const id = await paneer();
    const { id: orderId, number } = await order('2 dosa');
    const [lineId] = await lines(number);
    const failing = vi.spyOn(Object.getPrototypeOf(getStockLedger()), 'follow').mockRejectedValue(new Error('stock is down'));
    await does({ type: 'start', lineIds: [lineId] });
    await does({ type: 'done', lineIds: [lineId] });
    await pay(orderId, 24_000);
    // The replies are out, and nothing here has touched stock yet.
    expect(failing).not.toHaveBeenCalled();
    expect(await left(id)).toBe(1_000);
    expect(failing).toHaveBeenCalledTimes(3);
    expect(vi.mocked(console.error).mock.calls.join()).toContain('stock.follow_failed');
    expect((await owner()).ingredients[0].level).toBe(1_000);
    failing.mockRestore();
    expect((await owner()).ingredients[0].level).toBe(800);
  });

  it('catches up every hour with what was missed, even when the orders’ own clean-up fails', async () => {
    const id = await paneer();
    await pay((await order('dosa')).id, 12_000);
    later.tasks = [];
    await sweepOrders();
    expect(await left(id)).toBe(900);
    await pay((await order('dosa')).id, 12_000);
    later.tasks = [];
    vi.spyOn(Object.getPrototypeOf(getOrdersRepository()), 'sweep').mockRejectedValue(new Error('down'));
    await expect(sweepOrders()).rejects.toThrow();
    expect(await left(id)).toBe(800);
  });

  it('refuses a save it can’t keep, in words, when its storage is down', async () => {
    const id = await paneer();
    vi.spyOn(Object.getPrototypeOf(getStockLedger()), 'record').mockRejectedValue(new Error('down'));
    expect(await record('bought', id, '1')).toEqual({ status: 'error', message: 'Something went wrong. Try again.' });
  });

  if (store === 'Postgres')
    it('has levels that are always the sum of its movements, and movements that can’t be changed', async () => {
      const id = await paneer();
      await pay((await order('2 dosa')).id, 24_000);
      await replied();
      await worked(record('bought', id, '1 kg'));
      const [{ sum }] = await query(`SELECT SUM(amount) AS sum FROM stock_movements WHERE ingredient_id = '${id}' AND kind <> 'counted' AND NOT settled`);
      expect(Number(sum) + 1_000).toBe(await left(id));
      await expect(query(`UPDATE stock_movements SET amount = 1 WHERE ingredient_id = '${id}'`)).rejects.toThrow();
      await expect(query('TRUNCATE stock_movements')).rejects.toThrow();
    });
});

