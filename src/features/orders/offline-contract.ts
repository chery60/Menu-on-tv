import { z } from 'zod';
import { MAX_PAISE } from '@/features/menu/money';
import { MENU_LIMITS, menuSchema } from '@/features/menu/schema';
import { PROMO_LIMITS, promoSchema } from '@/features/promos/schema';
import { typedText } from '@/lib/clean-text';
import { billDetailsSchema, billLineSchema, discountSchema, MOST_PAISE, slipRefSchema } from './bill';
import { orderLineSchema, orderSecretSchema, placeOrderSchema, SERVICES, STORED_LINES } from './schema';
import { MOST_ORDERS, payRequestSchema } from './settle';
import { ORDERING_LIMITS } from './setup-contract';

/**
 * Selling without internet (MT-115, ADR-014): what a device keeps, what it sends and what it hears back, inside the
 * usual `{ success, data, error }` envelope. Safe to import in the browser.
 *
 *   GET  /api/studio/offline   OfflineSnapshot, with an ETag: send it back in If-None-Match and an unchanged one is a 304.
 *                              Both carry SERVER_TIME_HEADER. 401 signed out, or with NOBODY_IN a shared counter nobody is in at.
 *                              403 signed in, but not allowed to sell (NOT_ALLOWED): the device keeps everything it has.
 *   HEAD /api/studio/offline   Does our server work? 200 yes, 401 and 403 as for GET, 5xx no. It reads little: a page asks before each refresh.
 *   POST /api/studio/offline   one OfflineSend → SentSale. Orders go before the payments that name them.
 *   DELETE /api/studio/offline May whoever is signed in put a sale under "Needs a look" away? 200 yes, 401 signed out, 403 no.
 *                              The sale itself is only on the device, which asks this first.
 *
 * What a POST answers, and what the device does with the sale:
 *   200           Recorded, now or by an earlier try. Forget it. SERVER_TIME_HEADER: what we list from then on has it.
 *   409           Staff must sort it out. `error` says why, ready to show; `refusal` (SaleRefusal) has the details when there are any.
 *   422           We can't read it, or its lines don't add up. Staff must sort it out.
 *   401           Signed out, or nobody is in at the counter. Keep it, and ask someone to sign in.
 *   403           Whoever is signed in may not send it. Keep it. With the code NOT_ALLOWED their job doesn't do this kind of sale: the
 *                 other kind still goes. Without it, it belongs to another restaurant or came from another site.
 *   429, 503      Too much at once. Send it again after `Retry-After` seconds.
 *   anything else A fault, or no answer. Send it again later.
 */

/** The `code` beside `error` on a 403 for someone's job. A device from before it takes that for another restaurant's, and keeps the sale too. */
export const NOT_ALLOWED = 'not-allowed';
/** The `code` on a 401 from a shared counter that nobody is in at (MT-118). It keeps the unpaid orders and the names, for a cut. Without it: signed out, or the counter was stopped. */
export const NOBODY_IN = 'nobody-in';

/** Our clock when we answered, as an ISO time: on every 200 and 304. The device's clock may be wrong. */
export const SERVER_TIME_HEADER = 'x-server-time';

const id = typedText().min(1).max(64);
/** Each person counts once, so a counter never gets near it. */
const MOST_PICKED = 500;
const paise = z.number().int().min(0);
/** By our clock as the device knows it from SERVER_TIME_HEADER. The server still corrects it by how far `sentAt` is from its own. */
const deviceTime = z.iso.datetime();
const tableSchema = z.object({ id, name: typedText().min(1).max(ORDERING_LIMITS.tableName) });

/** A line as it was sold: with its price, after any deal. A combo can split one dish into two lines. */
export const soldLineSchema = orderLineSchema.pick({ diet: true, quantity: true, note: true }).extend({
  itemId: id,
  categoryId: id,
  /** Not sent by a device whose page is from before 2027. */
  categoryName: typedText().max(MENU_LIMITS.categoryName).optional(),
  name: typedText().min(1).max(MENU_LIMITS.name),
  nameHi: typedText().max(MENU_LIMITS.name),
  size: typedText().max(MENU_LIMITS.sizeLabel),
  paise: paise.max(MAX_PAISE),
  /** The promo whose price this is, and what the menu charged. */
  deal: z.object({ id, name: typedText().min(1).max(PROMO_LIMITS.headline), menuPaise: paise.max(MAX_PAISE) }).optional(),
});
export type SoldLine = z.infer<typeof soldLineSchema>;

const soldFor = (lines: readonly SoldLine[]): number => lines.reduce((sum, line) => sum + line.paise * line.quantity, 0);

export const offlineOrderSchema = z
  .object({
    kind: z.literal('order'),
    /** Made once for this order. Sending it twice, or after the live page sent it, makes one order. */
    secret: orderSecretSchema,
    ref: slipRefSchema,
    at: deviceTime,
    service: z.enum(SERVICES),
    table: tableSchema.nullable(),
    pickupName: placeOrderSchema.shape.pickupName,
    lines: z.array(soldLineSchema).min(1).max(STORED_LINES),
    totalPaise: paise.max(MOST_PAISE, { error: 'This order comes to too much to record.' }),
    /** The kitchen has it: its ticket went to the printer, or staff said so. It arrives as served. */
    told: z.boolean(),
    /** Staff cancelled it on the device before it was ever sent. */
    cancelled: z.boolean().optional(),
  })
  .refine((order) => (order.service === 'dine-in') === (order.table !== null), { error: 'Pick a table for eating in, and none for takeaway.', path: ['table'] })
  .refine((order) => soldFor(order.lines) === order.totalPaise, { error: 'The dishes don’t add up to the total.', path: ['totalPaise'] });
export type OfflineOrder = z.infer<typeof offlineOrderSchema>;

/** An order in a payment: by our id when it is from before the cut, or by its secret when this device took it. */
export const paidOrderSchema = z.union([z.object({ orderId: id }), z.object({ secret: orderSecretSchema })]);

export const offlinePaymentSchema = z.object({
  kind: z.literal('payment'),
  /** Made once for this payment. Sending it twice, or after the live page sent it, makes one bill. */
  key: id,
  ref: slipRefSchema,
  at: deviceTime,
  orders: z.array(paidOrderSchema).min(1).max(MOST_ORDERS),
  /** What the orders came to, before any discount. */
  seenTotalPaise: paise,
  discount: discountSchema.nullable(),
  payments: payRequestSchema.shape.payments,
  /** The kitchen was told of the orders in it that waited for payment (Pay first), so they arrive as served, unless a cook has started. True when none did: the kitchen has the others already. */
  told: z.boolean(),
});
export type OfflinePayment = z.infer<typeof offlinePaymentSchema>;

/** What a discount took off a payment. The server and the device say the same. */
export const offPaise = ({ seenTotalPaise, payments }: Pick<OfflinePayment, 'seenTotalPaise' | 'payments'>): number => seenTotalPaise - payments.reduce((sum, payment) => sum + payment.paise, 0);

export const offlineSaleSchema = z.discriminatedUnion('kind', [offlineOrderSchema, offlinePaymentSchema]);
export type OfflineSale = z.infer<typeof offlineSaleSchema>;

export const offlineSendSchema = z.object({
  version: z.literal(1),
  restaurantId: id,
  /** The time as it sends this, by the same clock as the sale's `at`, set anew for each try. */
  sentAt: deviceTime,
  /** Someone who isn't an owner gave this payment's discount, and nobody has allowed it here. Only a server from before `madeById` goes by it. */
  discountByStaff: z.boolean().optional(),
  /**
   * The user id of whoever made this sale, and of whoever cancelled it here: never whoever sends it. The name comes from
   * our own list of the restaurant's people. Not set, or not one of them: the record says nobody recorded it, and the
   * sale is taken all the same, but never its discount.
   */
  madeById: id.optional().catch(undefined),
  cancelledById: id.optional().catch(undefined),
  /** The user id of whoever allowed its discount with "Try again" (MT-118). It counts only while they are the one signed in. */
  allowedById: id.optional().catch(undefined),
  /**
   * Set when whoever made it was picked by name at a shared counter in a cut (MT-118): everyone who was there before them
   * since the last PIN, that person first, or null when nobody was in. They can only have given what all of them may.
   */
  pickedAfter: z.array(id.nullable()).max(MOST_PICKED).optional().catch([null]),
  /** Whoever cancelled it was picked like that. */
  isCancelPicked: z.boolean().optional().catch(true),
  /** The shared counter it was made at. Once that is stopped, an owner or a manager has to allow it with "Try again". */
  counterId: id.optional().catch(undefined),
  sale: offlineSaleSchema,
});
export type OfflineSend = z.infer<typeof offlineSendSchema>;

export const sentOrderSchema = z.object({
  orderId: id,
  number: z.number().int(),
  /** Nobody said the kitchen was told, and it was too late to ring it there: check that the guest got the food. */
  servedUntold: z.boolean(),
});
export type SentOrder = z.infer<typeof sentOrderSchema>;

export const sentPaymentSchema = z.object({
  billId: id,
  number: z.number().int(),
  /** The numbers of its orders that arrived as served though nobody said the kitchen was told. */
  servedUntold: z.array(z.number().int()),
});
export type SentPayment = z.infer<typeof sentPaymentSchema>;

export type SentSale = SentOrder | SentPayment;

/** Why a sale can't be recorded, beside the message in `error`. */
export const saleRefusalSchema = z.discriminatedUnion('kind', [
  /** The bill is null for an order marked paid before there were bills. */
  z.object({ kind: z.literal('paid'), orderNumber: z.number().int(), billId: id.nullable(), billNumber: z.number().int().nullable() }),
  /** What the orders come to now. */
  z.object({ kind: z.literal('amount'), orderNumbers: z.array(z.number().int()), totalPaise: paise }),
  z.object({ kind: z.literal('cancelled'), orderNumber: z.number().int() }),
  z.object({ kind: z.literal('discount') }),
  /** Made at a shared counter that an owner has stopped since (MT-118). "Try again" by someone who may sort it out records it. */
  z.object({ kind: z.literal('stopped-counter') }),
  /** It names an order by a secret we haven't had: send that order first. */
  z.object({ kind: z.literal('order-first') }),
  /** An order we had already, sent with the same secret and other dishes. It stays as it is, and this one can never be recorded. */
  z.object({ kind: z.literal('other-dishes'), orderId: id, orderNumber: z.number().int() }),
]);
export type SaleRefusal = z.infer<typeof saleRefusalSchema>;

export const unpaidOrderSchema = z.object({
  orderId: id,
  /** SHA-256 of the order's secret, in hex: a device that kept this order too can tell it is the same one. Never log it. */
  secretHash: z.string().regex(/^[a-f0-9]{64}$/),
  number: z.number().int(),
  /** Sold without internet: its reference on paper, like KTP-2. */
  ref: slipRefSchema.optional(),
  service: z.enum(SERVICES),
  table: z.object({ id, name: z.string() }).nullable(),
  placedAt: z.string(),
  totalPaise: paise,
  /** Pay first is on and the kitchen hasn't had it: ask whether the kitchen was told once it is paid. */
  awaitingPayment: z.boolean(),
  /** `diet` and `note` only while it waits for payment, for the ticket the kitchen gets when it is paid: a note can be an allergy. */
  lines: z.array(billLineSchema.extend({ diet: orderLineSchema.shape.diet.optional(), note: z.string().optional() })),
});
export type UnpaidOrder = z.infer<typeof unpaidOrderSchema>;

/** Someone with a PIN who sells. The right is theirs alone: see `pickByName`. Picked by name, nobody gives a discount. */
const counterPersonSchema = z.object({ id, name: z.string(), job: z.enum(['owner', 'manager', 'cashier', 'kitchen', 'staff']).catch('staff'), canSortOut: z.boolean() });

/**
 * What a device needs to sell without internet. No guest's name, and a note only where `unpaidOrderSchema` says. Read it
 * with this schema when it comes back from the device's storage, too: a copy an older version saved may not fit.
 *
 * Prices come from the server's own functions: `servedNow` and `dealsServed` (`served.ts`), `dealsOnAir` and `priceCart`
 * (`pricing.ts`), `localClock` (`lib/local-date.ts`) and `billLines` (`settle.ts`).
 */
export const offlineSnapshotSchema = z.object({
  /** Changes when anything below it does. `savedAt` doesn't count. */
  version: z.string(),
  /** By our clock. After a 304 this copy is as good as new: move it on to SERVER_TIME_HEADER. */
  savedAt: z.string(),
  restaurantId: id,
  name: z.string(),
  timeZone: z.string(),
  fssai: z.boolean(),
  menu: menuSchema,
  promos: z.array(promoSchema),
  tables: z.array(z.object({ id, name: z.string() })),
  /** The orders the Orders page shows as still to pay, oldest first. */
  unpaid: z.array(unpaidOrderSchema),
  /** What the owner puts on every bill. */
  bill: billDetailsSchema,
  /**
   * The owner's UPI ID, for the QR code on the sheet and on slips (MT-93). Not set when there is none, or in a copy from
   * before 2027. One this version can't read is as good as none: it never costs the device its menu.
   */
  upi: z.object({ id: z.string(), name: z.string() }).optional().catch(undefined),
  /** This person may give a discount. */
  canDiscount: z.boolean(),
  /** A real owner. Someone else may have some of their rights: ask the field for it. */
  isOwner: z.boolean(),
  /** This person may sort out a sale under "Needs a look", and allow a discount there (MT-118). Not set in a copy from before that: then an owner may. */
  canSortOut: z.boolean().optional().catch(undefined),
  /** The user id of whoever is signed in, for the sales they make (MT-118). Not set in a copy from before that, or once nobody who sells is. */
  personId: z.string().optional().catch(undefined),
  /** Only at a shared counter (MT-118): who can be picked by name in a cut. Names and jobs, never a PIN or anything made from one. */
  counter: z.object({ id, people: z.array(counterPersonSchema) }).optional().catch(undefined),
});
export type OfflineSnapshot = z.infer<typeof offlineSnapshotSchema>;
