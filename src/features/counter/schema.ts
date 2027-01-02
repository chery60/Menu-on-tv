import { z } from 'zod';

/**
 * What is stored about PINs, wrong tries and who is in at each counter (MT-118), in a document of its own: a PIN's hash
 * can't come along with the team or the setup. Loose at every level, as everything we save again is (ADR-017).
 */

const lockSchema = z.looseObject({
  /** The try that made it, which takes it back when it turns out to be right. */
  by: z.string(),
  at: z.string(),
  until: z.string(),
});

const pinSchema = z.looseObject({
  /** New with every PIN: whoever came in with the one before is out. */
  id: z.string(),
  salt: z.string(),
  hash: z.string(),
  isFirst: z.boolean(),
  /** The day they joined, as in the team. Someone removed and added again has another, so this PIN isn't theirs any more. */
  since: z.string(),
  /** Tries since the last right one or the last lock, each counted before it is checked. */
  wrong: z.number().int().min(0),
  /** Oldest first. */
  locks: z.array(lockSchema),
});

const counterSchema = z.looseObject({
  /** `isPicking`: the first PIN was right, and they aren't in until they have one of their own. */
  visit: z.looseObject({ userId: z.string(), pinId: z.string(), isPicking: z.boolean() }).nullable(),
  tappedAt: z.string().nullable(),
  /** Every try of the last hour that wasn't right. */
  tries: z.array(z.looseObject({ id: z.string(), at: z.string() })),
  /** Oldest first, for a week, so an owner can see them. */
  locks: z.array(lockSchema),
  /** Discounts from a cut, each with who was in by our own record when we first heard of it: null for nobody. Kept for as long as a sale may be late. */
  cut: z.array(z.looseObject({ key: z.string(), offPaise: z.number().int(), userId: z.string().nullable(), at: z.string() })).default([]),
});

const bookSchema = z.looseObject({ pins: z.record(z.string(), pinSchema), counters: z.record(z.string(), counterSchema) });
export const counterFileSchema = z.looseObject({ version: z.literal(1), restaurants: z.record(z.string(), bookSchema) });

export type Lock = z.infer<typeof lockSchema>;
export type Pin = z.infer<typeof pinSchema>;
export type Counter = z.infer<typeof counterSchema>;
/** One restaurant's. */
export type Book = z.infer<typeof bookSchema>;
export type CounterFile = z.infer<typeof counterFileSchema>;
