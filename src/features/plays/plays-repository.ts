import type { PlayedHour } from './schema';

/** Storage boundary for what TVs played (ADR-018): a table on Netlify, a JSON file here. */

/** Page loads one TV link may have in one hour. A TV that restarts more often than this isn't counted past it. */
export const MAX_RUNS_PER_HOUR = 20;
const KEEP_MS = 90 * 24 * 60 * 60_000;

/** Hours that started before this are deleted. */
export const oldestKept = (now: Date): string => new Date(now.getTime() - KEEP_MS).toISOString();

export interface PlaysRepository {
  /**
   * Keeps the later copy of each hour, so the same one twice, or an old one after a new one, changes nothing.
   * Answers how many hours were over the limit for their link.
   */
  save(hours: readonly PlayedHour[]): Promise<number>;
  /** The hours that started from then on. */
  read(restaurantId: string, from: Date): Promise<readonly PlayedHour[]>;
  /** All plays from then on. */
  total(restaurantId: string, from: Date): Promise<number>;
  sweep(now: Date): Promise<void>;
  removeRestaurant(restaurantId: string): Promise<void>;
}
