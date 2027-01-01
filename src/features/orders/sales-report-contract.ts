import type { OrderSource, Takings } from './bill';

/**
 * What the Sales page reads (MT-117). Safe in the browser. Money is in paise and days are ordering days, YYYY-MM-DD, from
 * 4 am to 4 am.
 *
 *   /studio/sales?by=week&on=2026-12-29        the page: `loadSales`, null for anyone but an owner
 *   /studio/sales/file?by=week&on=2026-12-29   the same period as a CSV: 401 signed out, 403 for staff
 *
 * `on` is any day in the period. A missing, unreadable or future one is today, and a missing or unreadable `by` is a day.
 */

export const SALES_PERIODS = ['day', 'week', 'month'] as const;
export type SalesPeriod = (typeof SALES_PERIODS)[number];

/** The part of a report that needs no bills: `readAsked` in `sales-report.ts` gives it at once. */
export interface AskedPeriod {
  readonly by: SalesPeriod;
  /** The day asked for, as it was read. */
  readonly on: string;
  readonly today: string;
  /** The first and last day of the whole period: a week or month that isn't over ends after `today`. */
  readonly from: string;
  readonly to: string;
  /** Today is in it, so more may come. */
  readonly isUnfinished: boolean;
  /** `on` for the period before, and for the one after: null when this one has today in it. */
  readonly previous: string;
  readonly next: string | null;
}

/**
 * `dishesPaise` less `discountPaise` is `billedPaise`, and that less `takings.refundedPaise` is `takings.keptPaise`.
 * Dishes and categories each add up to `dishesPaise`. Hours, days and places each add up to `billedPaise`.
 */
export interface SalesReport extends AskedPeriod {
  /** What dishes came to at the prices charged, before discounts. */
  readonly dishesPaise: number;
  readonly discountPaise: number;
  readonly billedPaise: number;
  /** Cash, UPI and card after refunds, what was given back and what was kept, as Bills has them. */
  readonly takings: Takings;
  readonly billCount: number;
  /** To the nearest paisa. Null without bills. */
  readonly averageBillPaise: number | null;
  readonly comparison: SalesComparison;
  /** Most money first. */
  readonly dishes: readonly DishSales[];
  /** Most money first, and what isn't recorded last. */
  readonly categories: readonly CategorySales[];
  /** Every hour from the first with a bill to the last, quiet ones between them too. In the order of the ordering day: 4 am first, 3 am last. */
  readonly hours: readonly HourSales[];
  /** Every day of the period up to today, oldest first, also those with nothing. */
  readonly days: readonly DaySales[];
  /** Only places something was ordered from. Most money first, and what isn't recorded last. */
  readonly places: readonly PlaceSales[];
  /** Bills paid without internet that reached us on a later day than the one they count on. */
  readonly lateBills: number;
}

export type SalesComparison =
  /** Not enough days yet: the period before began before the restaurant's first bill. */
  | { readonly kind: 'none' }
  | {
      /** Money kept now, against the period before. */
      readonly kind: 'more' | 'less' | 'same';
      /** How much more or less, never below zero. */
      readonly byPaise: number;
      /** `byPaise` as whole percent of what was kept then, never below zero. Null when what was kept in either period is zero or less. */
      readonly percent: number | null;
      readonly keptThenPaise: number;
      /** The whole period before this one. */
      readonly from: string;
      readonly to: string;
      /** It is only counted up to the same time, weekday or date as now, because this period isn't over. */
      readonly isSoFar: boolean;
    };

export interface DishSales {
  /** Only to tell rows apart. */
  readonly key: string;
  /** The latest on a bill of the period. */
  readonly name: string;
  readonly quantity: number;
  readonly paise: number;
  /** Most money first. Empty for a dish that was only sold without a size; among others, `''` is the ones without. */
  readonly sizes: readonly { readonly size: string; readonly quantity: number; readonly paise: number }[];
}

export interface CategorySales {
  readonly key: string;
  /** Null: not recorded. */
  readonly name: string | null;
  readonly quantity: number;
  readonly paise: number;
}

export interface HourSales {
  /** 0 to 23, by the restaurant's clock: 13 is from 1 to 2 pm. */
  readonly hour: number;
  readonly billedPaise: number;
  readonly billCount: number;
}

export interface DaySales {
  readonly day: string;
  readonly billedPaise: number;
  /** Given back that day, whichever day the bill is from. */
  readonly refundedPaise: number;
  readonly billCount: number;
  readonly lateBills: number;
}

export interface PlaceSales {
  /** Null: not recorded. */
  readonly source: OrderSource | null;
  readonly billedPaise: number;
}
