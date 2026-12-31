import { z } from 'zod';
import { ORDER_LIMITS, orderSecretSchema, SERVICES } from '../schema';
import { readSnapshot } from './snapshot';
import { parsed } from './storage';

/** The order being taken, kept in this tab as it is typed, so it survives a reload and comes along to the page for a cut and back (MT-115). */

const DRAFT_KEY = 'menuontv.counter.draft';
const KEPT_MS = 30 * 60_000;

const orderDraftSchema = z.object({
  cart: z.array(z.object({ itemId: z.string(), name: z.string(), size: z.string(), quantity: z.number().int().min(1).max(ORDER_LIMITS.perDish), note: z.string() })).max(ORDER_LIMITS.lines).readonly(),
  service: z.enum(SERVICES),
  /** Empty until a table is picked. */
  tableId: z.string(),
  pickupName: z.string(),
  /** Comes along too: the order may have been sent with it and got no answer. */
  secret: orderSecretSchema,
});
export type OrderDraft = z.infer<typeof orderDraftSchema>;

const keptSchema = z.object({ restaurantId: z.string().nullable(), typedAt: z.number(), draft: orderDraftSchema });

export function saveDraft(draft: OrderDraft): void {
  try {
    window.sessionStorage.setItem(DRAFT_KEY, JSON.stringify({ restaurantId: readSnapshot()?.restaurantId ?? null, typedAt: Date.now(), draft }));
  } catch {
    // The order is still on the page. Only a reload would lose it, as before.
  }
}

/** Once it is sent, saved or cleared. */
export function clearDraft(): void {
  try {
    window.sessionStorage.removeItem(DRAFT_KEY);
  } catch {
    // Blocked storage holds nothing to clear.
  }
}

/** The order that was being taken here, or null: none, over 30 minutes old, or another restaurant's. */
export function readDraft(): OrderDraft | null {
  let text: string | null;
  try {
    text = window.sessionStorage.getItem(DRAFT_KEY);
  } catch {
    return null;
  }
  const kept = parsed(keptSchema, text);
  const here = readSnapshot()?.restaurantId;
  // Without a menu on this device we don't know whose it is, and the tab is still the same.
  const isElsewhere = Boolean(kept?.restaurantId && here && kept.restaurantId !== here);
  if (kept && !isElsewhere && Date.now() - kept.typedAt < KEPT_MS) return kept.draft;
  if (text !== null) clearDraft();
  return null;
}
