import { describe, expect, it } from 'vitest';
import { localClock } from '@/lib/local-date';
import type { Cart } from '../components/guest/cart';
import { offlineSaleSchema } from '../offline-contract';
import { dealsOnAir, priceCart } from '../pricing';
import { billRows, ticketRows } from '../print/slip';
import { OUR_NOON, order, payment, secret, snapshot } from './fixtures';
import type { KeptSale, SaleDraft } from './sales';
import { amountSlip, menuAt, orderSale, paidSlip, paymentSale, tabsHere, ticketsOf } from './selling';

const at = (time: string): Date => new Date(`2026-12-30T${time}:00+05:30`);
const cart: Cart = [
  { itemId: 'samosa', name: 'Samosa', size: '', quantity: 3, note: '' },
  { itemId: 'chai', name: 'Masala chai', size: '', quantity: 1, note: ' Less sugar ' },
  { itemId: 'chai', name: 'Masala chai', size: '', quantity: 1, note: '' },
  { itemId: 'noodles', name: 'Noodles', size: 'Full', quantity: 1, note: '' },
];
const choices = { secret: secret('a'), service: 'takeaway', tableId: null, pickupName: ' Asha ', now: at('12:00') } as const;
const kept = (sale: SaleDraft, more: Partial<KeptSale> = {}): KeptSale => ({ id: sale.kind === 'order' ? sale.secret : sale.key, restaurantId: 'r1', sale: { ...sale, ref: sale.kind === 'order' ? 'KTP-1' : 'KTP-2' } as KeptSale['sale'], tried: false, state: { kind: 'waiting' }, ...more });
const unpaid = { orderId: 'o12', number: 12, service: 'dine-in' as const, table: { id: 't1', name: 'Table 1' }, placedAt: '2026-12-30T06:00:00.000Z', totalPaise: 8000, awaitingPayment: false, lines: [{ name: 'Samosa', size: '', quantity: 2, paise: 4000 }] };

describe('the menu in a cut', () => {
  const coffee = (time: string): number | undefined => orderSale([{ itemId: 'coffee', name: 'Cold coffee', size: '', quantity: 1, note: '' }], menuAt(snapshot(), at(time)), choices)?.totalPaise;

  it('starts and ends a happy hour on time', () => {
    expect([coffee('15:59'), coffee('16:00'), coffee('17:59'), coffee('18:00')]).toEqual([12_000, 9000, 9000, 12_000]);
  });
});

describe('an order from the cart', () => {
  it('comes to what the page and the server make of it, with a combo split the same way', () => {
    const { menu, promos } = snapshot();
    const clock = localClock(at('12:00'), 'Asia/Kolkata');
    const byServer = priceCart(menu, [...cart], clock, 'o1', dealsOnAir(promos, menu, clock));
    const sale = orderSale(cart, menuAt(snapshot(), at('12:00')), choices);
    if (!byServer.ok || !sale) throw new Error('not priced');
    expect(sale.lines.length).toBeGreaterThan(cart.length);
    expect(sale.totalPaise).toBe(byServer.totalPaise);
    expect(sale.lines).toEqual(byServer.lines.map(({ itemId, categoryId, name, nameHi, diet, size, paise, quantity, note, deal }) => ({ itemId, categoryId, name, nameHi, diet, size, paise, quantity, note: note.trim(), ...(deal ? { deal } : {}) })));
    expect(sale.pickupName).toBe('Asha');
    expect(offlineSaleSchema.safeParse({ ...sale, ref: 'KTP-1' }).success).toBe(true);
  });

  it('isn’t made with a dish that can’t be sold, without a table to eat at, or empty', () => {
    const menu = menuAt(snapshot(), at('12:00'));
    expect(orderSale([{ ...cart[0], itemId: 'gone' }], menu, choices)).toBeNull();
    expect(orderSale(cart, menu, { ...choices, service: 'dine-in', tableId: 'none' })).toBeNull();
    expect(orderSale([], menu, choices)).toBeNull();
    expect(orderSale(cart, menu, { ...choices, service: 'dine-in', tableId: 't2' })).toMatchObject({ table: { id: 't2', name: 'Table 2' }, pickupName: '' });
  });
});

describe('what is still to pay', () => {
  const atTable = order('a', { service: 'dine-in', table: { id: 't1', name: 'Table 1' }, pickupName: '' });
  const numbers = (from: ReturnType<typeof tabsHere>): unknown => from.map(({ title, orders, totalPaise }) => [title, orders.map(({ number, ref }) => ref ?? number), totalPaise]);

  it('puts a table’s rounds together, from before the cut and from here, without the cancelled ones', () => {
    const sales = [kept(atTable), kept(order('b')), kept(order('c', { cancelled: true }))];
    expect(numbers(tabsHere(snapshot({ unpaid: [unpaid] }), sales))).toEqual([['Table 1', [12, 'KTP-1'], 20_000], ['Order KTP-1', ['KTP-1'], 12_000]]);
  });

  it('leaves out what a payment here covers, also when it needs a look or has just gone', () => {
    const states: readonly KeptSale['state'][] = [{ kind: 'waiting' }, { kind: 'look', message: 'No.', refusal: null }, { kind: 'sent', number: 3, untold: [], sentAt: OUR_NOON }];
    for (const state of states) {
      const sales = [kept(atTable), kept(payment('k', [{ orderId: 'o12' }, { secret: secret('a') }]), { state })];
      expect(tabsHere(snapshot({ unpaid: [unpaid] }), sales)).toEqual([]);
    }
  });

  it('leaves out an order sent from here when a payment names it by our id', () => {
    const sent = kept(atTable, { serverId: 'o47', state: { kind: 'sent', number: 47, untold: [], sentAt: '2026-12-30T06:35:00.000Z' } });
    expect(tabsHere(snapshot(), [sent, kept(payment('k', [{ orderId: 'o47' }]))])).toEqual([]);
  });

  it('shows an order once when it has just been sent, before and after the snapshot has it', () => {
    const sent = kept(atTable, { serverId: 'o47', state: { kind: 'sent', number: 47, untold: [], sentAt: '2026-12-30T06:35:00.000Z' } });
    const listed = { ...unpaid, orderId: 'o47', number: 47, totalPaise: 12_000 };
    expect(numbers(tabsHere(snapshot(), [sent]))).toEqual([['Table 1', ['KTP-1'], 12_000]]);
    expect(numbers(tabsHere(snapshot({ savedAt: '2026-12-30T06:36:00.000Z', unpaid: [listed] }), [sent]))).toEqual([['Table 1', [47], 12_000]]);
    // Paid on another device since.
    expect(tabsHere(snapshot({ savedAt: '2026-12-30T06:36:00.000Z' }), [sent])).toEqual([]);
    // Its payment still waits here, and names it by its secret.
    expect(tabsHere(snapshot({ savedAt: '2026-12-30T06:36:00.000Z', unpaid: [listed] }), [sent, kept(payment('k', [{ secret: secret('a') }]))])).toEqual([]);
  });
});

describe('a payment and its paper', () => {
  const [tab] = tabsHere(snapshot({ unpaid: [{ ...unpaid, awaitingPayment: true }] }), [kept(order('a', { service: 'dine-in', table: { id: 't1', name: 'Table 1' }, pickupName: '' }))]);
  const request = { key: 'k', orderIds: tab.orders.map(({ orderId }) => orderId), leftOutIds: [], seenTotalPaise: 20_000, discount: { kind: 'percent' as const, value: 10, reason: 'Regular' }, payments: [{ method: 'cash' as const, paise: 10_000 }, { method: 'upi' as const, paise: 8_000 }] };
  const sale = paymentSale(request, tab.orders, new Date(OUR_NOON));
  const sales = [kept(order('a', { service: 'dine-in', table: { id: 't1', name: 'Table 1' }, pickupName: '' })), kept(sale)];

  it('names each order the way we know it, and asks about the kitchen only for a Pay first order', () => {
    expect(sale).toMatchObject({ orders: [{ orderId: 'o12' }, { secret: secret('a') }], told: false });
    expect(paymentSale({ ...request, orderIds: [secret('a')] }, tab.orders, new Date(OUR_NOON)).told).toBe(true);
    expect(offlineSaleSchema.safeParse({ ...sale, ref: 'KTP-2' }).success).toBe(true);
  });

  it('prints the amount to pay and the bill with everything on it', () => {
    const here = snapshot({ unpaid: [{ ...unpaid, awaitingPayment: true }] });
    expect(amountSlip(here, tab.orders, new Date(OUR_NOON))).toMatchObject({ number: null, table: 'Table 1', orderNumbers: [12], orderRefs: ['KTP-1'], totalPaise: 20_000 });
    const bill = kept(sale).sale;
    if (bill.kind !== 'payment') throw new Error('not a payment');
    const slip = paidSlip(here, sales, bill);
    expect(slip).toMatchObject({ slip: 'KTP-2', subtotalPaise: 20_000, totalPaise: 18_000, discount: { paise: 2000, percent: 10 }, orderRefs: ['KTP-1'] });
    expect(slip && billRows(slip)).toContainEqual({ kind: 'pair', left: 'Paid, UPI', right: '₹80' });
    expect(paidSlip(snapshot(), sales, bill)).toBeNull();
  });

  it('prints an order’s ticket with its notes, and one for a Pay first order that is now paid', () => {
    const here = snapshot({ unpaid: [{ ...unpaid, awaitingPayment: true, lines: [...unpaid.lines, { name: 'Vada', size: '', quantity: 1, paise: 0 }] }] });
    const [own] = ticketsOf(here, sales, sales[0]);
    expect(own.ticket).toMatchObject({ ref: 'KTP-1', table: 'Table 1' });
    expect(ticketRows(own.ticket, own.lines)).toEqual(expect.arrayContaining([{ kind: 'dish', quantity: 1, name: 'Cold coffee', under: '' }, { kind: 'note', text: 'No ice' }]));
    const paidFirst = ticketsOf(here, sales, sales[1]);
    expect(paidFirst.map(({ ticket }) => ticket.number)).toEqual([12]);
    expect(ticketRows(paidFirst[0].ticket, paidFirst[0].lines).filter(({ kind }) => kind === 'dish')).toHaveLength(2);
  });
});
