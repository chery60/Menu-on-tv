import type { OrderSource } from './bill';
import type { OrderService } from './schema';
import type { OrderWho } from './setup-contract';

/**
 * What Past orders reads (MT-94). Types only. Money is in paise and days are ordering days, YYYY-MM-DD. Nothing here says
 * who the guest was.
 *
 *   /studio/orders/past                 `loadPastDays`
 *   /studio/orders/past?on=2026-12-29   `loadPastDay`: today when that isn't a day or hasn't come, null when it is more than 29 days back
 *
 * Both are null for anyone but an owner.
 */

export interface PastDay {
  readonly day: string;
  readonly completedCount: number;
  /** "Completed orders": before discounts, and with orders nobody paid for. */
  readonly completedPaise: number;
  /** Cancelled and closed orders. They are in no total. */
  readonly notMadeCount: number;
}

export interface PastDays {
  readonly today: string;
  /** Today first, then back to the oldest day with an order, 30 days at most. A day between them without orders is there with zeros. */
  readonly days: readonly PastDay[];
}

export interface PastOrder {
  readonly orderId: string;
  readonly number: number;
  /** Its reference on paper, like KTP-2, when it was taken without internet. */
  readonly ref?: string;
  readonly source: OrderSource;
  readonly service: OrderService;
  readonly table: string | null;
  readonly placedAt: string;
  readonly state: 'completed' | 'cancelled' | 'closed';
  /** Why it was cancelled or closed, when somebody said. */
  readonly reason: string | null;
  readonly totalPaise: number;
  readonly paid: boolean;
  /** Null when it wasn't paid, or was marked paid before there were bills. */
  readonly billId: string | null;
  /** "2 × Masala dosa (Large)", without the guest's note. `unavailable`: the kitchen ran out, so it isn't in the total. */
  readonly dishes: readonly { readonly text: string; readonly unavailable: boolean }[];
  /** Only for someone who may see it (`bills.who`). */
  readonly who?: OrderWho;
}

export interface PastDayOrders extends PastDay {
  readonly today: string;
  readonly timeZone: string;
  /** The days before and after, or null at either end of the last 30 days. */
  readonly previous: string | null;
  readonly next: string | null;
  /** Newest first, completed or not. */
  readonly orders: readonly PastOrder[];
}
