import type { ActionState } from '@/app/studio/action-state';
import type { ShowingNumber } from './ready';

/** What the owner app shows and does for pickup (MT-40). The actions live in `src/app/studio/pickup/actions.ts`; "Tell guests how long it takes" is `updateOrderingAction({ tellWait })`. */

export interface PickupDesk {
  /** Every screen of the restaurant. "Call a number" needs at least one that is on. */
  readonly screens: readonly { readonly id: string; readonly name: string; readonly readyNumbers: boolean }[];
  /** What the TVs show now, newest first. Collected: `moveOrderAction({ type: 'complete', orderId })` for an order, `collectNumberAction(number)` when `orderId` is null. */
  readonly showing: readonly ShowingNumber[];
}

export interface PickupActions {
  /** Owners only. */
  setReadyNumbersAction(screenId: string, on: boolean): Promise<ActionState>;
  /** One to four digits. Staff may do this too, also with ordering off. Called again, a number is new again. */
  callNumberAction(number: number): Promise<ActionState>;
  /** Takes a typed number off the TVs. Staff may do this too. */
  collectNumberAction(number: number): Promise<ActionState>;
}
