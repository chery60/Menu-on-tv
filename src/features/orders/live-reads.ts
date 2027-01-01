import 'server-only';
import { sharedRead } from '@/lib/shared-read';
import { getOrderingRepository } from './ordering-repository';
import { getOrdersRepository } from './orders-store';
import type { Order } from './schema';
import type { Ordering } from './settings';
import { RECENT_MS } from './wait';

/** What a guest's page and a TV keep asking about one restaurant. */
export interface LiveReads {
  open(restaurantId: string): Promise<readonly Order[]>;
  ordering(restaurantId: string): Promise<Ordering>;
  /** Orders handed over lately, for how long orders take. */
  finished(restaurantId: string): Promise<readonly Order[]>;
}

/** Pages of one restaurant that check at about the same time share one read (ADR-011). */
const SHARE_MS = 1_000;
/** An average moves slowly. */
const SHARE_FINISHED_MS = 10_000;
/** shortcut: the last ones handed over, not the last ones ready. The same 20 unless 40 are handed over out of turn; then ask by when they were ready. */
const MOST_FINISHED = 60;

export const freshReads = (now: Date): LiveReads => ({
  open: (id) => getOrdersRepository().open(id, now),
  ordering: (id) => getOrderingRepository().get(id),
  finished: (id) => getOrdersRepository().finished(id, new Date(now.getTime() - RECENT_MS), ['completed'], MOST_FINISHED, now),
});

export function sharedReads(now: Date): LiveReads {
  const fresh = freshReads(now);
  return {
    open: (id) => sharedRead(`open-orders/${id}`, SHARE_MS, () => fresh.open(id)),
    ordering: (id) => sharedRead(`ordering/${id}`, SHARE_MS, () => fresh.ordering(id)),
    finished: (id) => sharedRead(`finished-orders/${id}`, SHARE_FINISHED_MS, () => fresh.finished(id)),
  };
}
