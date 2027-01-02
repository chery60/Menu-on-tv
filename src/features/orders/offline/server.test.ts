import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { getPromosRepository } from '@/features/promos/repository';
import { promoInputSchema } from '@/features/promos/schema';
import { loadBill, loadBills } from '../billing';
import type { BillingActions } from '../billing-contract';
import type { Cart } from '../components/guest/cart';
import type { CounterActions } from '../counter-contract';
import { offlineSaleSchema, type SentOrder, type SentPayment } from '../offline-contract';
import { loadOfflineSnapshot, recordSale } from '../offline-sales';
import { getOrdersRepository } from '../orders-store';
import { generateToken, hashSecret } from '@/features/screens/tokens';
import { changeOrdering, editMenu, openCafe, START, type Cafe } from '../verify-harness';
import { closeStorage, openStorage, startPostgres, stopPostgres, STORES } from '../verify-storage';
import type { KeptSale, SaleDraft } from './sales';
import { menuAt, orderSale, paidSlip, paymentSale, tabsHere, ticketsOf, type TabHere } from './selling';

/** What the device makes, against the real server (MT-115): a live action whose reply was lost, then the same sale kept here and sent. */

vi.mock('server-only', () => ({}));
vi.mock('next/cache', () => ({ refresh: vi.fn() }));
vi.mock('next/server', async (original) => ({ ...(await original<typeof import('next/server')>()), connection: async () => undefined }));
vi.mock('@/lib/document-store', async (original) => (await import('../verify-storage')).switchable(await original<typeof import('@/lib/document-store')>()));
const session = vi.hoisted(() => ({ token: null as string | null }));
vi.mock('next/headers', () => ({
  headers: async () => new Headers({ host: 'localhost:3000' }),
  cookies: async () => ({ get: (name: string) => (session.token && name === 'mt_session' ? { name, value: session.token } : undefined), set: () => undefined, delete: () => undefined }),
}));
const actions: CounterActions & BillingActions = await import('@/app/studio/orders/actions');

const cart: Cart = [
  { itemId: 'dosa', name: 'Masala dosa', size: '', quantity: 2, note: ' Less spicy ' },
  { itemId: 'chai', name: 'Chai', size: '', quantity: 3, note: '' },
  { itemId: 'thali', name: 'Thali', size: 'Half', quantity: 1, note: '' },
];
let cafe: Cafe;

beforeAll(startPostgres, 60_000);
afterAll(stopPostgres);

describe.each(STORES)('on %s', (store) => {
  beforeEach(async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: START });
    await openStorage(store);
    for (const level of ['info', 'warn', 'error'] as const) vi.spyOn(console, level).mockImplementation(() => undefined);
    cafe = await openCafe();
    session.token = cafe.token;
    await getPromosRepository().create(cafe.id, promoInputSchema.parse({ template: 'combo', dishes: [{ itemId: 'dosa', size: '' }, { itemId: 'chai', size: '' }], dealPaise: 13_000, headline: 'Dosa and chai' }), new Date());
  });
  afterEach(async () => {
    session.token = null;
    await closeStorage();
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  const take = () => loadOfflineSnapshot(cafe.restaurant, true, new Date());
  const kept = (sale: SaleDraft, ref: string): KeptSale => ({ id: sale.kind === 'order' ? sale.secret : sale.key, restaurantId: cafe.id, sale: offlineSaleSchema.parse({ ...sale, ref }), tried: true, ...(sale.kind === 'order' ? { secretHash: hashSecret(sale.secret) } : {}), state: { kind: 'waiting' } });
  const send = <T extends SentOrder | SentPayment>({ sale }: KeptSale) => recordSale(cafe.restaurant, { sale, sentAt: new Date().toISOString() }, true, new Date()) as Promise<T>;
  const orders = () => getOrdersRepository().open(cafe.id, new Date());

  async function sell() {
    const choices = { secret: generateToken(), service: 'dine-in' as const, tableId: cafe.tables[2].id, pickupName: '' };
    const sale = orderSale(cart, menuAt(await take(), new Date()), { ...choices, now: new Date() });
    if (!sale) throw new Error('can’t be sold');
    return { sale, live: () => actions.placeCounterOrderAction({ ...choices, lines: cart.map(({ itemId, size, quantity, note }) => ({ itemId, size, quantity, note })), seenTotalPaise: sale.totalPaise }) };
  }

  it('makes one order of a live one whose reply was lost and the same one kept here, with a combo at a table', async () => {
    const { sale, live } = await sell();
    const { sent } = await live();
    const [before] = await orders();
    expect(await send<SentOrder>(kept(sale, 'KTP-1'))).toEqual({ orderId: sent?.orderId, number: sent?.number, servedUntold: false });
    const after = await orders();
    expect(after).toHaveLength(1);
    expect(sale.totalPaise).toBe(before.totalPaise);
    const bare = (lines: readonly { readonly itemId: string; readonly size: string; readonly paise: number; readonly quantity: number; readonly note: string; readonly deal?: { readonly name: string } }[]) => lines.map(({ itemId, size, paise, quantity, note, deal }) => ({ itemId, size, paise, quantity, note, deal: deal?.name }));
    expect(bare(sale.lines)).toEqual(bare(before.lines));
    expect(sale.lines.some(({ deal }) => deal)).toBe(true);
  });

  it('sells at the menu’s own names, sizes and prices, so an honest sale is never marked for the owner', async () => {
    await editMenu(cafe, (menu) => ({ ...menu, categories: menu.categories.map((category) => ({ ...category, items: category.items.map((item) => ({ ...item, nameHi: `हिंदी ${item.name}` })) })) }));
    const snapshot = await take();
    const sale = orderSale(cart, menuAt(snapshot, new Date()), { secret: generateToken(), service: 'takeaway', tableId: null, pickupName: '', now: new Date() });
    if (!sale) throw new Error('expected a sale');
    await send(kept(sale, 'KTP-1'));
    expect(sale.lines.some((line) => line.deal) && sale.lines.some((line) => line.size)).toBe(true);
    expect(sale.lines.every((line) => line.nameHi)).toBe(true);
    expect((await orders()).map((order) => order.offline?.pricesDiffer)).toEqual([false]);
  });

  it('makes one bill of a live payment whose reply was lost and the same one kept here, with a discount', async () => {
    const { live } = await sell();
    await live();
    const snapshot = await take();
    const [tab] = tabsHere(snapshot, []);
    const seenTotalPaise = tab.totalPaise;
    const request = { key: generateToken(), orderIds: tab.orders.map(({ orderId }) => orderId), leftOutIds: [], seenTotalPaise, discount: { kind: 'percent' as const, value: 10, reason: 'Regular' }, payments: [{ method: 'cash' as const, paise: 10_000 }, { method: 'upi' as const, paise: Math.round(seenTotalPaise * 0.9) - 10_000 }] };
    const { bill } = await actions.takePaymentAction(request);
    const payment = kept(paymentSale(request, tab.orders, new Date()), 'KTP-2');
    expect(await send<SentPayment>(payment)).toMatchObject({ billId: bill?.billId, number: bill?.number });
    expect((await loadBills(cafe.restaurant, null, new Date())).bills).toHaveLength(1);
    // The paper the guest got says what the bill says.
    const page = await loadBill(cafe.restaurant, bill?.billId ?? '');
    const slip = payment.sale.kind === 'payment' ? paidSlip(snapshot, [payment], payment.sale) : null;
    expect(slip).toMatchObject({ totalPaise: page?.bill.totalPaise, lines: page?.bill.lines, table: page?.bill.table, discount: { paise: page?.bill.discount?.paise } });
  });

  it('takes the payment of an order made here, both sent afterwards', async () => {
    const { sale } = await sell();
    const order = kept(sale, 'KTP-1');
    const [tab] = tabsHere(await take(), [order]);
    const payment = kept(paymentSale({ key: generateToken(), orderIds: [tab.orders[0].orderId], leftOutIds: [], seenTotalPaise: tab.totalPaise, discount: null, payments: [{ method: 'card', paise: tab.totalPaise }] }, tab.orders, new Date()), 'KTP-2');
    await send<SentOrder>(order);
    await send<SentPayment>(payment);
    expect((await take()).unpaid).toEqual([]);
  });

  describe('an order whose reply was lost, listed by us and kept here', () => {
    const payFor = (tab: TabHere): KeptSale => kept(paymentSale({ key: generateToken(), orderIds: tab.orders.map(({ orderId }) => orderId), leftOutIds: [], seenTotalPaise: tab.totalPaise, discount: null, payments: [{ method: 'cash', paise: tab.totalPaise }] }, tab.orders, new Date()), 'KTP-9');

    it('is listed once with the right total, and paid once, whichever of its payment and itself reaches us first', async () => {
      for (const isOrderFirst of [true, false]) {
        const { sale, live } = await sell();
        await live();
        const own = kept(sale, 'KTP-1');
        const [tab, ...others] = tabsHere(await take(), [own]);
        expect(others).toEqual([]);
        expect(tab).toMatchObject({ totalPaise: sale.totalPaise, orders: [{ ref: 'KTP-1' }] });
        const payment = payFor(tab);
        if (isOrderFirst) await send(own);
        await send<SentPayment>(payment);
        if (!isOrderFirst) await send(own);
        expect(tabsHere(await take(), [own, payment])).toEqual([]);
        expect((await take()).unpaid).toEqual([]);
      }
      expect((await loadBills(cafe.restaurant, null, new Date())).bills.map(({ orderNumbers }) => orderNumbers.length)).toEqual([1, 1]);
    });

    it('takes a payment made while it was only here, or before it was kept here', async () => {
      const { sale, live } = await sell();
      const before = await take();
      await live();
      const own = kept(sale, 'KTP-1');
      expect(tabsHere(await take(), [own, payFor(tabsHere(before, [own])[0])])).toEqual([]);
      expect(tabsHere(await take(), [own, payFor(tabsHere(await take(), [])[0])])).toEqual([]);
    });

    it('goes on one bill with the table’s other round, which is only here', async () => {
      const [first, second] = [await sell(), await sell()];
      await first.live();
      const sales = [kept(first.sale, 'KTP-1'), kept(second.sale, 'KTP-2')];
      const [tab, ...others] = tabsHere(await take(), sales);
      expect(others).toEqual([]);
      expect(tab.totalPaise).toBe(first.sale.totalPaise + second.sale.totalPaise);
      for (const sale of sales) await send(sale);
      await send(payFor(tab));
      expect((await take()).unpaid).toEqual([]);
      expect((await loadBills(cafe.restaurant, null, new Date())).bills.map(({ orderNumbers }) => orderNumbers.length)).toEqual([2]);
    });

    it('rings the kitchen once when it was a Pay first order', async () => {
      await changeOrdering(cafe, { payFirst: true });
      const { sale, live } = await sell();
      await live();
      const own = kept(sale, 'KTP-1');
      const snapshot = await take();
      expect(snapshot.unpaid).toMatchObject([{ awaitingPayment: true }]);
      const payment = payFor(tabsHere(snapshot, [own])[0]);
      expect(ticketsOf(snapshot, [own, payment], payment)).toEqual([]);
      await send(own);
      await send(payment);
      expect(await orders()).toMatchObject([{ state: 'placed', queuedAt: new Date().toISOString(), paidAt: new Date().toISOString() }]);
    });
  });
});
