import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { NextRequest } from 'next/server';
import { getAccountsRepository } from '@/features/accounts/repository';
import { currentAccess, hasRestaurant, type RestaurantAccess } from '@/features/accounts/session';
import { editMenu, kioskMenu, menuAt, pass, sellOut, setClock, START } from '@/features/orders/verify-harness';
import { closeStorage, openStorage, startPostgres, stopPostgres, storedStock, STORES } from '@/features/orders/verify-storage';
import { generateToken } from '@/features/screens/tokens';
import type { OwnerIngredientPage, OwnerStock, RecordKind, StaffIngredientPage, StaffStock, StockActionState } from './contract';
import { Shop, works, type AllActions, type AllStockActions } from './verify-shop';

/** QA's checks of what people keep in Stock (MT-116, checks 8 to 10, 13 to 15, 17, 18 and 20, and its rules): amounts, counts, prices, recipes and who may see or change them. On both kinds of storage. */

vi.mock('server-only', () => ({}));
vi.mock('next/cache', () => ({ refresh: vi.fn() }));
const later = vi.hoisted(() => ({ tasks: [] as (() => Promise<void>)[] }));
vi.mock('next/server', async (original) => ({ ...(await original<{ NextRequest: typeof NextRequest }>()), connection: async () => undefined, after: (task: () => Promise<void>) => void later.tasks.push(task) }));
vi.mock('@/lib/document-store', async (original) => (await import('@/features/orders/verify-storage')).switchable(await original<typeof import('@/lib/document-store')>()));
const session = vi.hoisted(() => ({ token: null as string | null }));
vi.mock('next/headers', () => ({
  headers: async () => new Headers({ host: 'localhost:3000' }),
  cookies: async () => ({ get: (name: string) => (session.token && name === 'mt_session' ? { name, value: session.token } : undefined), set: () => undefined, delete: () => undefined }),
}));
const orders: AllActions = await import('@/app/studio/orders/actions');
const stock: AllStockActions = await import('@/app/studio/stock/actions');
const { loadIngredient, loadLowStock, loadStock } = await import('./studio');

beforeAll(startPostgres, 60_000);
afterAll(stopPostgres);
let phones = 9_700_000_000;

describe.each(STORES)('what people keep in Stock, on %s', (store) => {
  let shop: Shop;
  beforeEach(async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    setClock(START);
    for (const level of ['info', 'warn', 'error'] as const) vi.spyOn(console, level).mockImplementation(() => undefined);
    later.tasks = [];
    await openStorage(store);
    shop = await newShop();
  });
  afterEach(async () => {
    session.token = null;
    vi.useRealTimers();
    vi.restoreAllMocks();
    await closeStorage();
  });

  const newShop = () => Shop.open(orders, stock, later.tasks, (cafe) => void (session.token = cafe.token));
  const access = async (): Promise<RestaurantAccess> => {
    const found = await currentAccess();
    if (!hasRestaurant(found)) throw new Error('Nobody is signed in.');
    return found;
  };
  const owner = async (): Promise<OwnerStock> => (await loadStock(await access(), new Date())) as OwnerStock;
  const page = async (id: string): Promise<OwnerIngredientPage> => (await loadIngredient(await access(), id, new Date())) as OwnerIngredientPage;
  const low = () => loadLowStock(shop.cafe.restaurant, new Date());
  const counted = async (id: string): Promise<string | null> => (await owner()).ingredients.find((one) => one.id === id)?.lastCount?.at ?? null;
  const asStaff = async (): Promise<void> => {
    const phone = `+91${(phones += 1)}`;
    const accounts = getAccountsRepository();
    await accounts.addPerson(shop.cafe.id, { channel: 'phone', value: phone }, 'staff', new Date());
    const started = await accounts.startSignIn({ channel: 'phone', value: phone }, new Date());
    if (started.status !== 'sent') throw new Error('expected a code');
    const verified = await accounts.verifySignIn(started.challengeId, started.code, new Date());
    if (verified.status !== 'signed-in') throw new Error('expected to sign in');
    session.token = verified.token;
  };
  const asOwner = (): void => void (session.token = shop.cafe.token);
  /** A shop's whole stock, to see that nothing at all changed. */
  const everything = async (): Promise<object> => ({ shown: await owner(), movements: (await storedStock(shop.cafe.id)).movements });

  describe('amounts as people type them (check 15)', () => {
    it.each([
      ['kg', '2.5 kg', 2_500],
      ['kg', '400 g', 400],
      ['kg', '2.5kg', 2_500],
      ['kg', '1,200 g', 1_200],
      ['kg', '0.001 kg', 1],
      ['litre', '1.5 litres', 1_500],
      ['litre', '250 ml', 250],
      ['piece', '12', 12],
      ['kg', '0', 0],
      ['kg', '2.3 kg', 2_300],
    ] as const)('of a %s: “%s” is %i', async (unit, typed, amount) => {
      const id = await shop.track('Something', { unit });
      await works(shop.record('counted', id, typed));
      expect(await shop.left(id)).toBe(amount);
    });

    it.each([
      ['piece', '0.5'],
      ['kg', '0.5 g'],
      ['kg', '0.0004 kg'],
      ['kg', '-2 kg'],
      ['kg', 'some'],
      ['kg', ''],
      ['kg', '2 litres'],
      ['piece', '2 kg'],
      ['kg', '1e3 g'],
      ['kg', '99999999999 kg'],
    ] as const)('of a %s: “%s” is refused, and it says why', async (unit, typed) => {
      const id = await shop.track('Something', { unit });
      const state = await shop.record('counted', id, typed);
      expect(state.status).toBe('error');
      expect(state.problems?.[id] ?? state.message).toMatch(/\w{3,}.*\.$/);
      expect((await storedStock(shop.cafe.id)).movements).toEqual([]);
    });

    it('bought and wasted must be more than zero', async () => {
      const id = await shop.track('Milk', { unit: 'litre', count: '1 litre' });
      for (const kind of ['bought', 'wasted'] as const) expect((await shop.record(kind, id, '0')).status).toBe('error');
      expect(await shop.left(id)).toBe(1_000);
    });
  });

  describe('bought, wasted and counted', () => {
    it('each change what is left, and say who and when (check 9)', async () => {
      const milk = await shop.track('Milk', { unit: 'litre', count: '10 litres' });
      const seen = await counted(milk);
      pass(10);
      await asStaff();
      await works(shop.record('bought', milk, '5 litres'));
      expect(await shop.left(milk)).toBe(15_000);
      pass(10);
      await works(shop.record('wasted', milk, '750 ml'));
      expect(await shop.left(milk)).toBe(14_250);
      const own = ((await loadIngredient(await access(), milk, new Date())) as StaffIngredientPage).movements;
      expect(own.map((moved) => (moved.kind === 'used' ? null : [moved.kind, moved.amount, moved.who, moved.at]))).toEqual([
        ['wasted', 750, 'You', '2026-12-29T07:51:00.000Z'],
        ['bought', 5_000, 'You', '2026-12-29T07:41:00.000Z'],
        ['counted', 10_000, 'Owner', '2026-12-29T07:30:00.000Z'],
      ]);
      await asStaff();
      expect((await loadIngredient(await access(), milk, new Date()))?.movements.map((moved) => (moved.kind === 'used' ? null : moved.who))).toEqual(['Staff', 'Staff', 'Owner']);
      asOwner();
      pass(10);
      await works(shop.record('counted', milk, '14 litres', { seenCountAt: seen }));
      expect(await shop.left(milk)).toBe(14_000);
      const whos = (await page(milk)).movements.map((moved) => (moved.kind === 'used' ? null : moved.who));
      // The owner reads the person as People shows them, which is their number here.
      expect(whos[1]).toMatch(/97000/);
      expect(whos[1]).toBe(whos[2]);
    });

    it('a count someone else made meanwhile is told before it is replaced, and both are kept (check 10)', async () => {
      const paneer = await shop.track('Paneer', { count: '3 kg' });
      const seen = await counted(paneer);
      pass(2);
      await works(shop.record('counted', paneer, '2 kg', { seenCountAt: seen }));
      pass(2);
      const key = generateToken();
      const asked = await shop.record('counted', paneer, '2.5 kg', { seenCountAt: seen, key });
      expect(asked).toMatchObject({ status: 'error', newerCounts: [{ ingredientId: paneer, amount: 2_000, at: '2026-12-29T07:33:00.000Z' }] });
      expect(await shop.left(paneer)).toBe(2_000);
      await works(shop.record('counted', paneer, '2.5 kg', { seenCountAt: asked.newerCounts?.[0].at, key }));
      expect(await shop.left(paneer)).toBe(2_500);
      expect((await page(paneer)).movements.map(({ kind, amount }) => [kind, amount])).toEqual([['counted', 2_500], ['counted', 2_000], ['counted', 3_000]]);
    });

    it('two first counts at the very same moment don’t both pass unasked', async () => {
      const paneer = await shop.track('Paneer');
      const states = await Promise.all([shop.record('counted', paneer, '2 kg'), shop.record('counted', paneer, '3 kg')]);
      expect(states.map(({ status }) => status).sort()).toEqual(['error', 'ok']);
      expect((await storedStock(shop.cafe.id)).movements).toHaveLength(1);
    });

    it('many in one save are all saved or none, and the same ingredient twice in it never counts twice', async () => {
      const eggs = await shop.track('Eggs', { unit: 'piece', count: '10' });
      const milk = await shop.track('Milk', { unit: 'litre', count: '1 litre' });
      const both = (kind: RecordKind, first: string, second: string): Promise<StockActionState> => stock.recordStockAction({ kind, key: generateToken(), entries: [{ ingredientId: eggs, amount: first }, { ingredientId: milk, amount: second }] });
      const refused = await both('bought', '12', 'lots');
      expect(refused.status).toBe('error');
      expect([await shop.left(eggs), await shop.left(milk)]).toEqual([10, 1_000]);
      await works(both('bought', '12', '2 litres'));
      expect([await shop.left(eggs), await shop.left(milk)]).toEqual([22, 3_000]);
      const twice = await stock.recordStockAction({ kind: 'bought', key: generateToken(), entries: [{ ingredientId: eggs, amount: '5' }, { ingredientId: eggs, amount: '5' }] });
      expect(twice.status).toBe('error');
      expect(await shop.left(eggs)).toBe(22);
    });

    it('nothing counted says so and never warns; what is bought is listed, and the first count starts the number (check 18)', async () => {
      const paneer = await shop.track('Paneer', { uses: { dosa: '100 g' } });
      await works(stock.changeIngredientAction({ ingredientId: paneer, warnAt: '5 kg' }));
      await works(shop.record('bought', paneer, '2 kg'));
      await shop.pay((await shop.sell('dosa')).id, 12_000);
      await shop.settle();
      expect((await owner()).ingredients[0]).toMatchObject({ level: null, isLow: false });
      expect(await low()).toEqual([]);
      expect((await page(paneer)).movements.map(({ kind, amount }) => [kind, amount])).toEqual([['used', 100], ['bought', 2_000]]);
      pass(1);
      await works(shop.record('counted', paneer, '1.8 kg'));
      expect(await shop.left(paneer)).toBe(1_800);
      expect((await low()).map(({ level }) => level)).toEqual([1_800]);
    });
  });

  describe('low stock (check 8)', () => {
    it('warns at the mark and not a gram above it; one tap sells its dishes out on phones, the kiosk and TVs; Undo brings back only those', async () => {
      const paneer = await shop.track('Paneer', { count: '601 g', uses: { dosa: '100 g', kebab: '50 g', 'thali Half': '20 g' } });
      await works(stock.changeIngredientAction({ ingredientId: paneer, warnAt: '600 g' }));
      expect(await low()).toEqual([]);
      await works(shop.record('wasted', paneer, '1 g'));
      await sellOut(shop.cafe, 'kebab');
      const [card, ...rest] = await low();
      expect(rest).toEqual([]);
      expect(card).toMatchObject({ name: 'Paneer', level: 600 });
      expect(card.dishes.map(({ itemId, soldOut }) => [itemId, soldOut])).toEqual([['dosa', false], ['thali', false], ['kebab', true]]);
      const marked = await works(stock.sellOutDishesAction(['dosa', 'thali', 'kebab']));
      expect([...(marked.soldOut ?? [])].sort()).toEqual(['dosa', 'thali']);
      const gone = async (): Promise<string[][]> => {
        const menus = [(await menuAt(shop.cafe.tables[0].link)).data, (await kioskMenu(shop.cafe.kiosk)).data];
        return menus.map(({ categories }) => categories.flatMap((category) => category.dishes.filter(({ soldOut }) => soldOut).map(({ id }) => id)).sort());
      };
      expect(await gone()).toEqual([['dosa', 'kebab', 'thali'], ['dosa', 'kebab', 'thali']]);
      await works(stock.undoSellOutAction(marked.soldOut ?? []));
      expect(await gone()).toEqual([['kebab'], ['kebab']]);
    });
  });

  describe('prices and recipes, for owners', () => {
    it('100 g at ₹400 a kg and 1 bun at ₹8.50 is ₹48.50; without the bun’s price there is no amount (check 13)', async () => {
      const paneer = await shop.track('Paneer', { uses: { dosa: '100 g' } });
      const bun = await shop.track('Bun', { unit: 'piece', uses: { dosa: '1' } });
      await works(stock.changeIngredientAction({ ingredientId: paneer, price: '400' }));
      await works(stock.changeIngredientAction({ ingredientId: bun, price: '8.50' }));
      const cost = async () => (await owner()).dishes.find(({ itemId }) => itemId === 'dosa')?.sizes[0].cost;
      expect(await cost()).toEqual({ kind: 'cost', paise: 4_850 });
      await works(stock.changeIngredientAction({ ingredientId: bun, price: null }));
      expect(await cost()).toEqual({ kind: 'needs-price', ingredients: ['Bun'] });
    });

    it('a renamed size is asked about, takes nothing until then, and after one tap takes what the old one did (check 17)', async () => {
      const paneer = await shop.track('Paneer', { count: '1 kg', uses: { 'thali Half': '50 g', 'thali Full': '90 g' } });
      const rename = (from: string, to: string) => editMenu(shop.cafe, (menu) => ({ ...menu, categories: menu.categories.map((category) => ({ ...category, items: category.items.map((item) => ({ ...item, prices: item.prices.map((price) => (price.label === from ? { ...price, label: to } : price)) })) })) }));
      await rename('Half', 'Small');
      const thali = async () => (await owner()).dishes.find(({ itemId }) => itemId === 'thali');
      expect((await thali())?.lost).toEqual([{ size: 'Half', uses: [{ ingredientId: paneer, amount: 50 }], couldBeFor: ['Small'] }]);
      const small = async () => orders.placeCounterOrderAction({ secret: generateToken(), service: 'takeaway', tableId: null, pickupName: '', lines: [{ itemId: 'thali', size: 'Small', quantity: 1, note: '' }], seenTotalPaise: 9_000 });
      await shop.pay((await small()).sent?.orderId ?? '', 9_000);
      expect(await shop.left(paneer)).toBe(1_000);
      pass(1);
      await works(stock.copyRecipeAction({ itemId: 'thali', size: 'Half' }, { itemId: 'thali', size: 'Small' }));
      expect((await thali())?.lost).toEqual([]);
      pass(1);
      await shop.pay((await small()).sent?.orderId ?? '', 9_000);
      expect(await shop.left(paneer)).toBe(950);
    });

    it('a dish that is deleted while its order is open still takes what it did, and its recipe is gone', async () => {
      const paneer = await shop.track('Paneer', { count: '1 kg', uses: { dosa: '100 g' } });
      const open = await shop.sell('2 dosa');
      await editMenu(shop.cafe, (menu) => ({ ...menu, categories: menu.categories.map((category) => ({ ...category, items: category.items.filter(({ id }) => id !== 'dosa') })) }));
      await owner();
      await shop.taps({ type: 'start', lineIds: (await shop.lines(open.id)).map(({ id }) => id) });
      expect(await shop.left(paneer)).toBe(800);
      const { ingredients, dishes } = await owner();
      expect(ingredients[0].dishes).toEqual([]);
      expect(JSON.stringify(dishes)).not.toContain('"dosa"');
    });

    it('names are never the same twice, in any case or spacing, and Hindi is welcome', async () => {
      await shop.track('Paneer');
      await shop.track('पनीर');
      const before = await everything();
      for (const name of ['Paneer', 'paneer', '  PANEER ', 'पनीर', '', ' ', 'x'.repeat(41)]) expect((await stock.addIngredientAction({ name, unit: 'kg' })).status, name).toBe('error');
      expect(await everything()).toEqual(before);
      await shop.track('क'.repeat(40));
      const milk = await shop.track('Milk', { unit: 'litre' });
      expect((await stock.changeIngredientAction({ ingredientId: milk, name: 'PANEER' })).status).toBe('error');
    });

    it('the unit is fixed once it is in a recipe or has moved, and free until then', async () => {
      const free = await shop.track('Bread');
      await works(stock.changeIngredientAction({ ingredientId: free, unit: 'piece' }));
      const used = await shop.track('Paneer', { uses: { dosa: '100 g' } });
      const moved = await shop.track('Milk', { unit: 'litre' });
      await works(shop.record('bought', moved, '1 litre'));
      for (const ingredientId of [used, moved]) expect((await stock.changeIngredientAction({ ingredientId, unit: 'piece' })).status).toBe('error');
      expect((await owner()).ingredients.map(({ name, unit }) => [name, unit])).toEqual([['Bread', 'piece'], ['Milk', 'litre'], ['Paneer', 'kg']]);
    });

    it('stops at 100 ingredients, and 15 in a recipe', async () => {
      const ids: string[] = [];
      for (let i = 1; i <= 100; i += 1) ids.push((await works(stock.addIngredientAction({ name: `Thing ${i}`, unit: 'kg' }))).ingredientId ?? '');
      expect((await stock.addIngredientAction({ name: 'One more', unit: 'kg' })).status).toBe('error');
      const use = (ingredientId: string) => ({ itemId: 'dosa', size: '', ingredientId, amount: '10 g' });
      await works(stock.saveUsesAction(ids.slice(0, 15).map(use)));
      expect((await stock.saveUsesAction([use(ids[15])])).status).toBe('error');
      expect((await owner()).dishes.find(({ itemId }) => itemId === 'dosa')?.sizes[0].uses).toHaveLength(15);
    }, 30_000);

    it('one that is no longer tracked leaves its recipes and takes nothing more, and its history is kept', async () => {
      const paneer = await shop.track('Paneer', { count: '1 kg', uses: { dosa: '100 g' } });
      const sold = await shop.sell('dosa');
      await shop.taps({ type: 'start', lineIds: (await shop.lines(sold.id)).map(({ id }) => id) });
      expect(await shop.left(paneer)).toBe(900);
      await works(stock.stopTrackingAction(paneer));
      await shop.pay((await shop.sell('dosa')).id, 12_000);
      await shop.settle();
      expect((await owner()).ingredients).toEqual([]);
      const { movements } = await storedStock(shop.cafe.id);
      expect(movements.map(({ kind, amount }) => [kind, amount])).toEqual([['counted', 1_000], ['made', -100]]);
      expect(await page(paneer)).toBeNull();
      await shop.track('Paneer');
    });
  });

  describe('who may', () => {
    // Odd figures, so finding one anywhere means it was sent.
    const stocked = async () => {
      const paneer = await shop.track('Paneer', { count: '5 kg', uses: { dosa: '137 g', 'thali Half': '61 g' } });
      const ghee = await shop.track('Ghee', { unit: 'litre', count: '3 litres', uses: { dosa: '43 ml' } });
      await works(stock.changeIngredientAction({ ingredientId: paneer, price: '473.90', warnAt: '1 kg' }));
      await works(stock.changeIngredientAction({ ingredientId: ghee, price: '619.30' }));
      await shop.pay((await shop.sell('3 dosa')).id, 36_000);
      await shop.settle();
      return paneer;
    };
    const everyOwnerAction = (paneer: string): readonly (readonly [string, () => Promise<StockActionState>])[] => [
      ['add', () => stock.addIngredientAction({ name: 'Cheese', unit: 'kg' })],
      ['rename', () => stock.changeIngredientAction({ ingredientId: paneer, name: 'Tofu' })],
      ['warn', () => stock.changeIngredientAction({ ingredientId: paneer, warnAt: '2 kg' })],
      ['price', () => stock.changeIngredientAction({ ingredientId: paneer, price: '1' })],
      ['stop', () => stock.stopTrackingAction(paneer)],
      ['recipe', () => stock.saveUsesAction([{ itemId: 'dosa', size: '', ingredientId: paneer, amount: '1 g' }])],
      ['take out', () => stock.saveUsesAction([{ itemId: 'dosa', size: '', ingredientId: paneer, amount: null }])],
      ['copy', () => stock.copyRecipeAction({ itemId: 'dosa', size: '' }, { itemId: 'biryani', size: '' })],
    ];

    it('staff record and mark sold out, and change nothing else, even by calling the action (check 14)', async () => {
      const paneer = await stocked();
      const before = await everything();
      await asStaff();
      for (const [name, act] of everyOwnerAction(paneer)) expect((await act()).status, name).toBe('error');
      asOwner();
      expect(await everything()).toEqual(before);
      await asStaff();
      await works(shop.record('bought', paneer, '1 kg'));
      await works(shop.record('wasted', paneer, '100 g'));
      const seenCountAt = ((await loadStock(await access(), new Date())) as StaffStock).ingredients.find(({ id }) => id === paneer)?.lastCount?.at;
      pass(1);
      await works(shop.record('counted', paneer, '4 kg', { seenCountAt }));
      expect((await works(stock.sellOutDishesAction(['dosa']))).soldOut).toEqual(['dosa']);
      await works(stock.undoSellOutAction(['dosa']));
      expect(await shop.left(paneer)).toBe(4_000);
    });

    it('nothing staff are given holds a price, a cost or a recipe amount', async () => {
      const paneer = await stocked();
      await asStaff();
      const answers = [await works(shop.record('bought', paneer, '1 kg')), await stock.saveUsesAction([{ itemId: 'dosa', size: '', ingredientId: paneer, amount: '900 g' }])];
      const given = JSON.stringify([await loadStock(await access(), new Date()), await loadIngredient(await access(), paneer, new Date()), await low(), answers], (key, value: unknown) => (/^(id|ingredientId|at)$/.test(key) ? undefined : value));
      // What 3 dosas used in all is a line in the history (411 g); what goes into one isn't.
      expect(given).toContain('411');
      expect(given).not.toMatch(/137|\b61\b|\b43\b|47390|473\.9|61930|619\.3|price|cost|uses|recipe/i);
    });

    it('another restaurant’s owner sees and changes none of it (check 20)', async () => {
      const paneer = await stocked();
      const before = await everything();
      const other = await newShop();
      const own = await other.track('Rice', { count: '2 kg' });
      for (const [name, act] of everyOwnerAction(paneer).filter(([name]) => name !== 'add' && name !== 'copy')) expect((await act()).status, name).toBe('error');
      for (const kind of ['bought', 'wasted', 'counted'] as const) expect((await other.record(kind, paneer, '1 kg')).status).toBe('error');
      expect(await page(paneer)).toBeNull();
      expect((await owner()).ingredients.map(({ name }) => name)).toEqual(['Rice']);
      expect(JSON.stringify(await owner())).not.toMatch(/Paneer|Ghee/);
      // Both sell a dish with the same id: only their own stock moves, and only their own menu sells out.
      await other.pay((await other.sell('dosa')).id, 12_000);
      await works(stock.sellOutDishesAction(['dosa']));
      expect(await other.left(own)).toBe(2_000);
      asOwner();
      expect(await everything()).toEqual(before);
    });

    it('nobody signed out may do anything', async () => {
      const paneer = await stocked();
      const before = await everything();
      session.token = null;
      const acts = [...everyOwnerAction(paneer).map(([, act]) => act), () => shop.record('bought', paneer, '1 kg'), () => stock.sellOutDishesAction(['dosa']), () => stock.undoSellOutAction(['dosa'])];
      for (const act of acts) expect(await act().then(({ status }) => status, () => 'error')).toBe('error');
      asOwner();
      expect(await everything()).toEqual(before);
    });

    it('nonsense is refused, not saved', async () => {
      const paneer = await stocked();
      const before = await everything();
      const odd: readonly unknown[] = [null, 7, {}, [], { kind: 'made', key: 'k', entries: [{ ingredientId: paneer, amount: '1 kg' }] }, { kind: 'bought', key: '', entries: [{ ingredientId: paneer, amount: '1 kg' }] }, { kind: 'bought', key: 'k', entries: [] }, { kind: 'bought', key: 'k', entries: [{ ingredientId: '__proto__', amount: '1 kg' }] }, { kind: 'bought', key: 'k', entries: [{ ingredientId: 'constructor', amount: '1 kg' }] }];
      for (const input of odd) {
        expect((await stock.recordStockAction(input as Parameters<typeof stock.recordStockAction>[0])).status, JSON.stringify(input)).toBe('error');
        for (const act of [stock.addIngredientAction, stock.changeIngredientAction, stock.stopTrackingAction, stock.saveUsesAction]) expect((await (act as (value: unknown) => Promise<StockActionState>)(input)).status, `${act.name} ${JSON.stringify(input)}`).toBe('error');
      }
      expect(await everything()).toEqual(before);
    });
  });
});
