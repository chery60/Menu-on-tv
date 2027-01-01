import { z } from 'zod';
import { ORDER_LIMITS, orderSecretSchema, SERVICES } from '../../schema';

/**
 * What a guest's phone remembers, in its own storage and never sent to us: the order being put together at one QR code,
 * and the orders it placed. Everything belongs to one business day, so last week's table never comes back. A browser
 * that blocks storage keeps it in memory instead, and ordering still works until the page closes.
 */

const visitSchema = z.object({
  day: z.string(),
  cart: z
    .array(
      z.object({
        itemId: z.string(),
        name: z.string(),
        size: z.string(),
        quantity: z.number().int().min(1).max(ORDER_LIMITS.perDish),
        note: z.string().max(ORDER_LIMITS.note),
      }),
    )
    .max(ORDER_LIMITS.lines)
    .readonly(),
  service: z.enum(SERVICES).nullable(),
  tableId: z.string().nullable(),
  pickupName: z.string().max(ORDER_LIMITS.pickupName),
  /** The secret of an order that was sent and never answered: it may exist, so it is asked about before another is sent. */
  attempt: orderSecretSchema.nullable(),
  /** What the cart costs at the prices it was chosen at: if it is more now, the guest is asked first. */
  chosenPaise: z.number().int().optional(),
});
export type Visit = z.infer<typeof visitSchema>;

const phoneOrderSchema = z.object({
  secret: orderSecretSchema,
  number: z.number().int(),
  /** The QR code's link it was placed from, for the way back to the menu. */
  link: z.string(),
  day: z.string(),
  /** This phone asked to be notified about it. */
  notify: z.boolean(),
});
export type PhoneOrder = z.infer<typeof phoneOrderSchema>;

const ORDERS_KEY = 'menuontv.orders';
const visitKey = (link: string): string => `menuontv.visit.${link}`;

const memory = new Map<string, string>();

function read(key: string): unknown {
  try {
    return JSON.parse(memory.get(key) ?? window.localStorage.getItem(key) ?? 'null');
  } catch {
    return null;
  }
}

function write(key: string, value: unknown): void {
  const text = JSON.stringify(value);
  try {
    window.localStorage.setItem(key, text);
    memory.delete(key);
  } catch {
    memory.set(key, text);
  }
}

export const emptyVisit = (day: string): Visit => ({ day, cart: [], service: null, tableId: null, pickupName: '', attempt: null });

export function readVisit(link: string, day: string): Visit {
  const saved = visitSchema.safeParse(read(visitKey(link)));
  return saved.success && saved.data.day === day ? saved.data : emptyVisit(day);
}

export const saveVisit = (link: string, visit: Visit): void => write(visitKey(link), visit);

function readOrders(): readonly PhoneOrder[] {
  const saved = z.array(phoneOrderSchema).safeParse(read(ORDERS_KEY));
  return saved.success ? saved.data : [];
}

/** Newest first. Orders from another day are dropped for good. */
export function rememberOrder(order: PhoneOrder): void {
  write(ORDERS_KEY, [order, ...readOrders().filter((saved) => saved.secret !== order.secret && saved.day === order.day)]);
}

export const ordersToday = (link: string, day: string): readonly PhoneOrder[] => readOrders().filter((order) => order.link === link && order.day === day);

export const findOrder = (secret: string): PhoneOrder | null => readOrders().find((order) => order.secret === secret) ?? null;

export const updateOrder = (secret: string, changes: Partial<Pick<PhoneOrder, 'notify'>>): void =>
  write(
    ORDERS_KEY,
    readOrders().map((order) => (order.secret === secret ? { ...order, ...changes } : order)),
  );

export const forgetOrder = (secret: string): void =>
  write(
    ORDERS_KEY,
    readOrders().filter((order) => order.secret !== secret),
  );
