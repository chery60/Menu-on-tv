import { isLoose, paymentsBehind, type KeptSale, type SaleDraft, type Sales, type Sending, type SlipHere, type useSnapshot } from '../../offline';
import type { BillSlip } from '../../print/slip';
import { METHOD_NAMES } from '../../bill';
import { rupees } from '../guest/cart';
import { dishText, orderName, orderNames } from '../order-name';

/** What a device that sells without internet says, and what it asks for (MT-115). Pure. */

const sales = (count: number): string => (count === 1 ? '1 sale' : `${count} sales`);
/** "₹200 by cash and ₹140 by UPI". */
const listed = (parts: readonly string[]): string => (parts.length < 2 ? parts.join('') : `${parts.slice(0, -1).join(', ')} and ${parts.at(-1)}`);

export interface BannerFacts {
  readonly online: boolean | null;
  readonly sending: Sending;
  readonly sales: Pick<Sales, 'all' | 'waiting' | 'needsLook' | 'paying' | 'elsewhere' | 'unreadable'>;
  /** Without the menu we don't know whose the sales here are. It comes a moment after signing in. */
  readonly hasMenu: boolean;
  /** What arrived was shown for long enough. */
  readonly arrivedSeen: boolean;
  /** A shared counter, where people tap their name instead of signing in (MT-118). */
  readonly isCounter?: boolean;
}

/** One that was stopped has no names any more: someone signs in there. */
export const isCounterHere = (snapshot: ReturnType<typeof useSnapshot>): boolean => (snapshot?.counter?.people.length ?? 0) > 0;
export const signInStep = (isCounter: boolean): string => (isCounter ? 'Tap your name' : 'Sign in');

export type Banner =
  | { readonly kind: 'cut' }
  | { readonly kind: 'sign-in' | 'look' | 'untold' | 'sending' | 'waiting' | 'sent' | 'elsewhere'; readonly text: string };

/** Orders that reached us too late to ring in the kitchen, and nobody said they were told: did the guest get the food? */
export const untoldOf = (all: Sales['all']): readonly { readonly id: string; readonly numbers: readonly number[] }[] =>
  all.flatMap(({ id, state }) => (state.kind === 'sent' && state.untold.length > 0 ? [{ id, numbers: state.untold }] : []));

export const untoldText = (numbers: readonly number[]): string => (numbers.length === 1 ? `Check that order ${numbers[0]} got its food.` : `Check that orders ${listed(numbers.map(String))} got their food.`);

/** Payments this device has no room to keep. */
export const unkeptOf = (paying: Sales['paying'], { unkept }: Sending): Sales['paying'] => paying.filter(({ id }) => unkept.includes(id));

/** The one thing to say about sales on this device, what stops the counter first. Null when there is nothing. */
export function bannerOf({ online, sending, sales: { all, waiting, needsLook, paying, elsewhere, unreadable }, hasMenu, arrivedSeen, isCounter = false }: BannerFacts): Banner | null {
  if (online === false) return { kind: 'cut' };
  const unkept = unkeptOf(paying, sending).length;
  if (sending.isSignedOut && waiting.length + unkept > 0) return { kind: 'sign-in', text: `${signInStep(isCounter)} to send ${sales(waiting.length + unkept)}.` };
  const looks = needsLook.length + unreadable.length + unkept;
  if (looks > 0) return { kind: 'look', text: `${sales(looks)} ${looks === 1 ? 'needs' : 'need'} a look.` };
  const untold = untoldOf(all).flatMap(({ numbers }) => numbers);
  if (untold.length > 0) return { kind: 'untold', text: untoldText(untold) };
  if (sending.isSending && sending.total > 0) return { kind: 'sending', text: `Sending ${sales(sending.total)}.` };
  // Not for the first moments: we don't know yet whether they can go.
  const held = waiting.filter(({ sale }) => sending.isNotAllowed || sending.notAllowed.includes(sale.kind)).length;
  if (online && held > 0) return { kind: 'waiting', text: `${sales(held)} ${held === 1 ? 'waits' : 'wait'} until someone who takes orders and payments is here.` };
  if (online && waiting.length > 0) return { kind: 'waiting', text: `${sales(waiting.length)} still to send. We’ll keep trying.` };
  if (sending.arrived.length > 0 && !arrivedSeen) return { kind: 'sent', text: `${sales(sending.arrived.length)} sent.` };
  if (hasMenu && elsewhere > 0) return { kind: 'elsewhere', text: `${sales(elsewhere)} on this device ${elsewhere === 1 ? 'is' : 'are'} another restaurant’s. Sign in to it here to send ${elsewhere === 1 ? 'it' : 'them'}.` };
  return null;
}

/** Everything here that isn't recorded with us yet, whoever's it is. */
export const unsentCount = ({ waiting, needsLook, paying, elsewhere, unreadable }: Pick<Sales, 'waiting' | 'needsLook' | 'paying' | 'elsewhere' | 'unreadable'>): number => waiting.length + needsLook.length + paying.length + elsewhere + unreadable.length;

export const unsentText = (count: number): string => `${sales(count)} on this device ${count === 1 ? 'isn’t' : 'aren’t'} sent yet.`;
export const stayText = (count: number): string => `${count === 1 ? 'It stays' : 'They stay'} on this device until someone from the same restaurant signs in here again. Until then ${count === 1 ? 'it isn’t' : 'they aren’t'} in your orders or takings.`;
export const savedText = (count: number, waitsFor: string): string => `${sales(count)} saved on this device, waiting for ${waitsFor}.`;

/** We have this order with other dishes: what is missing goes on that one, so this one is never cooked or paid for. */
export const isOnOther = ({ state }: KeptSale): boolean => state.kind === 'look' && state.refusal?.kind === 'other-dishes';

/** The kitchen hasn't heard of this food: nobody said so, and it isn't with us, so no display rings for it. */
export const asksKitchen = (kept: KeptSale): boolean => kept.state.kind !== 'sent' && !isOnOther(kept) && !kept.sale.told && !(kept.sale.kind === 'order' && kept.sale.cancelled);

/** Without a ticket or a word it isn't cooked, so what waits longest comes first. */
export const kitchenQueue = (all: Sales['all']): readonly KeptSale[] => all.filter(asksKitchen);

/** A mistake can be taken back while nobody paid for it and it never left this device. `unpaid`: the ids of what is still to pay. */
export const canCancel = ({ id, sale, tried, state }: KeptSale, unpaid: readonly string[]): boolean => sale.kind === 'order' && !sale.cancelled && !tried && state.kind === 'waiting' && unpaid.includes(id);

/** A failed save has to be believed, and the order or money is still in someone's hands. */
export const unsavedText = (message: string): string => `${message} Write it on paper, or use another device.`;

/** "1:20 pm", with the day when it wasn't today. */
export function timeOf(at: string, timeZone: string, now: Date): string {
  const text = (when: Date, options: Intl.DateTimeFormatOptions): string => new Intl.DateTimeFormat('en-IN', { timeZone, ...options }).format(when);
  const day = (when: Date): string => text(when, { day: 'numeric', month: 'short' });
  const time = text(new Date(at), { hour: 'numeric', minute: '2-digit', hour12: true });
  return day(new Date(at)) === day(now) ? time : `${time} on ${day(new Date(at))}`;
}

/** What to call where it goes: "Table 2", or "Takeaway, Asha". */
export const whereOf = (sale: KeptSale['sale']): string => (sale.kind === 'payment' ? '' : (sale.table?.name ?? ['Takeaway', sale.pickupName].filter(Boolean).join(', ')));

const paidPaise = (sale: KeptSale['sale']): number => (sale.kind === 'order' ? sale.totalPaise : sale.payments.reduce((sum, { paise }) => sum + paise, 0));
export const amountOf = (sale: KeptSale['sale']): string => rupees(paidPaise(sale));

const waysOf = (sale: Pick<Extract<KeptSale['sale'], { kind: 'payment' }>, 'payments'>): string => {
  const [first, ...more] = sale.payments;
  const way = ({ method }: { readonly method: keyof typeof METHOD_NAMES }): string => (method === 'upi' ? 'UPI' : METHOD_NAMES[method].toLowerCase());
  if (!first) return 'no money';
  return more.length === 0 ? `${rupees(first.paise)} by ${way(first)}` : listed(sale.payments.map((entry) => `${rupees(entry.paise)} by ${way(entry)}`));
};

export interface Look {
  /** What happened. */
  readonly title: string;
  /** What this device has. `time` is when, in words. */
  readonly took: string;
  /** What was typed, to compare with the order we have. */
  readonly dishes?: readonly string[];
  readonly next: string;
  /** The one step to offer. A link needs the internet. Null when nothing here can help. */
  readonly step: { readonly label: string; readonly href: string } | { readonly label: string; readonly href: null } | null;
  /** Asked before it is put away. */
  readonly sortOut: string;
}

const TRY_AGAIN = { label: 'Try again', href: null } as const;
const ORDERS = '/studio/orders';

/** "10%" or "₹50". */
function discountText(sale: KeptSale['sale']): string {
  const discount = sale.kind === 'payment' ? sale.discount : null;
  if (!discount) return 'something';
  return discount.kind === 'percent' ? `${discount.value}%` : rupees(discount.value);
}

/** What to say about a sale we couldn't record, and the one step that helps (the PRD's table). */
export function lookOf({ sale, state, takenBy }: KeptSale, time: string, isOwner = false, isOrderGone = false): Look | null {
  if (state.kind !== 'look') return null;
  const isPayment = sale.kind === 'payment';
  const amount = amountOf(sale);
  const took = isPayment ? `This device took ${waysOf(sale)} at ${time}${isLoose(sale.ref) ? '' : `, slip ${sale.ref}`}.` : `Order ${sale.ref}, ${whereOf(sale)}, ${amount}, taken at ${time}.`;
  const sortOut = isPayment ? `This ${amount} won’t be in the takings, and it goes from this device.` : `Order ${sale.ref} won’t be in your orders, and it goes from this device.`;
  const base = { title: state.message, took, sortOut };
  if (state.isStopped) {
    const off = isPayment && sale.discount ? ` ${discountText(sale)} came off.` : '';
    const next = isOwner ? 'Check it with whoever sold it. Allow it and it goes in as it was taken.' : 'An owner or a manager has to be here to check it and allow it.';
    return { ...base, title: 'It was made on a counter that an owner has stopped.', took: `${took}${off}`, next, step: isOwner ? { label: isPayment ? 'Allow this payment' : 'Allow this order', href: null } : null };
  }
  switch (state.refusal?.kind) {
    case 'paid':
      return {
        ...base,
        next: 'If the guest paid twice, give the money back. If part of the table is still unpaid, take it in Orders.',
        step: state.refusal.billId ? { label: `Open bill ${state.refusal.billNumber ?? ''}`.trim(), href: `/studio/bills/${state.refusal.billId}` } : { label: 'Open Orders', href: ORDERS },
      };
    case 'amount':
      return { ...base, title: `${state.message} You took ${amount}.`, next: 'Take the payment in Orders at the new amount, and settle the difference with the guest.', step: { label: 'Open Orders', href: ORDERS } };
    case 'cancelled':
      return { ...base, title: `Order ${state.refusal.orderNumber} was cancelled. You took ${amount}.`, next: 'Give the money back, or enter a new order if they ate.', step: { label: 'New order', href: `${ORDERS}/new` } };
    case 'discount':
      // An owner's own, refused only because staff were signed in when it was sent.
      if (takenBy === 'owner') {
        const next = isOwner ? 'Whoever was here when it was sent can’t give a discount. You can, so try again now.' : 'An owner or a manager has to be here to send it. Then try again.';
        return { ...base, title: `An owner gave ${discountText(sale)} off.`, next, step: TRY_AGAIN };
      }
      // Trying it again is how an owner allows it (`trySaleAgain`), so the button says so.
      if (isOwner) return { ...base, title: `Staff gave ${discountText(sale)} off.`, next: 'They need an owner’s or a manager’s OK for that. Allow it and the payment goes in as it was taken.', step: { label: 'Allow this discount', href: null } };
      return { ...base, title: 'You can’t give a discount.', next: 'An owner or a manager has to be here to allow it. Or an owner lets everyone give discounts, in Orders setup, and you try again.', step: TRY_AGAIN };
    case 'other-dishes':
      return {
        ...base,
        dishes: sale.kind === 'order' ? sale.lines.map((line) => [dishText(line), line.note && `Note: ${line.note}`].filter(Boolean).join('. ')) : [],
        next: `Look at order ${state.refusal.orderNumber} in Orders, and add what’s missing there.`,
        step: { label: 'Open Orders', href: ORDERS },
      };
    case 'order-first':
      if (isOrderGone) {
        const isOneOfMore = isPayment && sale.orders.length > 1;
        return {
          ...base,
          title: `${isOneOfMore ? 'One of its orders' : 'Its order'} was sorted out here, so this payment can’t be recorded by itself.`,
          next: `To count this money, tell the kitchen the food is already made, then enter ${isOneOfMore ? 'that order in Orders and record the payment for all of them there' : 'the order in Orders and record the payment there'}. Don’t ask the guest to pay again. If they didn’t get the food, give the money back.`,
          step: null,
        };
      }
    // Falls through: sent again after its order, it goes in.
    default:
      return { ...base, title: 'We couldn’t record this.', next: state.message, step: TRY_AGAIN };
  }
}

/** The reference and amount out of a sale this version can't read, for whoever has to find it on paper. */
export function readableOf(text: string): string | null {
  const [, ref] = /"ref":"([A-Z]{3}-\d+)"/.exec(text) ?? [];
  const [, paise] = /"(?:totalPaise|seenTotalPaise)":(\d{1,10})/.exec(text) ?? [];
  return [ref ? `slip ${ref}` : '', paise ? rupees(Number(paise)) : ''].filter(Boolean).join(', ') || null;
}

/** A payment we gave no answer about yet and that this device can't keep: enough to find it by on paper. */
export function unkeptText({ sale }: Sales['paying'][number], { unpaid }: Pick<NonNullable<ReturnType<typeof useSnapshot>>, 'unpaid'>, all: Sales['all']): string {
  const orders = sale.orders.flatMap((order): Parameters<typeof orderNames>[0] => {
    const listed = 'orderId' in order ? unpaid.find(({ orderId }) => orderId === order.orderId) : undefined;
    if (listed) return [listed];
    const sold = all.find(({ id, serverId }) => ('secret' in order ? id === order.secret : serverId === order.orderId));
    return sold ? [{ number: sold.state.kind === 'sent' ? sold.state.number : null, ref: sold.sale.ref }] : [];
  });
  return `We don’t know if this payment reached us: ${waysOf(sale)}${orders.length > 0 ? ` for ${orderNames(orders).replace(/^O/, 'o')}` : ''}.`;
}

/** Taken on this device and still to be recorded. One that waits for someone's OK goes in as it was taken; any other refused payment may have to be taken again. */
const isTaken = ({ sale, state }: KeptSale): boolean => sale.kind === 'payment' && (state.kind === 'waiting' || (state.kind === 'look' && state.refusal?.kind === 'discount'));

/** In place of a slip, while a page still waits for the answer to a payment. */
export const BEING_PAID = 'being-paid';
/** "paid here, KTP-2", inside a sentence. */
export const paidText = (slip: string): string => (slip === BEING_PAID ? 'being paid here' : `paid here, ${slip}`);
/** The same by itself. */
export const paidLabel = (slip: string): string => paidText(slip).replace(/^./, (first) => first.toUpperCase());

/** An order's slip, and when its payment left this device by our clock. Null while it hasn't. */
interface PaidHere {
  readonly slip: string;
  readonly leftAt: number | null;
}
/** By our id for the order. */
export type PaidOrders = ReadonlyMap<string, PaidHere>;

/** Undefined: refused, so it may have to be taken again. */
const leftAtOf = (kept: KeptSale): number | null | undefined => (isTaken(kept) ? null : kept.state.kind === 'sent' ? Date.parse(kept.state.sentAt) : undefined);

/**
 * The orders this device took the money for or is taking it for, for a page that lists orders as we had them at `readAt`. A payment that was
 * sent counts until the page has orders read after that: before it they may say "Not paid". `before`: what this gave the
 * page last time. `forgottenAt`: a payment that isn't here any more had left by then, as `forgetSent` has it. Every time
 * here is ours, never the device's.
 */
export function paidHere({ all, paying, recorded }: Pick<Sales, 'all' | 'paying' | 'recorded'>, readAt: number, before: PaidOrders = new Map(), forgottenAt = 0): PaidOrders {
  const ourId = (secret: string): string | undefined => {
    const kept = all.find(({ id }) => id === secret);
    if (kept?.state.kind === 'look' && kept.state.refusal?.kind === 'other-dishes') return kept.state.refusal.orderId;
    return kept?.serverId;
  };
  const known = [...before].flatMap(([id, { slip, leftAt }]): [string, PaidHere][] => {
    // Without an answer yet, and not noted any more: it was refused, or it is among the others below.
    if (slip === BEING_PAID && leftAt === null) return [];
    const kept = all.find(({ sale }) => sale.kind === 'payment' && sale.ref === slip);
    const left = kept ? leftAtOf(kept) : (leftAt ?? Math.max(forgottenAt, readAt + 1));
    return left === undefined ? [] : [[id, { slip, leftAt: left }]];
  });
  const each = (sale: SaleDraft, paid: PaidHere): [string, PaidHere][] =>
    sale.kind === 'payment' ? sale.orders.flatMap((order) => ('orderId' in order ? order.orderId : (ourId(order.secret) ?? []))).map((id) => [id, paid]) : [];
  const noted = [...recorded, ...paying].flatMap(({ sale, recordedAt }) => each(sale, { slip: BEING_PAID, leftAt: recordedAt ? Date.parse(recordedAt) : null }));
  const here = all.flatMap((kept) => {
    const leftAt = leftAtOf(kept);
    return leftAt === undefined ? [] : each(kept.sale, { slip: isLoose(kept.sale.ref) ? BEING_PAID : kept.sale.ref, leftAt });
  });
  return new Map([...known, ...noted, ...here].filter(([, { leftAt }]) => leftAt === null || readAt < leftAt));
}

/** "Order 31 is paid here, slip KTP-2." or "Order 31 is being paid here." for each of these that is. Empty when none is. */
export const paidHereText = (orders: readonly { readonly orderId: string; readonly number: number; readonly offline?: { readonly ref: string } }[], slips: ReadonlyMap<string, string>): string =>
  orders
    .flatMap(({ orderId, number, offline }) => {
      const slip = slips.get(orderId);
      return slip ? [`${orderName({ number, ref: offline?.ref })} is ${slip === BEING_PAID ? 'being paid here' : `paid here, slip ${slip}`}.`] : [];
    })
    .join(' ');

/** What was already taken for an order that needs a look, while that payment waits behind it. Null when nothing was. */
export function paidFor(id: string, sales: Parameters<typeof paymentsBehind>[1]): string | null {
  const texts = paymentsBehind(id, sales).flatMap(({ sale }) => {
    if (sale.kind !== 'payment') return [];
    const others = sale.orders.length - 1;
    return [`Already taken for it${others > 0 ? ` and ${others} more ${others === 1 ? 'order' : 'orders'}` : ''}: ${waysOf(sale)}, slip ${sale.ref}. It waits here too, so don’t take it again.`];
  });
  return texts.join(' ') || null;
}

/** Asked with "It’s sorted out" on an order: what a payment behind it loses. Empty when none waits. */
export const waitsText = (id: string, sales: Parameters<typeof paymentsBehind>[1]): string =>
  paymentsBehind(id, sales).map(({ sale }) => ` A payment of ${amountOf(sale)}, slip ${sale.ref}, waits for it and can’t be recorded without it.`).join('');

/** An order this payment names isn’t here any more. One we have stays as long as a payment names it, so an owner sorted this one out. */
export const isOrderGone = ({ sale }: KeptSale, { all, unreadable }: Pick<Sales, 'all' | 'unreadable'>): boolean =>
  sale.kind === 'payment' && sale.orders.some((order) => 'secret' in order && ![...all, ...unreadable].some(({ id }) => id === order.secret));

/** The orders of ours that a card here sends staff to, to add what is missing. */
export const toCorrect = (all: Sales['all']): ReadonlySet<string> => new Set(all.flatMap(({ state }) => (state.kind === 'look' && state.refusal?.kind === 'other-dishes' ? [state.refusal.orderId] : [])));

/** With the reference of orders sold without internet that we have by now: the kitchen's ticket has it. */
export function withRefs(slip: SlipHere, { unpaid }: Pick<NonNullable<ReturnType<typeof useSnapshot>>, 'unpaid'>, all: Sales['all']): BillSlip {
  const refs = unpaid.flatMap(({ orderId, secretHash, number, ref }) => {
    const found = ref ?? all.find(({ sale, serverId, secretHash: own }) => sale.kind === 'order' && (serverId === orderId || own === secretHash))?.sale.ref;
    return found ? [[number, found] as const] : [];
  });
  return { ...slip, refByNumber: Object.fromEntries(refs) };
}
