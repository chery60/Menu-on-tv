import { z } from 'zod';
import { typedText } from '@/lib/clean-text';
import { recordedBySchema } from './done-by';

/** A bill, the money taken for it and the day's takings (MT-103, MT-113). Pure, and safe to import in the browser. */

export const BILL_LIMITS = { address: 160, phone: 20, footer: 80, reason: 60 } as const;

/** The most one payment or refund can be: `bill_payments.paise` is an INTEGER. No order or bill may come to more. */
export const MOST_PAISE = 2_147_483_647;

export const PAY_METHODS = ['cash', 'upi', 'card'] as const;
export type PayMethod = (typeof PAY_METHODS)[number];
export const METHOD_NAMES: Readonly<Record<PayMethod, string>> = { cash: 'Cash', upi: 'UPI', card: 'Card' };

/** Where an order came from. `counter`: staff took it for a guest (MT-111). */
export const SOURCES = ['table', 'reception', 'kiosk', 'counter'] as const;
export type OrderSource = (typeof SOURCES)[number];

const id = z.string().min(1).max(64);
const paise = z.number().int().min(0);
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

/** What an order or a payment made without internet is called on its paper: three letters for the device and a number, like KTP-2 (MT-115). For people: nothing is looked up by it. */
export const slipRefSchema = z.string().regex(/^[A-Z]{3}-[1-9]\d{0,6}$/);

/** What the owner puts on every bill. */
export const billDetailsSchema = z.object({
  address: z.string().trim().max(BILL_LIMITS.address, { error: `Keep the address to ${BILL_LIMITS.address} characters.` }),
  phone: z.string().trim().max(BILL_LIMITS.phone, { error: `Keep the phone number to ${BILL_LIMITS.phone} characters.` }),
  footer: z.string().trim().max(BILL_LIMITS.footer, { error: `Keep the last line to ${BILL_LIMITS.footer} characters.` }),
});
export type BillDetails = z.infer<typeof billDetailsSchema>;
export const NO_DETAILS: BillDetails = { address: '', phone: '', footer: '' };

export const billLineSchema = z.object({
  name: z.string(),
  size: z.string(),
  quantity: z.number().int().min(1),
  /** For one, with any deal. */
  paise,
  deal: z.object({ name: z.string(), menuPaise: paise }).optional(),
  /** The dish and its category as they were when it was ordered, for sales reports. Bills from before 2027 don't have them (MT-117). */
  itemId: id.optional(),
  categoryId: id.optional(),
  categoryName: z.string().optional(),
});
export type BillLine = z.infer<typeof billLineSchema>;

export const billSchema = z.object({
  id,
  restaurantId: id,
  number: z.number().int().positive(),
  businessDay: day,
  createdAt: z.string(),
  /** As it was that day, so an old bill never changes. */
  restaurant: billDetailsSchema.extend({ name: z.string() }),
  table: z.string().nullable(),
  /** The orders it was made from. They are deleted after 30 days; their numbers stay here. */
  orderNumbers: z.array(z.number().int().positive()).min(1),
  /** Where each order came from, when it was placed, and its share of the total after any discount: the shares add up to it. Bills from before 2027 don't have it (MT-117). */
  orders: z.array(z.object({ number: z.number().int().positive(), source: z.enum(SOURCES), placedAt: z.string(), paidPaise: paise })).optional(),
  lines: z.array(billLineSchema).min(1),
  subtotalPaise: paise,
  discount: z.object({ paise, percent: z.number().nullable(), reason: z.string(), by: recordedBySchema }).nullable(),
  totalPaise: paise,
  /** The payment was taken without internet: the reference on the paper the guest got. */
  slip: slipRefSchema.optional(),
  /** When that payment reached us: `createdAt` is when the device says it was taken. */
  receivedAt: z.string().optional(),
  /** One of its orders was sold without internet with a name or price that wasn't the menu's when it reached us, or a deal that wasn't on when it was sold. */
  pricesDiffer: z.boolean().optional(),
  /** Who said it may be recorded: its discount was given in a cut by someone who may not, or it came from a counter that had been stopped (MT-118). */
  allowedBy: recordedBySchema,
});
export type Bill = z.infer<typeof billSchema>;

export const billPaymentSchema = z.object({
  id,
  restaurantId: id,
  billId: id,
  kind: z.enum(['payment', 'refund']),
  method: z.enum(PAY_METHODS),
  paise: z.number().int().positive(),
  businessDay: day,
  /** One per payment or refund, so sending it twice records it once. */
  key: z.string().min(1).max(80),
  at: z.string(),
  /** Who took the money, or gave it back. */
  by: recordedBySchema,
});
export type BillPayment = z.infer<typeof billPaymentSchema>;

export const discountSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('percent'), value: z.number().positive().max(100, { error: 'Use up to 100%.' }), reason: reasonSchema() }),
  z.object({ kind: z.literal('amount'), value: z.number().int().positive(), reason: reasonSchema() }),
]);
export type Discount = z.infer<typeof discountSchema>;

function reasonSchema() {
  return typedText().trim().min(1, { error: 'Say what the discount is for.' }).max(BILL_LIMITS.reason, { error: `Keep the reason to ${BILL_LIMITS.reason} characters.` });
}

const RUPEE = 100;

/** The discount in paise, never more than the bill. A percentage of whole rupees comes to whole rupees, so cash works out. */
export function discountPaise(discount: Discount | null, subtotalPaise: number): number {
  if (!discount) return 0;
  if (discount.kind === 'amount') return Math.min(discount.value, subtotalPaise);
  const step = subtotalPaise % RUPEE === 0 ? RUPEE : 1;
  return Math.min(Math.round((subtotalPaise * discount.value) / 100 / step) * step, subtotalPaise);
}

/** An amount shared out over parts by their size, to the paise. */
export function shareOut(paiseToShare: number, parts: readonly number[]): readonly number[] {
  const whole = parts.reduce((sum, part) => sum + part, 0);
  if (whole === 0) return parts.map(() => 0);
  const upTo = (count: number): number => Math.round((paiseToShare * parts.slice(0, count).reduce((sum, part) => sum + part, 0)) / whole);
  return parts.map((_, index) => upTo(index + 1) - upTo(index));
}

export interface Takings {
  /** Money in less money back, by how it moved. */
  readonly byMethod: Readonly<Record<PayMethod, number>>;
  readonly takenPaise: number;
  readonly refundedPaise: number;
  readonly keptPaise: number;
}

export function takingsOf(payments: readonly Pick<BillPayment, 'kind' | 'method' | 'paise'>[]): Takings {
  const sum = (wanted: (payment: Pick<BillPayment, 'kind' | 'method'>) => boolean): number => payments.filter(wanted).reduce((total, payment) => total + payment.paise, 0);
  const kept = (method: PayMethod): number => sum((entry) => entry.method === method && entry.kind === 'payment') - sum((entry) => entry.method === method && entry.kind === 'refund');
  const takenPaise = sum((entry) => entry.kind === 'payment');
  const refundedPaise = sum((entry) => entry.kind === 'refund');
  return { byMethod: { cash: kept('cash'), upi: kept('upi'), card: kept('card') }, takenPaise, refundedPaise, keptPaise: takenPaise - refundedPaise };
}
