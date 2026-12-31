import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { getPromosRepository } from '@/features/promos/repository';
import { promoInputSchema } from '@/features/promos/schema';
import { loadBill, loadBills } from '../billing';
import type { BillingActions } from '../billing-contract';
import type { Cart } from '../components/guest/cart';
import type { CounterActions } from '../counter-contract';
import { offlineSaleSchema, type SentOrder, type SentPayment } from '../offline-contract';
import { loadOfflineSnapshot, recordSale } from '../offline-sales';
import { getOrdersRepository } from '../orders-store';
import { generateToken } from '@/features/screens/tokens';
import { openCafe, START, type Cafe } from '../verify-harness';
import { closeStorage, openStorage } from '../verify-storage';
import type { KeptSale, SaleDraft } from './sales';
import { menuAt, orderSale, paidSlip, paymentSale, tabsHere } from './selling';

/** What the device makes, against the real server (MT-115): a live action whose reply was lost, then the same sale kept here and sent. */

vi.mock('server-only', () => ({}));
vi.mock('next/cache', () => ({ refresh: vi.fn() }));
vi.mock('next/server', async (original) => ({ ...(await original<typeof import('next/server')>()), connection: async () => undefined }));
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

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['Date'], now: START });
  await openStorage('the JSON file');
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
const kept = (sale: SaleDraft, ref: string): KeptSale => ({ id: sale.kind === 'order' ? sale.secret : sale.key, restaurantId: cafe.id, sale: offlineSaleSchema.parse({ ...sale, ref }), tried: true, state: { kind: 'waiting' } });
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

// Needs something in the snapshot's unpaid orders that the device can match to its own secret. Take `.fails` off once it is there.
it.fails('lists an order once when its reply was lost, the snapshot came, and it was then kept here', async () => {
  const { sale, live } = await sell();
  await live();
  expect(tabsHere(await take(), [kept(sale, 'KTP-1')]).map(({ totalPaise }) => totalPaise)).toEqual([sale.totalPaise]);
});
