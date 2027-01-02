import { orderNames } from '../components/order-name';
import { METHOD_NAMES, type Bill } from '../bill';
import type { BillPage } from '../billing-contract';
import { rupees } from '../components/guest/cart';
import { where } from '../components/kitchen/board-view';
import type { BoardLine, BoardTicket } from '../contract';
import { sameDishTogether } from '../same-dish';

/** What is on a slip, row by row (MT-114). The page shows a bill from the same rows, so paper and screen can't differ. */

export type SlipSize = 'small' | 'normal' | 'large' | 'huge';

export type SlipRow =
  | { readonly kind: 'rule' }
  /** With `qr`, a QR code of that under the text: draw it with `qrPath`. */
  | { readonly kind: 'text'; readonly text: string; readonly size?: SlipSize; readonly bold?: boolean; readonly qr?: string }
  /** Two ends of one line. */
  | { readonly kind: 'pair'; readonly left: string; readonly right: string; readonly size?: SlipSize; readonly bold?: boolean }
  | { readonly kind: 'dish'; readonly quantity: number; readonly name: string; readonly under: string }
  /** In a box, so a cook can't miss it. */
  | { readonly kind: 'note'; readonly text: string };

export interface BillSlip extends Pick<Bill, 'restaurant' | 'table' | 'orderNumbers' | 'totalPaise'> {
  readonly lines: readonly Bill['lines'][number][];
  /** Null before payment: it has no number and says it isn't a bill. */
  readonly number: number | null;
  readonly at: string;
  readonly timeZone: string;
  readonly subtotalPaise?: number;
  readonly discount?: Bill['discount'];
  readonly payments?: BillPage['payments'];
  /** The payment was taken without internet: the reference on the paper the guest got then. */
  readonly slip?: string;
  /** Orders taken without internet that have no number yet, by their references. */
  readonly orderRefs?: readonly string[];
  /** The reference of those that have a number too, by that number, so the bill matches the kitchen's ticket. */
  readonly refByNumber?: Readonly<Record<number, string>>;
  /** What the QR code on an amount to pay opens (MT-93). A bill never prints one: it's paid. */
  readonly payLink?: string;
}

export const billSlip = ({ bill, payments, timeZone }: BillPage): BillSlip => ({ ...bill, at: bill.createdAt, payments, timeZone });

const MADE_WITHOUT_INTERNET = 'Made without internet. The bill number comes later. Keep this slip to find it.';
const RULE: SlipRow = { kind: 'rule' };
const text = (value: string, more: { readonly size?: SlipSize; readonly bold?: boolean } = {}): SlipRow => ({ kind: 'text', text: value, ...more });
const pair = (left: string, right: string, more: { readonly size?: SlipSize; readonly bold?: boolean } = {}): SlipRow => ({ kind: 'pair', left, right, ...more });

const timeText = (at: string, timeZone: string | undefined, withDay: boolean): string =>
  new Intl.DateTimeFormat('en-IN', { timeZone, ...(withDay ? { day: 'numeric', month: 'short', year: 'numeric' } : {}), hour: 'numeric', minute: '2-digit' }).format(new Date(at));

/** A bill, or the amount to pay. It carries no tax details (D7), so it is never called a tax invoice. */
export function billRows({ restaurant, table, orderNumbers, orderRefs = [], refByNumber = {}, lines, number, at, timeZone, totalPaise, subtotalPaise = totalPaise, discount = null, payments = [], slip, payLink }: BillSlip): readonly SlipRow[] {
  // Paid without internet: the bill gets its number later, so the reference is what finds it.
  const isPaidHere = number === null && slip !== undefined;
  const orders = orderNames([...orderNumbers.map((value) => ({ number: value, ref: refByNumber[value] })), ...orderRefs.map((ref) => ({ number: null, ref }))]);
  const last = isPaidHere ? [restaurant.footer, MADE_WITHOUT_INTERNET] : [number === null ? 'This isn’t a bill. You get one when you pay.' : restaurant.footer];
  return [
    text(restaurant.name, { size: 'large', bold: true }),
    ...[restaurant.address, restaurant.phone].filter(Boolean).map((value) => text(value)),
    RULE,
    pair(isPaidHere ? `Paid, slip ${slip}` : number === null ? 'Amount to pay' : `Bill ${number}`, table ?? 'Takeaway', { bold: true }),
    ...(slip && !isPaidHere ? [text(`Slip ${slip}`, { size: 'small' })] : []),
    text(timeText(at, timeZone, true), { size: 'small' }),
    text(orders, { size: 'small' }),
    RULE,
    ...lines.flatMap((line) => [
      pair(`${line.quantity} × ${line.name}${line.size ? ` (${line.size})` : ''}`, rupees(line.paise * line.quantity)),
      ...(line.deal ? [text(`${line.deal.name}, instead of ${rupees(line.deal.menuPaise * line.quantity)}`, { size: 'small' })] : []),
    ]),
    RULE,
    ...(discount ? [pair('Dishes', rupees(subtotalPaise)), pair(`Discount${discount.percent === null ? '' : ` ${discount.percent}%`}, ${discount.reason}`, rupees(-discount.paise))] : []),
    pair('Total', rupees(totalPaise), { size: 'large', bold: true }),
    ...payments.map((payment) => pair(`${payment.kind === 'refund' ? 'Given back, ' : 'Paid, '}${METHOD_NAMES[payment.method]}`, rupees(payment.kind === 'refund' ? -payment.paise : payment.paise))),
    ...(payLink && number === null && !isPaidHere ? [RULE, { kind: 'text' as const, text: `Scan to pay ${rupees(totalPaise)} by UPI`, bold: true, qr: payLink }] : []),
    ...(last.some(Boolean) ? [RULE, ...last.filter(Boolean).map((value) => text(value))] : []),
  ];
}

/**
 * A kitchen ticket: no price and no guest's name. `added`: these dishes joined an order that is already on paper. One
 * taken without internet has its reference where the number goes, and beside the number once it has one.
 */
export function ticketRows(ticket: BoardTicket, lines: readonly BoardLine[], { added = false, again = false }: { readonly added?: boolean; readonly again?: boolean } = {}): readonly SlipRow[] {
  return [
    ...(ticket.test ? [text('Test order. Don’t make it.', { bold: true })] : []),
    ...(again ? [text('Printed again', { bold: true })] : []),
    ...(added ? [text(`Added to order ${ticket.number}`, { bold: true })] : []),
    pair(ticket.number > 0 ? String(ticket.number) : (ticket.ref ?? ''), where(ticket), { size: 'huge', bold: true }),
    ...(ticket.number > 0 && ticket.ref ? [text(ticket.ref, { size: 'large', bold: true })] : []),
    pair(ticket.covering ? `For ${ticket.station}` : ticket.station, timeText(ticket.queuedAt, undefined, false)),
    RULE,
    ...sameDishTogether(lines).flatMap((line): readonly SlipRow[] => [
      { kind: 'dish', quantity: line.quantity, name: `${line.name}${line.size ? ` (${line.size})` : ''}`, under: line.nameHi },
      ...(line.note ? [{ kind: 'note' as const, text: line.note }] : []),
    ]),
  ];
}

export const testRows = (name: string): readonly SlipRow[] => [text(name, { size: 'large', bold: true }), RULE, pair('Masala chai', '₹35'), text('मसाला चाय'), RULE, text('If you can read all of this, the printer is ready.')];
