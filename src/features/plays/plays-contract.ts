/** What the report page gets (MT-31). Types only, so the browser can use them. */

/** `special` and `menu` are one row each: whichever dish was today's special, and all menu pages together. */
export type PlayedKind = 'promo' | 'dish' | 'ad' | 'special' | 'menu';

export interface PlayedHourOfDay {
  /** 0 to 23, by the outlet's clock. */
  readonly hour: number;
  readonly plays: number;
}

/** One TV's plays of one row. A TV whose link was replaced is listed again under the same name. */
export interface PlayedOnTv {
  readonly key: string;
  readonly name: string;
  readonly plays: number;
  /** The 7 days added together, only hours that had plays, in the order of a day that starts at 4 am. */
  readonly hours: readonly PlayedHourOfDay[];
}

export interface PlayedRow {
  readonly key: string;
  readonly kind: PlayedKind;
  /** The promo's headline or the dish's name, or "A removed promo" and the like. */
  readonly name: string;
  readonly isRemoved: boolean;
  /** One number for each of the report's `days`, in the same order. */
  readonly days: readonly number[];
  readonly plays: number;
  /** The TV with the most plays first. */
  readonly tvs: readonly PlayedOnTv[];
}

export interface PlaysReport {
  /** 7 ordering days as YYYY-MM-DD, each ending at 4 am as in Sales. The oldest first, today last. */
  readonly days: readonly string[];
  /** Every play in the 7 days, menu pages too: the same number the TVs tab shows. */
  readonly plays: number;
  /** Promos, dishes and ads with the most plays first, then today's special, then the menu. Empty when nothing has played. */
  readonly rows: readonly PlayedRow[];
}
