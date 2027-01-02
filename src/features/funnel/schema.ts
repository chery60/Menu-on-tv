import { z } from 'zod';

/**
 * The owner funnel's data (MT-36): when each restaurant first reached each step, and on which days it was used and how.
 * Only ids, step names, India-time days and times: no names, phone numbers, emails or addresses, no counts or amounts,
 * and nothing about guests. Restaurant names are joined from accounts on the team page.
 */

/** In funnel order. */
export const FUNNEL_STEPS = ['signed-up', 'set-up', 'menu', 'look', 'tv', 'on-air', 'paid'] as const;
export type FunnelStep = (typeof FUNNEL_STEPS)[number];

/** `change`: the menu, promos, TVs or setup. `quick`: a quick action (MT-25), which is a change too. `sale`: an order or a payment. */
export type Activity = 'change' | 'quick' | 'sale';

/** Restaurants that found us themselves. MT-35 adds each rep's id as a channel. */
export const OWN_CHANNEL = 'own';

/** Every day and time in the funnel is India time (the PRD's rule). */
export const FUNNEL_TIME_ZONE = 'Asia/Kolkata';

const id = z.string().min(1).max(64);
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

// Steps and marks are read by any name, and fields we don't know are kept, so an older version can still read and write the file (ADR-017).
const restaurantSchema = z.looseObject({
  channel: id,
  test: z.boolean(),
  steps: z.record(z.string(), z.string()),
  active: z.record(day, z.record(z.string(), z.boolean())),
});

export const funnelFileSchema = z.looseObject({
  version: z.literal(1),
  signups: z.record(id, z.string()),
  restaurants: z.record(id, restaurantSchema),
});

export type DayMarks = Readonly<Partial<Record<Activity, boolean>>>;

export interface FunnelRestaurant {
  readonly channel: string;
  /** Marked as one of MenuOnTV's own test or demo restaurants in the team area: left out of every count. */
  readonly test: boolean;
  /** When each step first happened, as an ISO time. */
  readonly steps: Readonly<Partial<Record<FunnelStep, string>>>;
  /** By India-time day (YYYY-MM-DD). */
  readonly active: Readonly<Record<string, DayMarks>>;
}

export interface FunnelFile {
  readonly version: 1;
  /** People who signed up and haven't set up a restaurant yet: their random user id and when they signed up. */
  readonly signups: Readonly<Record<string, string>>;
  readonly restaurants: Readonly<Record<string, FunnelRestaurant>>;
}
