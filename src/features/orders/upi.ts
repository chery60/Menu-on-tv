import { z } from 'zod';
import { typedText } from '@/lib/clean-text';
import { orderName, orderNames } from './components/order-name';
import { businessDay } from './day';

/** Paying straight to the owner's own UPI ID (MT-93). Pure, and safe to import in the browser. The money never passes through us, so nothing here can say it arrived. */

/** Long enough for any bank's ID and for the restaurant's own name; much longer and the QR code gets too fine for a receipt printer. */
export const UPI_LIMITS = { id: 100, name: 60, note: 60 } as const;

/** Whoever can sign in can change where the money goes, so not while a hosted site shows sign-in codes to anyone. */
export const UPI_LOCKED = 'You can add a UPI ID once sign-in codes are sent to you instead of shown on the screen.';

const ID = /^[A-Za-z0-9._-]+@[A-Za-z0-9]+$/;
const isEmail = (typed: string): boolean => /^\S+@\S+\.\S+$/.test(typed);

export const upiSchema = z.object({
  id: z
    .string()
    .trim()
    .max(UPI_LIMITS.id, { error: `Keep the UPI ID to ${UPI_LIMITS.id} characters.` })
    .refine((typed) => !isEmail(typed), { error: 'That’s an email address. A UPI ID looks like name@bank.', abort: true })
    .regex(ID, { error: 'A UPI ID looks like name@bank. Copy it from the UPI QR on your counter or your UPI business app.' }),
  /** Who guests see they are paying. */
  name: typedText()
    .trim()
    .min(1, { error: 'Type the name guests see when they pay.' })
    .max(UPI_LIMITS.name, { error: `Keep the name to ${UPI_LIMITS.name} characters.` }),
});
export type Upi = z.infer<typeof upiSchema>;

/** `link` opens the guest's UPI app when it is tapped, `qr` when it is scanned. */
const MODES = { link: '04', qr: '01' } as const;

export interface UpiOrder {
  /** Null while the order is only on the device that took it without internet. Then `ref` is what its paper says. */
  readonly number: number | null;
  readonly ref?: string | null;
  readonly placedAt: string;
}

export interface UpiPayment {
  readonly upi: Upi;
  /** The orders this pays for, in any order. */
  readonly orders: readonly UpiOrder[];
  readonly table: string | null;
  readonly timeZone: string;
  /** What is due this way: after any discount, and only the UPI part of a mix. */
  readonly paise: number;
  readonly mode: keyof typeof MODES;
}

/** Percent-encoded, so a space is %20 and never +. Half an emoji, which can't be encoded, becomes the usual �. */
const encoded = (value: string): string => encodeURIComponent(value.replace(/\p{Surrogate}/gu, '\ufffd'));
const linkOf = (values: Readonly<Record<string, string>>): string =>
  `upi://pay?${Object.entries(values)
    .map(([name, value]) => `${name}=${encoded(value)}`)
    .join('&')}`;

/** Rupees with two decimals and nothing else: "340.00". */
export const upiAmount = (paise: number): string => (paise / 100).toFixed(2);

/** "Order 42", or "Table 4, orders 41, 42". Very many orders are only counted, so the code stays easy to scan. */
function noteFor(orders: readonly UpiOrder[], table: string | null): string {
  if (orders.length === 1) return orderName(orders[0]);
  const place = table ? `${table}, ` : '';
  const named = `${place}${orderNames(orders).replace(/^O/, table ? 'o' : 'O')}`;
  return named.length <= UPI_LIMITS.note ? named : `${place}${orders.length} orders`;
}

/** Opens a UPI app with the exact amount filled in, by NPCI's linking specification 1.6. Null when there is nothing to pay. */
export function upiLink({ upi, orders, table, timeZone, paise, mode }: UpiPayment): string | null {
  const inTurn = [...orders].sort((a, b) => a.placedAt.localeCompare(b.placedAt) || (a.number ?? 0) - (b.number ?? 0));
  const [first] = inTurn;
  if (!first || paise <= 0) return null;
  const reference = first.number === null ? (first.ref ?? '') : `${first.number}-${businessDay(new Date(first.placedAt), timeZone).replaceAll('-', '')}`;
  return linkOf({ pa: upi.id, pn: upi.name, tr: reference, tn: noteFor(inTurn, table), am: upiAmount(paise), cu: 'INR', mode: MODES[mode] });
}

/** For the owner to scan once and see whose account it is. No amount, so nothing has to be paid. */
export const upiCheckLink = ({ id, name }: Upi): string => linkOf({ pa: id, pn: name, mode: MODES.qr });
