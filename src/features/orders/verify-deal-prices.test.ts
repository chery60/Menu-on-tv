import { createElement, type ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { getPromosRepository } from '@/features/promos/repository';
import { promoInputSchema, type PromoInput } from '@/features/promos/schema';
import { loadAmount, loadBill, takePayment } from './billing';
import { DishPicker } from './components/counter/dish-picker';
import { Combos, Prices } from './components/guest/parts';
import type { GuestMenu } from './contract';
import { changeCounterOrder, loadCounter, placeCounterOrder } from './counter';
import { getOrdersRepository } from './orders-store';
import { boardOf, cart, dishes, editMenu, kioskMenu, kioskOrder, menuAt, openCafe, orderAt, sellOut, setClock, setPrice, START, tap, type Cafe } from './verify-harness';
import { closeStorage, openStorage, startPostgres, stopPostgres, STORES } from './verify-storage';

/**
 * QA's checks of happy-hour and combo prices in the dish list (MT-111), from "Combo and happy-hour prices" in
 * docs/prd/mt-111-counter-and-bills.md. Every price here is worked out by hand from that text and the café's menu, never
 * by the code: dosa 120, idli 60, thali Half 90 and Full 150, biryani 250, chai 30, lassi 70. The same total must be on
 * the list, accepted by the server from the phone, the kiosk and the counter, and on the bill.
 * The end of a happy hour with pages open, and the counter without internet, are checked in a browser: `.claude/qa/deals/`.
 */

vi.mock('server-only', () => ({}));
vi.mock('next/cache', () => ({ refresh: vi.fn() }));
vi.mock('next/server', async (original) => ({ ...(await original<typeof import('next/server')>()), connection: async () => undefined }));
vi.mock('@/lib/document-store', async (original) => (await import('./verify-storage')).switchable(await original<typeof import('@/lib/document-store')>()));

const EVERY_DAY = [0, 1, 2, 3, 4, 5, 6];
const SIX_PM = 18 * 60;
const words = (html: string): string => html.replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();
const text = (element: ReactElement): string => words(renderToStaticMarkup(element));
type Listed = Pick<GuestMenu, 'categories' | 'deals'>;
const dishIn = (menu: Listed, id: string) => {
  const found = menu.categories.flatMap((category) => category.dishes).find((dish) => dish.id === id);
  if (!found) throw new Error(`${id} isn't on the menu`);
  return found;
};
/** What a guest reads and hears beside a dish's name, on the phone and the kiosk. */
const beside = (menu: Listed, id: string): string => [Prices, Combos].map((part) => text(createElement(part, { dish: dishIn(menu, id), menu }))).filter(Boolean).join(' | ');
/** The counter's tile for one dish, from its first price on. */
const tile = (menu: Listed, id: string): string => {
  const page = renderToStaticMarkup(createElement(DishPicker, { menu, cart: [], onAdd: () => undefined }));
  const found = page.split(/<li[ >]/).map((item) => words(item.split('</li>')[0].replace(/^[^>]*>/, ''))).find((item) => item.startsWith(dishIn(menu, id).name));
  return (found ?? '').slice(dishIn(menu, id).name.length).trim();
};

beforeAll(startPostgres, 60_000);
afterAll(stopPostgres);

describe.each(STORES)('deal prices, on %s', (store) => {
  let cafe: Cafe;
  const add = (input: Partial<PromoInput> & Pick<PromoInput, 'template' | 'dealPaise'>, ...on: readonly (readonly [string, string?])[]) =>
    getPromosRepository().create(cafe.id, promoInputSchema.parse({ headline: 'Deal', ...input, dishes: on.map(([itemId, size = '']) => ({ itemId, size })) }), new Date());
  const happy = (rupees: number, dish: readonly [string, string?], to = SIX_PM, more: Partial<PromoInput> = {}) => add({ template: 'happy-hour', dealPaise: rupees * 100, daypart: { from: 12 * 60, to, days: EVERY_DAY }, ...more }, dish);
  const combo = (rupees: number, ...on: readonly (readonly [string, string?])[]) => add({ template: 'combo', dealPaise: rupees * 100 }, ...on);

  const lists = async (): Promise<readonly Listed[]> => {
    const [phone, kiosk, counter] = [await menuAt(cafe.tables[0].link), await kioskMenu(cafe.kiosk), await loadCounter(cafe.restaurant, new Date())];
    if (!counter) throw new Error('expected a counter');
    return [phone.data, kiosk.data, counter];
  };
  /** The same words on all three, and the counter's tile says the same prices. */
  const reads = async (id: string, said: string): Promise<void> => {
    const [phone, kiosk, counter] = await lists();
    // Two combos are two lines, with nothing between them in the text.
    const both = said.replace(/(with [^|]+) \| (?=₹)/, '$1');
    expect([beside(phone, id), beside(kiosk, id)], id).toEqual([both, both]);
    expect(tile(counter, id).replace(/\s/g, ''), `${id} at the counter`).toBe(said.replace(/[\s|]/g, ''));
  };
  /** Ordered on each at exactly this total, and paid at it. Anything else is refused with "total". */
  const costs = async (rupees: number, ...wanted: readonly string[]): Promise<void> => {
    // The kitchen's display is on, whatever the time is now.
    await boardOf(cafe.kitchen);
    const input = () => cart(dishes(...wanted), { service: 'takeaway', seenTotalPaise: rupees * 100 });
    const replies = [await orderAt(cafe.tables[0].link, { ...input(), service: 'dine-in' }), await kioskOrder(cafe.kiosk, input())];
    for (const { status, refusal } of replies) expect([status < 300, refusal], wanted.join(' + ')).toEqual([true, undefined]);
    const order = await placeCounterOrder(cafe.restaurant, input(), new Date());
    expect(order.totalPaise).toBe(rupees * 100);
    expect(order.lines.reduce((sum, line) => sum + line.paise * line.quantity, 0)).toBe(rupees * 100);
    expect((await loadAmount(cafe.restaurant, [order.id], new Date()))?.totalPaise).toBe(rupees * 100);
    const bill = await takePayment(cafe.restaurant, { key: `pay-${order.id}`.padEnd(32, 'x'), orderIds: [order.id], leftOutIds: [], seenTotalPaise: rupees * 100, discount: null, payments: [{ method: 'cash', paise: rupees * 100 }] }, true, new Date());
    const page = await loadBill(cafe.restaurant, bill.id);
    expect([page?.bill.totalPaise, page?.bill.lines.reduce((sum, line) => sum + line.paise * line.quantity, 0)]).toEqual([rupees * 100, rupees * 100]);
  };

  beforeEach(async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: START });
    await openStorage(store);
    for (const level of ['log', 'info', 'warn', 'error'] as const) vi.spyOn(console, level).mockImplementation(() => undefined);
    cafe = await openCafe();
  });
  afterEach(async () => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    await closeStorage();
  });

  it('are the menu’s with no promo, in the same words as before', async () => {
    await reads('chai', '₹30');
    const [phone, kiosk, counter] = await lists();
    for (const list of [phone, kiosk]) expect(beside(list, 'thali').replace(/\s/g, '')).toBe('Half₹90Full₹150');
    expect(tile(counter, 'thali')).toMatch(/from ₹90$/);
    await costs(180, '2 chai', 'dosa');
  });

  it('show a happy hour on its dish alone, and are charged', async () => {
    await happy(20, ['chai']);
    await reads('chai', '₹20 instead of ₹30 until 6 pm');
    await reads('lassi', '₹70');
    await costs(20, 'chai');
    await costs(130, '3 chai', 'lassi');
  });

  it('with two sizes, show it beside the size it is for, and the counter says the lowest price once', async () => {
    await happy(60, ['thali', 'Half']);
    const [phone, kiosk, counter] = await lists();
    for (const list of [phone, kiosk]) expect(beside(list, 'thali').replace(/\s/g, '')).toBe('Half₹60insteadof₹90until6pmFull₹150');
    expect(tile(counter, 'thali')).toMatch(/Half ₹60 instead of ₹90 until 6 pm/);
    expect(tile(counter, 'thali')).not.toMatch(/Full|from/);
    await costs(210, 'thali Half', 'thali Full');
  });

  it('with the dearer size in the happy hour and below the other, the counter names that one alone', async () => {
    await happy(80, ['thali', 'Full']);
    const [phone, , counter] = await lists();
    expect(beside(phone, 'thali').replace(/\s/g, '')).toBe('Half₹90Full₹80insteadof₹150until6pm');
    expect(tile(counter, 'thali')).toMatch(/Full ₹80 instead of ₹150 until 6 pm/);
    expect(tile(counter, 'thali')).not.toMatch(/Half|from/);
    await costs(170, 'thali Half', 'thali Full');
  });

  it('with the dearer size in the happy hour and still dearer, the counter says "from" the other too', async () => {
    await happy(110, ['thali', 'Full']);
    const counter = (await lists())[2];
    expect(tile(counter, 'thali')).toMatch(/from ₹90/);
    expect(tile(counter, 'thali')).toMatch(/Full ₹110 instead of ₹150 until 6 pm/);
  });

  it('with two happy hours on one dish, show the lower, then the other with its own end when that is over', async () => {
    await happy(20, ['chai']);
    await happy(10, ['chai'], 14 * 60);
    await reads('chai', '₹10 instead of ₹30 until 2 pm');
    await costs(20, '2 chai');
    setClock('2026-12-29T14:00:00+05:30');
    await reads('chai', '₹20 instead of ₹30 until 6 pm');
    await costs(40, '2 chai');
    setClock('2026-12-29T18:00:00+05:30');
    await reads('chai', '₹30');
    await costs(60, '2 chai');
  });

  it('name a combo on each of its dishes, with the size it is for', async () => {
    await combo(99, ['thali', 'Half'], ['chai']);
    await reads('chai', '₹30 | ₹99 with Thali (Half)');
    const [phone, , counter] = await lists();
    expect(beside(phone, 'thali')).toMatch(/\| Half: ₹99 with Chai$/);
    expect(tile(counter, 'thali')).toMatch(/from ₹90 ?Half: ₹99 with Chai$/);
    await costs(99, 'thali Half', 'chai');
    await costs(180, 'thali Full', 'chai');
    await costs(129, 'thali Half', '2 chai');
  });

  it('don’t name a combo that a happy hour beats, and charge the happy hour', async () => {
    await combo(85, ['lassi'], ['chai']);
    await happy(10, ['chai']);
    await reads('chai', '₹10 instead of ₹30 until 6 pm');
    await reads('lassi', '₹70');
    await costs(80, 'lassi', 'chai');
  });

  it('name a combo that saves more than the happy hour, and charge it', async () => {
    await combo(70, ['lassi'], ['chai']);
    await happy(20, ['chai']);
    await reads('chai', '₹20 instead of ₹30 until 6 pm | ₹70 with Lassi');
    await costs(70, 'lassi', 'chai');
    await costs(90, 'lassi', '2 chai');
  });

  it('never charge more for dishes together than the list shows for each, when a combo and two happy hours overlap', async () => {
    await happy(20, ['chai']);
    await happy(60, ['lassi']);
    await combo(85, ['lassi'], ['chai']);
    const [phone] = await lists();
    expect([beside(phone, 'chai'), beside(phone, 'lassi')].map((said) => said.split(' | ')[0])).toEqual(['₹20 instead of ₹30 until 6 pm', '₹60 instead of ₹70 until 6 pm']);
    await costs(80, 'lassi', 'chai');
  });

  // Happy hours count first. A combo then counts only if it is cheaper than its dishes at the prices they have by then, and the one that saves the most goes first (HQ, 1 January 2027).
  it('leave out a combo that is lower than the menu but not than the happy hour', async () => {
    await happy(20, ['chai']);
    await combo(95, ['lassi'], ['chai']);
    await reads('lassi', '₹70');
    await costs(90, 'lassi', 'chai');
    await costs(110, 'lassi', '2 chai');
  });

  it('leave out a combo that costs the same as its dishes do now', async () => {
    await happy(20, ['chai']);
    await combo(90, ['lassi'], ['chai']);
    await reads('chai', '₹20 instead of ₹30 until 6 pm');
    await costs(90, 'lassi', 'chai');
  });

  it('count a combo once for each pair, and the rest at their own price now', async () => {
    await happy(20, ['chai']);
    await combo(70, ['lassi'], ['chai']);
    await costs(110, 'lassi', '3 chai');
    await costs(140, '2 lassi', 'chai');
    await costs(160, '2 lassi', '3 chai');
  });

  it('with two combos that share a dish, give it to the one that saves more at the prices now', async () => {
    await combo(80, ['lassi'], ['chai']);
    await combo(65, ['idli'], ['chai']);
    // On the menu alone: 25 saved with idli, 20 with lassi.
    await costs(135, 'idli', 'lassi', 'chai');
    await costs(145, 'idli', 'lassi', '2 chai');
    await happy(50, ['idli']);
    // Now 15 with idli, 20 with lassi.
    await reads('chai', '₹30 | ₹80 with Lassi | ₹65 with Idli');
    await costs(130, 'idli', 'lassi', 'chai');
    await costs(145, 'idli', 'lassi', '2 chai');
  });

  it('with sizes, a combo is held against the price of the size it is for', async () => {
    await happy(60, ['thali', 'Half']);
    await combo(99, ['thali', 'Half'], ['chai']);
    await combo(160, ['thali', 'Full'], ['chai']);
    await reads('chai', '₹30 | ₹160 with Thali (Full)');
    await costs(90, 'thali Half', 'chai');
    await costs(160, 'thali Full', 'chai');
    await costs(220, 'thali Half', 'thali Full', 'chai');
  });

  it('go back beside "Sold out", and a combo with a sold-out dish isn’t named', async () => {
    await happy(20, ['chai']);
    await combo(150, ['dosa'], ['idli']);
    await sellOut(cafe, 'chai');
    await sellOut(cafe, 'idli');
    const [phone, kiosk, counter] = await lists();
    for (const list of [phone, kiosk, counter]) expect([beside(list, 'chai'), beside(list, 'dosa'), beside(list, 'idli')]).toEqual(['₹30', '₹120', '₹60']);
    expect(tile(counter, 'chai')).toMatch(/Sold out$/);
    await costs(120, 'dosa');
  });

  it('name no combo with a dish that isn’t served now or is hidden', async () => {
    await combo(70, ['dosa'], ['poha']);
    await combo(150, ['idli'], ['dosa']);
    await editMenu(cafe, (menu) => ({ ...menu, categories: menu.categories.map((category) => ({ ...category, items: category.items.map((item) => (item.id === 'idli' ? { ...item, hidden: true } : item)) })) }));
    await reads('dosa', '₹120');
  });

  it('are right for a dish whose one price has a name', async () => {
    await editMenu(cafe, (menu) => ({ ...menu, categories: menu.categories.map((category) => ({ ...category, items: category.items.map((item) => (item.id === 'dosa' ? { ...item, prices: [{ label: 'Plate', paise: 12_000 }] } : item)) })) }));
    await happy(100, ['dosa', 'Plate']);
    await reads('dosa', '₹100 instead of ₹120 until 6 pm');
    await costs(200, '2 dosa');
  });

  it('follow a menu price that changes, and drop a deal that is no longer lower', async () => {
    await happy(20, ['chai']);
    await setPrice(cafe, 'chai', 4_050);
    await reads('chai', '₹20 instead of ₹40.50 until 6 pm');
    await setPrice(cafe, 'chai', 2_000);
    await reads('chai', '₹20');
    await costs(20, 'chai');
  });

  it('say the time a happy hour stops, also past midnight and on its last day', async () => {
    await happy(20, ['chai'], SIX_PM, { endsAt: '2026-12-29T16:30' });
    await happy(50, ['lassi'], 60);
    await reads('chai', '₹20 instead of ₹30 until 4:30 pm');
    await reads('lassi', '₹50 instead of ₹70 until 1 am');
  });

  describe('when staff take a dish off a combo', () => {
    const place = async (rupees: number, ...wanted: readonly string[]) => {
      await boardOf(cafe.kitchen);
      return placeCounterOrder(cafe.restaurant, cart(dishes(...wanted), { service: 'takeaway', seenTotalPaise: rupees * 100 }), new Date());
    };
    type Placed = Awaited<ReturnType<typeof place>>;
    /** Takes one of this dish off: anything but this total is refused. What is left adds up, and is what gets paid. */
    const without = async (order: Placed, itemId: string, rupees: number): Promise<Placed> => {
      const line = order.lines.find((each) => each.itemId === itemId);
      if (!line) throw new Error(`no ${itemId} in the order`);
      const change = (paise: number) => changeCounterOrder(cafe.restaurant, { orderId: order.id, key: `off-${line.id}-${paise}`, add: [], remove: [line.id], seenTotalPaise: paise }, new Date());
      await expect(change(rupees * 100 + 100), 'a rupee more').rejects.toThrow();
      const after = await change(rupees * 100);
      expect(after.totalPaise).toBe(rupees * 100);
      expect((await loadAmount(cafe.restaurant, [order.id], new Date()))?.totalPaise).toBe(rupees * 100);
      return after;
    };
    const pays = async (order: Placed, rupees: number) => {
      const bill = await takePayment(cafe.restaurant, { key: `pay-${order.id}`.padEnd(32, 'x'), orderIds: [order.id], leftOutIds: [], seenTotalPaise: rupees * 100, discount: null, payments: [{ method: 'cash', paise: rupees * 100 }] }, true, new Date());
      expect(bill.totalPaise).toBe(rupees * 100);
    };

    it('the other costs its happy-hour price, whichever is taken off', async () => {
      await happy(20, ['chai']);
      await happy(110, ['dosa']);
      await combo(100, ['dosa'], ['chai']);
      await pays(await without(await place(100, 'dosa', 'chai'), 'dosa', 20), 20);
      await pays(await without(await place(100, 'dosa', 'chai'), 'chai', 110), 110);
    });

    it('the other costs the menu price when no happy hour was on for it', async () => {
      await happy(110, ['dosa']);
      await combo(100, ['dosa'], ['chai']);
      await without(await place(100, 'dosa', 'chai'), 'dosa', 30);
    });

    it('the prices are those of when it was ordered: a happy hour that ended counts, one that started later doesn’t, nor does a new menu price', async () => {
      await happy(20, ['chai'], 14 * 60);
      await combo(100, ['dosa'], ['chai']);
      await combo(200, ['biryani'], ['lassi']);
      const [early, other] = [await place(100, 'dosa', 'chai'), await place(200, 'biryani', 'lassi')];
      setClock('2026-12-29T14:05:00+05:30');
      await happy(50, ['lassi']);
      await setPrice(cafe, 'chai', 4_500);
      await setPrice(cafe, 'lassi', 9_500);
      await without(early, 'dosa', 20);
      await without(other, 'biryani', 70);
    });

    it('only the combo it breaks ends, and a second one with it ends too when its dish goes', async () => {
      await happy(20, ['chai']);
      await combo(100, ['dosa'], ['chai']);
      // Two pairs at 100 each. One dosa less leaves a pair and a chai.
      const two = await place(200, 'dosa', 'dosa', 'chai', 'chai');
      expect(two.lines.filter((line) => line.itemId === 'dosa').map(({ quantity }) => quantity)).toEqual([1, 1]);
      await without(two, 'dosa', 120);
      // Another combo in the same order isn't touched.
      await combo(200, ['biryani'], ['lassi']);
      const both = await place(300, 'dosa', 'chai', 'biryani', 'lassi');
      await without(await without(both, 'dosa', 220), 'biryani', 90);
    });

    it('with sizes, the other costs what its own size did', async () => {
      await happy(60, ['thali', 'Half']);
      await combo(75, ['thali', 'Half'], ['chai']);
      await combo(165, ['thali', 'Full'], ['chai']);
      await without(await place(75, 'thali Half', 'chai'), 'chai', 60);
      await without(await place(165, 'thali Full', 'chai'), 'chai', 150);
    });

    it('a dish that runs out is another matter: the other keeps its part of the combo', async () => {
      await happy(20, ['chai']);
      await combo(100, ['dosa'], ['chai']);
      const order = await place(100, 'dosa', 'chai');
      const [dosa, chai] = ['dosa', 'chai'].map((id) => order.lines.find((line) => line.itemId === id));
      await tap(cafe.kitchen, { type: 'unavailable', lineId: dosa?.id ?? '' });
      const due = (await loadAmount(cafe.restaurant, [order.id], new Date()))?.totalPaise;
      expect(due).toBe(chai?.paise);
      expect(due).toBeLessThanOrEqual(2_000);
    });
  });

  it('ask first when the happy hour ended between the basket and the order, and name the new total', async () => {
    await happy(20, ['chai']);
    setClock('2026-12-29T17:59:59+05:30');
    await costs(40, '2 chai');
    setClock('2026-12-29T18:00:00+05:30');
    await boardOf(cafe.kitchen);
    const late = cart(dishes('2 chai'), { service: 'takeaway', seenTotalPaise: 4_000 });
    for (const reply of [await orderAt(cafe.tables[0].link, { ...late, service: 'dine-in' }), await kioskOrder(cafe.kiosk, late)]) expect(reply).toMatchObject({ refusal: { kind: 'total', totalPaise: 6_000 } });
    await expect(placeCounterOrder(cafe.restaurant, late, new Date())).rejects.toThrow('Prices changed while you were choosing');
    expect((await getOrdersRepository().open(cafe.id, new Date())).map((order) => order.totalPaise)).not.toContain(6_000);
  });
});
