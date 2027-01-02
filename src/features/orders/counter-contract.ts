import { z } from 'zod';
import type { ActionState } from '@/app/studio/action-state';
import type { GuestMenu } from './contract';
import { ORDER_LIMITS, placeOrderSchema, type OrderLine, type OrderService, type PlaceOrderInput } from './schema';

/** What the counter's order page reads and sends (MT-111). Safe to import in the browser. */

/** An order dishes are being added to, as it is now. */
export interface CounterOrder {
  readonly orderId: string;
  readonly number: number;
  readonly service: OrderService;
  readonly table: string | null;
  readonly pickupName: string;
  /** With what the kitchen ran out of, which the page doesn't show: it still counts in a combo. */
  readonly lines: readonly Pick<OrderLine, 'id' | 'itemId' | 'name' | 'size' | 'quantity' | 'paise' | 'note' | 'state' | 'deal'>[];
}

export interface CounterMenu extends Pick<GuestMenu, 'categories' | 'deals' | 'payFirst' | 'tables'> {
  /** The order still goes in; staff should know nobody may see it soon. */
  readonly warning: 'no-display' | 'full' | null;
}

const id = z.string().min(1).max(64);

export const orderChangeSchema = z.object({
  orderId: id,
  /** Made by the page for this one change. */
  key: id,
  add: z.array(placeOrderSchema.shape.lines.element).max(ORDER_LIMITS.lines),
  remove: z.array(id).max(ORDER_LIMITS.lines * 2),
  seenTotalPaise: z.number().int().min(0),
});
export type OrderChange = z.infer<typeof orderChangeSchema>;

export interface CounterSent {
  readonly orderId: string;
  readonly number: number;
  readonly totalPaise: number;
  readonly table: string | null;
  /** Nothing was done now: an earlier try with the same key had already gone through, as it was then. */
  readonly again: boolean;
}

export interface CounterState extends ActionState {
  readonly sent?: CounterSent;
  /** Only for a new order that was refused: we have none with its secret, so it can be changed and sent again. Without this and `exists`, an error says nothing about earlier tries. */
  readonly notPlaced?: true;
  /** Only for a new order that was refused: the one we have, sent earlier with the same secret and other dishes. Never send these dishes again with a new secret, or the kitchen makes them twice: staff add what is missing to that order. */
  readonly exists?: Pick<CounterSent, 'orderId' | 'number'>;
}

/** For owners and staff. They live in `src/app/studio/orders/actions.ts`. */
export interface CounterActions {
  placeCounterOrderAction(order: PlaceOrderInput): Promise<CounterState>;
  changeOrderAction(change: OrderChange): Promise<CounterState>;
}
