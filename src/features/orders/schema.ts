import { z } from 'zod';
import { MENU_LIMITS } from '@/features/menu/schema';
import { typedText } from '@/lib/clean-text';
import { PAY_METHODS, slipRefSchema, SOURCES } from './bill';
import { recordedBySchema, storedBySchema } from './done-by';

/** Orders as stored, and what guests and kitchens may send (MT-107). Money is in paise; times are ISO strings. Safe to import in the browser. */

export const ORDER_LIMITS = { lines: 30, perDish: 20, note: 80, pickupName: 30, reason: 80 } as const;
/** Orders nobody has started yet, by where they came from. The owner sets the limit for the whole restaurant. */
export const ORDER_CAPS = { table: 10, reception: 40, kiosk: 40 } as const;
/** Orders one table, reception or kiosk can place within the window, cancelled ones included. Test orders don't count. */
export const ORDER_RATES = { table: 20, reception: 60, kiosk: 60 } as const;
export const ORDER_RATE_WINDOW_MS = 10 * 60_000;

/** Lines as stored: more than a guest may send, because a deal can split one and staff can add dishes. */
export const STORED_LINES = 200;

const id = z.string().min(1).max(64);
const time = z.string();
const paise = z.number().int().min(0);

export const SERVICES = ['dine-in', 'takeaway'] as const;
/** Placed: nothing started. Preparing: at least one dish started. The last three are over. */
export const ORDER_STATES = ['placed', 'preparing', 'ready', 'completed', 'cancelled', 'closed'] as const;
/** `unavailable`: the kitchen ran out, so the line is off the order and its total. */
export const LINE_STATES = ['waiting', 'cooking', 'done', 'unavailable'] as const;

export type { OrderSource } from './bill';
export type OrderService = (typeof SERVICES)[number];
export type OrderState = (typeof ORDER_STATES)[number];
export type LineState = (typeof LINE_STATES)[number];

export const orderLineSchema = z.object({
  id,
  itemId: id,
  categoryId: id,
  /** As it was when ordered. Orders from before 2027 don't have it. */
  categoryName: z.string().optional(),
  name: z.string(),
  nameHi: z.string(),
  diet: z.enum(['veg', 'nonveg']),
  /** Empty when the dish has one price. */
  size: z.string().max(MENU_LIMITS.sizeLabel),
  paise,
  quantity: z.number().int().min(1).max(ORDER_LIMITS.perDish),
  note: typedText().max(ORDER_LIMITS.note),
  state: z.enum(LINE_STATES),
  startedAt: time.nullable(),
  doneAt: time.nullable(),
  /**
   * The promo whose price this is, by its headline then, and what the menu charged. `alone` is the happy hour a combo's
   * dish was also in when it was ordered: its price once the combo is broken, instead of the menu's.
   */
  deal: z.object({ id, name: z.string(), menuPaise: paise, alone: z.object({ id, name: z.string(), paise }).optional() }).optional(),
  /** When staff added it to an order already placed: the kitchen counts from here. */
  addedAt: time.optional(),
  /** Who said the kitchen ran out of it. */
  offBy: recordedBySchema,
});

export const orderSchema = z.object({
  id,
  restaurantId: id,
  source: z.enum(SOURCES),
  /** The table, the reception or the kiosk device the order came from; caps count by it. */
  sourceId: id,
  service: z.enum(SERVICES),
  table: z.object({ id, name: z.string() }).nullable(),
  /** Where it was placed, while staff have it at another table (MT-103). */
  firstTable: z.object({ id, name: z.string() }).optional(),
  /** The ordering day (it turns over at 04:00 outlet time), YYYY-MM-DD. */
  businessDay: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  number: z.number().int().positive(),
  pickupName: z.string().max(ORDER_LIMITS.pickupName),
  lines: z.array(orderLineSchema).min(1).max(STORED_LINES),
  totalPaise: paise,
  state: z.enum(ORDER_STATES),
  /** Why it was cancelled, in words a guest can read. */
  reason: z.string().max(ORDER_LIMITS.reason).nullable(),
  cancelledBy: recordedBySchema,
  /** Pay first was on when it was placed: the kitchen doesn't see it until `paidAt` is set. */
  payFirst: z.boolean(),
  paidAt: time.nullable(),
  /** What the guest paid for this order, after its share of any discount. Orders marked paid before there were bills have none. */
  payment: z
    .object({
      billId: id,
      billedPaise: paise,
      paidPaise: paise,
      refundedPaise: paise,
      /** The reference on the guest's paper, when the live page made the bill but its reply was lost: a bill never changes, so it is kept here (MT-115). */
      slip: slipRefSchema.optional(),
      by: recordedBySchema,
    })
    .optional(),
  refundedAt: time.nullable(),
  /** Who gave money back last. Each refund says so too. */
  refundedBy: recordedBySchema,
  /** Sent by the owner to try things out; never counted in sales. */
  test: z.boolean(),
  placedAt: time,
  /** Who took it, for one from the counter. */
  placedBy: recordedBySchema,
  /** When it joined the kitchen's queue: when placed, or when paid if Pay first was on. */
  queuedAt: time.nullable(),
  /** When the kitchen first started any of it. An undo leaves it, so a started order never goes back to placed. */
  startedAt: time.optional(),
  readyAt: time.nullable(),
  endedAt: time.nullable(),
  updatedAt: time,
  /** The last few changes staff sent to it, so one that is sent again is made once. */
  changeKeys: z.array(z.string()).optional(),
  /** Dishes staff took off it: they are no longer among its lines (MT-118). */
  takenOff: z.array(z.object({ name: z.string(), size: z.string(), quantity: z.number().int().positive(), at: time, by: recordedBySchema })).optional(),
  /** What was ordered when it was placed, as `placedAs` hashes it: the lines change later. */
  placedAs: z.string().optional(),
  /** Placed on the live page, but its reply was lost: what its paper calls it. It is a live order in every other way (MT-115). */
  paperRef: slipRefSchema.optional(),
  /** Taken without internet (MT-115). */
  offline: z
    .object({
      /** Its reference on paper. */
      ref: slipRefSchema,
      /** A dish's name or price wasn't the menu's when it reached us, or its deal wasn't on when it was sold. */
      pricesDiffer: z.boolean(),
      /** When it reached us: the device says when it was sold. Not set for one the live page had sent before. */
      receivedAt: time.optional(),
      /** Only for one that was cancelled on the device: whether the kitchen had been told by then. */
      told: z.boolean().optional(),
    })
    .optional(),
  /** Who said it may be recorded: it came from a shared counter that had been stopped (MT-118). */
  allowedBy: recordedBySchema,
  /** Sold or paid for without internet too long ago for the kitchen to start on it, and nobody said the kitchen was told. */
  servedUntold: z.boolean().optional(),
});

export type OrderLine = z.infer<typeof orderLineSchema>;
export type Order = z.infer<typeof orderSchema>;

const { deal } = orderLineSchema.shape;
const { table, payment, takenOff, offline } = orderSchema.shape;
/**
 * An order as it lies in storage, with what a newer version wrote on it and this one doesn't know. Every move saves the
 * whole order again, so dropping that would lose it for good once we go back a version. It stays in storage:
 * `orderSchema` leaves it out of every order the rest of the app is given.
 */
export const storedOrderSchema = orderSchema.loose().extend({
  lines: z.array(orderLineSchema.loose().extend({ deal: deal.unwrap().loose().extend({ alone: deal.unwrap().shape.alone.unwrap().loose().optional() }).optional(), offBy: storedBySchema })).min(1).max(STORED_LINES),
  table: table.unwrap().loose().nullable(),
  firstTable: table.unwrap().loose().optional(),
  payment: payment.unwrap().loose().extend({ by: storedBySchema }).optional(),
  takenOff: z.array(takenOff.unwrap().element.loose().extend({ by: storedBySchema })).optional(),
  offline: offline.unwrap().loose().optional(),
  cancelledBy: storedBySchema,
  refundedBy: storedBySchema,
  placedBy: storedBySchema,
  allowedBy: storedBySchema,
});

export const isOver = (state: OrderState): boolean => state === 'completed' || state === 'cancelled' || state === 'closed';

/** 32 random bytes made on the guest's device; the server keeps only their hash. */
export const orderSecretSchema = z.string().regex(/^[A-Za-z0-9_-]{43}$/);

/** What a guest's phone or a kiosk sends. Prices are never sent. */
export const placeOrderSchema = z.object({
  secret: orderSecretSchema,
  service: z.enum(SERVICES),
  /** Needed for eat in from the reception QR; ignored for a table's own QR. */
  tableId: id.nullable(),
  pickupName: typedText().trim().max(ORDER_LIMITS.pickupName, { error: `Keep the name to ${ORDER_LIMITS.pickupName} characters.` }),
  lines: z
    .array(
      z.object({
        itemId: id,
        size: z.string().max(MENU_LIMITS.sizeLabel),
        quantity: z.number().int().min(1).max(ORDER_LIMITS.perDish, { error: `You can order up to ${ORDER_LIMITS.perDish} of one dish.` }),
        note: typedText().trim().max(ORDER_LIMITS.note, { error: `Keep each note to ${ORDER_LIMITS.note} characters.` }),
      }),
    )
    .min(1, { error: 'Add a dish first.' })
    .max(ORDER_LIMITS.lines, { error: `An order can have up to ${ORDER_LIMITS.lines} lines.` }),
  /** The total the guest saw. If the menu's total differs, the order is refused with the new one (MT-99). */
  seenTotalPaise: paise,
});
export type PlaceOrderInput = z.infer<typeof placeOrderSchema>;

const lineIds = z.array(id).min(1).max(200);
const orderId = id;

/** Every tap on a kitchen display. Start, done and undo name lines, so one tap can cover the same dish in several orders. */
export const kitchenMoveSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('start'), lineIds }),
  /** Works on waiting lines too: a cook who forgot Start can still tap Done. */
  z.object({ type: z.literal('done'), lineIds }),
  /** Back one step: done to cooking, cooking to waiting. A Ready order goes back to being made. */
  z.object({ type: z.literal('undo'), lineIds }),
  /** Drops the dish from this order and marks it sold out today on every menu. */
  z.object({ type: z.literal('unavailable'), lineId: id }),
  z.object({ type: z.literal('complete'), orderId }),
  /** A completed order back to Ready, for a mis-tap. */
  z.object({ type: z.literal('reopen'), orderId }),
  /** `amountPaise` is what the button said: if the order changed since, nothing is marked and staff look again. `key` is made for the one tap. */
  z.object({ type: z.literal('paid'), orderId, amountPaise: paise, method: z.enum(PAY_METHODS), key: id }),
  z.object({ type: z.literal('refunded'), orderId, amountPaise: paise, method: z.enum(PAY_METHODS), key: id }),
  z.object({ type: z.literal('cancel'), orderId, reason: typedText().trim().min(1).max(ORDER_LIMITS.reason) }),
]);
export type KitchenMove = z.infer<typeof kitchenMoveSchema>;
/** The moves that touch money: they go through a bill (`billing.ts`), never `applyMove`. */
export type MoneyMove = Extract<KitchenMove, { type: 'paid' | 'refunded' }>;
export type OrderMove = Exclude<KitchenMove, MoneyMove>;
