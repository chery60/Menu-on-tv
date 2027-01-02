import { describe, expect, it } from 'vitest';
import type { SaleRefusal } from '../../offline-contract';
import type { KeptSale, Sales } from '../../offline';
import { line, order, payment, secret, snapshot } from '../../offline/fixtures';
import { amountSlip, tabsHere } from '../../offline';
import { billRows } from '../../print/slip';
import { hashOf, placeFrom, type Place } from './place';
import { asksKitchen, bannerOf, canCancel, kitchenQueue, lookOf, paidFor, paidHere, readableOf, timeOf, unkeptText, unsentCount, withRefs, type BannerFacts } from './words';

const kept = (sale: ReturnType<typeof order> | ReturnType<typeof payment>, changes: Partial<KeptSale> = {}): KeptSale =>
  ({ id: sale.kind === 'order' ? sale.secret : sale.key, restaurantId: 'r1', sale: { ...sale, ref: 'KTP-2' }, tried: false, state: { kind: 'waiting' }, ...changes }) as KeptSale;
const chai = kept(order('a'));
const paid = kept(payment('p1', [{ orderId: 'o12' }], { payments: [{ method: 'cash', paise: 20_000 }, { method: 'upi', paise: 14_000 }], seenTotalPaise: 34_000 }));
const look = (sale: KeptSale, message: string, refusal: SaleRefusal | null): KeptSale => ({ ...sale, state: { kind: 'look', message, refusal } });
const salesOf = (all: readonly KeptSale[], more: Partial<Sales> = {}): Sales => ({ all, waiting: all.filter(({ state }) => state.kind === 'waiting'), needsLook: all.filter(({ state }) => state.kind === 'look'), paying: [], recorded: [], elsewhere: 0, unreadable: [], ...more });
const arrived = { id: 'x', kind: 'order', ref: 'KTP-1', number: 47 } as const;

describe('the one line on every owner page', () => {
  const facts = (more: Partial<BannerFacts>): BannerFacts => ({ online: true, sending: { isSending: false, total: 0, arrived: [], isSignedOut: false, isNotAllowed: false, notAllowed: [], unkept: [] }, sales: salesOf([]), hasMenu: true, arrivedSeen: false, ...more });
  const sending = { isSending: true, total: 3, arrived: [arrived], isSignedOut: false, isNotAllowed: false, notAllowed: [], unkept: [] };
  const untold = kept(order('b'), { state: { kind: 'sent', number: 47, untold: [47], sentAt: '' } });

  it('puts what stops the counter first, and says nothing when there is nothing', () => {
    const all = salesOf([chai, look(paid, 'No.', null), untold], { elsewhere: 2 });
    expect(bannerOf(facts({ online: false, sending: { ...sending, isSignedOut: true }, sales: all }))).toEqual({ kind: 'cut' });
    expect(bannerOf(facts({ sending: { ...sending, isSignedOut: true }, sales: all }))).toEqual({ kind: 'sign-in', text: 'Sign in to send 1 sale.' });
    expect(bannerOf(facts({ sending, sales: all }))).toEqual({ kind: 'look', text: '1 sale needs a look.' });
    expect(bannerOf(facts({ sending, sales: salesOf([chai, untold]) }))).toEqual({ kind: 'untold', text: 'Check that order 47 got its food.' });
    expect(bannerOf(facts({ sending, sales: salesOf([chai]) }))).toEqual({ kind: 'sending', text: 'Sending 3 sales.' });
    expect(bannerOf(facts({ sales: salesOf([chai]) }))).toMatchObject({ kind: 'waiting' });
    expect(bannerOf(facts({ sending: { ...sending, isSending: false }, sales: salesOf([], { elsewhere: 2 }) }))).toEqual({ kind: 'sent', text: '1 sale sent.' });
    expect(bannerOf(facts({ sending: { ...sending, isSending: false }, arrivedSeen: true }))).toBeNull();
    expect(bannerOf(facts({}))).toBeNull();
  });

  it('counts sales it can’t read among those that need a look, and names no other restaurant', () => {
    expect(bannerOf(facts({ sales: salesOf([], { unreadable: [{ id: 'z', text: '{' }] }) }))).toEqual({ kind: 'look', text: '1 sale needs a look.' });
    expect(bannerOf(facts({ sales: salesOf([], { elsewhere: 2 }) }))).toMatchObject({ kind: 'elsewhere', text: expect.stringContaining('2 sales on this device are another restaurant’s') });
    // Just signed in: they may well be this one's.
    expect(bannerOf(facts({ hasMenu: false, sales: salesOf([], { elsewhere: 2 }) }))).toBeNull();
  });

  it('says "Tap your name" at a shared counter, and who a sale waits for when this person doesn’t sell', () => {
    expect(bannerOf(facts({ isCounter: true, sending: { ...sending, isSignedOut: true }, sales: salesOf([chai]) }))).toEqual({ kind: 'sign-in', text: 'Tap your name to send 1 sale.' });
    const says = { kind: 'waiting', text: '1 sale waits until someone who takes orders and payments is here.' };
    expect(bannerOf(facts({ sending: { ...sending, isSending: false, isNotAllowed: true }, sales: salesOf([chai]) }))).toEqual(says);
    expect(bannerOf(facts({ sending: { ...sending, isSending: false, notAllowed: ['payment'] }, sales: salesOf([chai, paid]) }))).toEqual(says);
  });

  it('doesn’t say sales are stuck before it knows whether there is internet', () => {
    expect(bannerOf(facts({ online: null, sales: salesOf([chai]) }))).toBeNull();
  });
});

describe('the kitchen', () => {
  it('is asked about until someone says so or the order is with us, never for a cancelled one', () => {
    const told = kept(order('c', { told: true }));
    const gone = kept(order('d'), { sale: { ...chai.sale, cancelled: true } as KeptSale['sale'] });
    const sent = kept(order('e'), { state: { kind: 'sent', number: 47, untold: [], sentAt: '' } });
    const payFirst = kept(payment('p2', [{ orderId: 'o9' }], { told: false }));
    expect([chai, look(chai, 'No.', null), payFirst].map(asksKitchen)).toEqual([true, true, true]);
    expect([told, gone, sent, paid].map(asksKitchen)).toEqual([false, false, false, false]);
    expect(kitchenQueue([told, chai, payFirst])).toEqual([chai, payFirst]);
  });

  it('offers to cancel only an order nobody paid for and we never tried to send', () => {
    expect(canCancel(chai, [secret('a')])).toBe(true);
    expect(canCancel(chai, [])).toBe(false);
    expect(canCancel({ ...chai, tried: true }, [secret('a')])).toBe(false);
    expect(canCancel(paid, ['p1'])).toBe(false);
  });
});

describe('what a refused sale says', () => {
  const words = (message: string, refusal: SaleRefusal | null) => lookOf(look(paid, message, refusal), '1:20 pm');

  it('says what happened, what was taken and the one step that helps', () => {
    expect(words('Order 12 is already paid, bill 31.', { kind: 'paid', orderNumber: 12, billId: 'b31', billNumber: 31 })).toMatchObject({
      title: 'Order 12 is already paid, bill 31.',
      took: 'This device took ₹200 by cash and ₹140 by UPI at 1:20 pm, slip KTP-2.',
      step: { label: 'Open bill 31', href: '/studio/bills/b31' },
      sortOut: 'This ₹340 won’t be in the takings, and it goes from this device.',
    });
    expect(words('Order 12 is already paid.', { kind: 'paid', orderNumber: 12, billId: null, billNumber: null })?.step).toEqual({ label: 'Open Orders', href: '/studio/orders' });
    expect(words('Order 12 is now ₹280.', { kind: 'amount', orderNumbers: [12], totalPaise: 28_000 })).toMatchObject({ title: 'Order 12 is now ₹280. You took ₹340.', step: { href: '/studio/orders' } });
    expect(words('…', { kind: 'cancelled', orderNumber: 12 })).toMatchObject({ title: 'Order 12 was cancelled. You took ₹340.', step: { href: '/studio/orders/new' } });
    expect(words('…', { kind: 'discount' })).toMatchObject({ title: 'You can’t give a discount.', step: { label: 'Try again', href: null } });
    expect(words('Something else.', null)).toMatchObject({ title: 'We couldn’t record this.', next: 'Something else.', step: { label: 'Try again', href: null } });
  });

  it('asks an owner to allow a discount staff gave', () => {
    const sale = { ...paid.sale, discount: { kind: 'percent' as const, value: 10, reason: 'Regular guest' } } as KeptSale['sale'];
    const kept = { ...look(paid, '…', { kind: 'discount' }), sale };
    expect(lookOf(kept, '1:20 pm', true)).toMatchObject({ title: 'Staff gave 10% off.', step: { label: 'Allow this discount', href: null } });
    expect(lookOf(kept, '1:20 pm')?.title).toBe('You can’t give a discount.');
  });

  it('doesn’t call an owner’s own discount staff’s, whoever is signed in', () => {
    const sale = { ...paid.sale, discount: { kind: 'percent' as const, value: 10, reason: 'Regular guest' } } as KeptSale['sale'];
    const kept = { ...look(paid, '…', { kind: 'discount' }), sale, takenBy: 'owner' as const };
    expect(lookOf(kept, '1:20 pm')).toMatchObject({ title: 'An owner gave 10% off.', next: 'An owner or a manager has to be here to send it. Then try again.', step: { label: 'Try again', href: null } });
    expect(lookOf(kept, '1:20 pm', true)).toMatchObject({ title: 'An owner gave 10% off.', next: 'Whoever was here when it was sent can’t give a discount. You can, so try again now.', step: { label: 'Try again', href: null } });
  });

  it('asks an owner or a manager about a sale from a counter that was stopped, and says what came off', () => {
    const sale = { ...paid.sale, discount: { kind: 'percent' as const, value: 10, reason: 'Regular guest' } } as KeptSale['sale'];
    const kept = { ...paid, sale, state: { kind: 'look' as const, message: '…', refusal: null, isStopped: true as const } };
    expect(lookOf(kept, '1:20 pm')).toMatchObject({ title: 'It was made on a counter that an owner has stopped.', step: null });
    expect(lookOf(kept, '1:20 pm', true)?.took).toMatch(/10% came off\.$/);
    expect(lookOf(kept, '1:20 pm', true)?.step).toEqual({ label: 'Allow this payment', href: null });
  });

  it('shows what an order has that we have with other dishes, and never offers to try it again', () => {
    const words = lookOf(look(kept(order('a', { lines: [line, { ...line, itemId: 'noodles', name: 'Noodles', size: 'Full', note: '' }] })), 'Order 13 was already sent with other dishes. Change it in Orders.', { kind: 'other-dishes', orderId: 'o13', orderNumber: 13 }), '1:20 pm');
    expect(words).toMatchObject({ title: 'Order 13 was already sent with other dishes. Change it in Orders.', took: 'Order KTP-2, Takeaway, Asha, ₹120, taken at 1:20 pm.', dishes: ['1 × Cold coffee. Note: No ice', '1 × Noodles (Full)'], next: 'Look at order 13 in Orders, and add what’s missing there.', step: { label: 'Open Orders', href: '/studio/orders' } });
  });

  it('never has the kitchen told of an order it has with other dishes: it would make the first ones twice', () => {
    expect(asksKitchen(look(chai, 'No.', { kind: 'other-dishes', orderId: 'o13', orderNumber: 13 }))).toBe(false);
    expect(asksKitchen(look(chai, 'No.', null))).toBe(true);
  });

  it('is only for one that was refused', () => {
    expect(lookOf(paid, '1:20 pm')).toBeNull();
  });

  it('finds the slip and the amount in a sale this version can’t read', () => {
    expect(readableOf(JSON.stringify({ sale: { ref: 'KTP-9', totalPaise: 4_500 } }))).toBe('slip KTP-9, ₹45');
    expect(readableOf('{')).toBeNull();
  });
});

it('counts everything that isn’t with us yet before someone signs out', () => {
  expect(unsentCount(salesOf([chai, look(paid, 'No.', null)], { elsewhere: 1, unreadable: [{ id: 'z', text: '' }] }))).toBe(4);
});

it('finds the way on the page for a cut again, and ignores an address someone made up', () => {
  const places: readonly Place[] = [{ at: 'order' }, { at: 'pay', id: 't7' }, { at: 'kept', ref: 'KTP-12', changePaise: 0 }, { at: 'kept', ref: 'KTP-2', changePaise: 6_050 }];
  expect(places.map((place) => placeFrom(hashOf(place)))).toEqual(places);
  expect(['', '#', '#pay=', '#pay=%', '#kept=x', '#kept=KTP-2,'].map(placeFrom)).toEqual([null, null, null, null, null, null]);
});

it('knows what was paid here and not sent yet, so it isn’t taken twice, but not a payment that was refused', () => {
  const own = kept(order('a'), { serverId: 'o47', state: { kind: 'sent', number: 47, untold: [], sentAt: '' } });
  const both = kept(payment('p3', [{ orderId: 'o12' }, { secret: secret('a') }]));
  expect([...paidHere(salesOf([own, both]), 0).keys()]).toEqual(['o12', 'o47']);
  expect(paidHere(salesOf([look(both, 'No.', null)]), 0).size).toBe(0);
});

it('knows an order as paid here too when we have it with other dishes, or the payment only waits for an owner’s OK', () => {
  const other = look(kept(order('a')), 'No.', { kind: 'other-dishes', orderId: 'o13', orderNumber: 13 });
  expect([...paidHere(salesOf([other, kept(payment('p4', [{ secret: secret('a') }]))]), 0)]).toEqual([['o13', { slip: 'KTP-2', leftAt: null }]]);
  expect([...paidHere(salesOf([look(paid, 'No.', { kind: 'discount' })]), 0)]).toEqual([['o12', { slip: 'KTP-2', leftAt: null }]]);
});

it('says on an order that needs a look what was already taken for it, while that waits here', () => {
  const refused = look(kept(order('a')), 'No.', null);
  const alone = kept(payment('p5', [{ secret: secret('a') }]));
  const table = kept(payment('p6', [{ secret: secret('a') }, { orderId: 'o12' }], { payments: [{ method: 'cash', paise: 20_000 }, { method: 'upi', paise: 14_000 }] }));
  expect(paidFor(refused.id, salesOf([refused, alone]))).toBe('Already taken for it: ₹120 by cash, slip KTP-2. It waits here too, so don’t take it again.');
  expect(paidFor(refused.id, salesOf([refused, table]))).toContain('Already taken for it and 1 more order: ₹200 by cash and ₹140 by UPI, slip KTP-2.');
  expect(paidFor(refused.id, salesOf([refused]))).toBeNull();
  // Refused itself, it has its own card.
  expect(paidFor(refused.id, salesOf([refused, look(alone, 'No.', null)]))).toBeNull();
});

it('says the time of a sale in the restaurant’s own zone, with the day when it wasn’t today', () => {
  const now = new Date('2026-12-31T08:00:00Z');
  expect([timeOf('2026-12-31T07:50:00Z', 'Asia/Kolkata', now), timeOf('2026-12-30T07:50:00Z', 'Asia/Kolkata', now)]).toEqual(['1:20 pm', '1:20 pm on 30 Dec']);
});

it('prints the number and the reference of an order whose reply was lost, as the kitchen’s ticket has them', () => {
  const listed = { orderId: 'o47', number: 47, secretHash: 'hash-a', service: 'dine-in' as const, table: { id: 't1', name: 'Table 1' }, placedAt: '2026-12-31T06:00:00.000Z', totalPaise: 3_000, awaitingPayment: false, lines: [{ name: 'Masala chai', size: '', quantity: 1, paise: 3_000 }] };
  const own = kept(order('a'), { secretHash: 'hash-a' });
  const here = snapshot({ unpaid: [listed] });
  const slip = amountSlip(here, tabsHere(here, [own])[0].orders, new Date());
  expect(JSON.stringify(billRows(withRefs(slip, here, [own])))).toContain('Order 47, KTP-2');
  // Sold in a cut on another device, or sent from here and forgotten since.
  const sent = snapshot({ unpaid: [{ ...listed, ref: 'ABC-7' }] });
  expect(JSON.stringify(billRows(withRefs(slip, sent, [])))).toContain('Order 47, ABC-7');
});

describe('a payment without an answer that this device can’t keep', () => {
  const noted = { ...payment('p2', [{ orderId: 'o12' }]), ref: undefined };
  const entry = { id: 'p2', restaurantId: 'r1', takenBy: 'owner' as const, sale: noted };
  const { unpaid } = snapshot({ unpaid: [{ orderId: 'o12', secretHash: '', number: 12, service: 'takeaway', table: null, placedAt: '', totalPaise: 12_000, awaitingPayment: false, lines: [] }] });

  it('says only what we know, and names the order as long as this device does', () => {
    expect(unkeptText(entry, { unpaid }, [])).toBe('We don’t know if this payment reached us: ₹120 by cash for order 12.');
    const sold = kept(order('a'), { serverId: 'o12', state: { kind: 'sent', number: 12, untold: [], sentAt: '' } });
    expect(unkeptText(entry, { unpaid: [] }, [sold])).toBe('We don’t know if this payment reached us: ₹120 by cash for order 12, KTP-2.');
    expect(unkeptText({ ...entry, sale: { ...noted, orders: [{ secret: secret('a') }] } }, { unpaid }, [chai])).toBe('We don’t know if this payment reached us: ₹120 by cash for order KTP-2.');
    expect(unkeptText(entry, { unpaid: [] }, [])).toBe('We don’t know if this payment reached us: ₹120 by cash.');
  });

  it('names no slip once it is refused, as no paper has one', () => {
    const loose = look({ ...paid, sale: { ...payment('p2', [{ orderId: 'o12' }]), ref: 'QRT-4829104' } }, 'Order 12 is already paid, bill 30.', { kind: 'paid', orderNumber: 12, billId: 'b30', billNumber: 30 });
    expect(lookOf(loose, '1:05 pm')).toMatchObject({
      title: 'Order 12 is already paid, bill 30.',
      took: 'This device took ₹120 by cash at 1:05 pm.',
      next: 'If the guest paid twice, give the money back. If part of the table is still unpaid, take it in Orders.',
      step: { label: 'Open bill 30', href: '/studio/bills/b30' },
    });
    const discount = look(loose, 'No.', { kind: 'discount' });
    expect([...paidHere({ all: [discount], paying: [], recorded: [] }, 0)]).toEqual([['o12', { slip: 'being-paid', leftAt: null }]]);
  });

  it('is among the sales someone has to sign in for', () => {
    const facts: BannerFacts = { online: true, sending: { isSending: false, total: 0, arrived: [], isSignedOut: true, isNotAllowed: false, notAllowed: [], unkept: ['p2'] }, sales: salesOf([], { paying: [entry] }), hasMenu: true, arrivedSeen: false };
    expect(bannerOf(facts)).toEqual({ kind: 'sign-in', text: 'Sign in to send 1 sale.' });
    expect(bannerOf({ ...facts, sending: { ...facts.sending, isSignedOut: false } })).toEqual({ kind: 'look', text: '1 sale needs a look.' });
  });
});
