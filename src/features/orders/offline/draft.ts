import { z } from 'zod';
import type { CounterState } from '../counter-contract';
import { ORDER_LIMITS, orderSecretSchema, SERVICES } from '../schema';
import { clearDraft, draftStore, forgottenMark } from './forget';
import { readSnapshot } from './snapshot';
import { parsed } from './storage';

/**
 * The order being taken, kept in this tab as it is typed, so it survives a reload and comes along to the page for a cut
 * and back (MT-115). With an `orderId` it is a change to that order: it survives a reload too, and shows only there.
 */

const KEPT_MS = 30 * 60_000;

const orderDraftSchema = z.object({
  cart: z.array(z.object({ itemId: z.string(), name: z.string(), size: z.string(), quantity: z.number().int().min(1).max(ORDER_LIMITS.perDish), note: z.string() })).max(ORDER_LIMITS.lines).readonly(),
  service: z.enum(SERVICES),
  /** Empty until a table is picked. */
  tableId: z.string(),
  pickupName: z.string(),
  /** Comes along too: the order may have been sent with it and got no answer. */
  secret: orderSecretSchema,
  /** Only for a change: the lines to take off. */
  removed: z.array(z.string()).readonly().optional(),
  /** Only for a change: what was asked with this secret and never answered. The first one that arrived was made, and no other. */
  lost: z.array(z.string()).readonly().optional(),
});
export type OrderDraft = z.infer<typeof orderDraftSchema>;

export interface DraftHere extends OrderDraft {
  /** It went out and we never said that we don't have it. Changed now, it would be refused if we do. */
  readonly maybeSent: boolean;
}

const keptSchema = z.object({ restaurantId: z.string().nullable(), typedAt: z.number(), mark: z.string().nullable().default(null), draft: orderDraftSchema, maybeSent: z.boolean().default(false) });

const keep = (draft: OrderDraft, maybeSent: boolean, orderId: string | null): void => draftStore.write(orderId, JSON.stringify({ restaurantId: readSnapshot()?.restaurantId ?? null, typedAt: Date.now(), mark: forgottenMark(), draft, maybeSent }));

/** Whether it may have been sent stays noted for as long as it has the same secret. */
export function saveDraft(draft: OrderDraft, orderId: string | null = null): void {
  const before = readDraft(orderId);
  keep(draft, before?.secret === draft.secret && before.maybeSent, orderId);
}

/**
 * Sends the order being taken, noting first that it may have been sent. Only an answer that we have no such order takes
 * that back: without an answer, or signed out, or after a fault, it may be with us.
 */
export async function sendDraft(draft: OrderDraft, action: () => Promise<CounterState>): Promise<CounterState> {
  keep(draft, true, null);
  const answer = await action();
  // Not when it was cleared or kept while we waited: it must not come back.
  const now = readDraft();
  if (answer.notPlaced && now?.secret === draft.secret) keep(now, false, null);
  return answer;
}

/**
 * The same for a change to an order. `asked` is what goes: without an answer it is noted as lost. Any answer takes back
 * that it may have been sent, as a refused change can be corrected, and one that was made after all is told by `lost`.
 */
export async function sendChange(draft: OrderDraft, orderId: string, asked: string, action: () => Promise<CounterState>): Promise<CounterState> {
  keep({ ...draft, lost: [...(draft.lost ?? []), asked] }, true, orderId);
  const answer = await action();
  if (readDraft(orderId)?.secret === draft.secret) keep(draft, false, orderId);
  return answer;
}

/** The order that was being taken here, or null: none, over 30 minutes old (never while it may have been sent), another restaurant's, or from before this browser was signed out. */
export function readDraft(orderId: string | null = null): DraftHere | null {
  const text = draftStore.read(orderId);
  const kept = parsed(keptSchema, text);
  const here = readSnapshot()?.restaurantId;
  // Without a menu on this device we don't know whose it is, and the tab is still the same.
  const isElsewhere = Boolean(kept?.restaurantId && here && kept.restaurantId !== here);
  if (kept && !isElsewhere && kept.mark === forgottenMark() && (kept.maybeSent || Date.now() - kept.typedAt < KEPT_MS)) return { ...kept.draft, maybeSent: kept.maybeSent };
  if (text !== null) clearDraft(orderId);
  return null;
}
