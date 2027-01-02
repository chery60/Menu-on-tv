/** What a TV is told about orders to pick up (MT-40), beside the menu and outside its version. Types only and safe in the browser: the server writes it, the TV's player reads it. */

export interface ReadyNumber {
  readonly number: number;
  /** When it was ready or called (epoch ms). On a TV, by that TV's own clock. */
  readonly readyAt: number;
}

/** All a TV gets: numbers, times and one wait. Never a name, a dish, a table or an order's id. */
export interface PickupMessage {
  /** Newest first, each number once. */
  readonly numbers: readonly ReadyNumber[];
  /** "New orders take about 12 minutes." Null when the kitchen isn't busy, or when we can't say. */
  readonly waitMinutes: number | null;
  /** The server's clock when it was sent, so a TV with a wrong clock still counts right. */
  readonly now: number;
}

/** How long a number stays up when nobody marks it collected. */
export const READY_SHOWS_MS = 15 * 60_000;
/** A TV that hears nothing for this long stops saying how long orders take. */
export const WAIT_HOLDS_MS = 5 * 60_000;
