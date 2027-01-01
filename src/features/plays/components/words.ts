import type { PlayedKind } from '../plays-contract';

/** What the report says about plays (MT-31). A play is a slide shown to its end: never a person, a view or an impression. */

export const countText = (count: number): string => count.toLocaleString('en-IN');
export const playsText = (count: number): string => `${countText(count)} ${count === 1 ? 'play' : 'plays'}`;

/** What a row is, where its name doesn't say. */
export const KIND_NOTES: Readonly<Record<PlayedKind, string>> = {
  promo: 'Promo',
  dish: 'Dish on its own slide',
  ad: 'Ad',
  special: 'Whichever dish you picked each day',
  menu: 'All menu pages',
};

/** The TVs tab's line about the week. Null is a count we couldn't read. */
export function entryText(plays: number | null): string {
  if (plays === null) return 'How many times each promo and dish showed.';
  return plays === 0 ? 'Counts start when a TV is on air.' : `${playsText(plays)} in the last 7 days.`;
}
