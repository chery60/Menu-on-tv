import { z } from 'zod';
import type { TeamMember } from '@/features/accounts/repository';

/**
 * The shared counter (MT-118): one browser an owner set up, and whoever tapped their name and typed their PIN there.
 * Safe to import in the browser. `client.ts` has what a page calls; the loaders are in `studio.ts`, the owner's actions in
 * `src/app/studio/counter/actions.ts`.
 *
 *   POST /api/studio/counter         makes this browser the counter: an owner with a PIN of their own. Signs them out here.
 *   POST /api/studio/counter/visit   one VisitRequest. 401: this browser isn't a counter, or not any more.
 *
 * Both are routes, not Server Actions: an action that sets a cookie makes Next read the page again, and what is on it under
 * the lock would go.
 */

/**
 * Where "Stop using this as the counter" on the lock goes: an owner signs in there with a code, and this browser is an
 * ordinary one with them signed in. What it hasn't sent stays. Everyone else at a counter who opens /sign-in gets the names.
 */
export const STOP_HERE_PATH = '/sign-in?counter=stop';

/** Nobody is in after this long without a tap. The server keeps to it as well, so a page that sleeps can't. */
export const LOCK_AFTER_MS = 15 * 60_000;

export const PIN_SHAPE = /^\d{4}$/;
const userId = z.string().min(1).max(64);
const pin = z.string().regex(PIN_SHAPE);

/** A payment from a cut: its key, and how much came off. 0 without a discount. Or an order cancelled in it: its secret's hash, and 0. */
const cutDiscountSchema = z.object({ key: z.string().min(1).max(64), offPaise: z.number().int().min(0) });
export type CutDiscount = z.infer<typeof cutDiscountSchema>;
export const MOST_CUT_DISCOUNTS = 500;

export const visitRequestSchema = z.discriminatedUnion('what', [
  z.object({ what: z.literal('enter'), userId, pin }),
  /** A PIN of their own, right after the first one an owner gave them let them this far. */
  z.object({ what: z.literal('pick-own'), userId, pin }),
  z.object({ what: z.literal('leave') }),
  /** Someone tapped lately. It keeps whoever is in, and never lets anyone in. */
  z.object({ what: z.literal('tapped') }),
  /** Back from a cut, with the payments taken and the orders cancelled in it (`tellCut`). We note who was in, before anyone comes in or goes out. */
  z.object({ what: z.literal('back'), discounts: z.array(cutDiscountSchema).max(MOST_CUT_DISCOUNTS) }),
]);
export type VisitRequest = z.infer<typeof visitRequestSchema>;

/** What four digits came to. `until` is ready to show: "4:15 pm". */
export const pinAnswerSchema = z.discriminatedUnion('status', [
  z.object({ status: z.literal('in') }),
  /** It was the first PIN: nobody is in until they picked their own. */
  z.object({ status: z.literal('pick-own') }),
  /** Also for someone who isn't there or has no PIN. */
  z.object({ status: z.literal('wrong'), oneLeft: z.boolean() }),
  z.object({ status: z.enum(['locked', 'device-locked']), until: z.string() }),
]);
export type PinAnswer = z.infer<typeof pinAnswerSchema>;

/** Someone who can be in at the counter. Never one without a name: we would have to show their number on a locked screen. */
export interface NameTag {
  readonly userId: string;
  readonly name: string;
  readonly job: TeamMember['role'];
  readonly hasPin: boolean;
}

/** `loadCounter`, for the lock on every page of a counter. Null when this browser isn't one. */
export interface CounterPage {
  readonly restaurant: string;
  /** In the order they were added. */
  readonly people: readonly NameTag[];
  readonly here: { readonly userId: string; readonly name: string } | null;
}

/** `loadPins`, for People: by user id. Someone who isn't in it has no PIN. */
export type PinsPage = Readonly<Record<string, PinState>>;
export interface PinState {
  /** `first`: an owner made it, and they haven't picked their own yet. */
  readonly pin: 'first' | 'own';
  /** "5 wrong PINs at 4:10 pm. Locked until 4:15 pm.", for a week or until a new PIN. */
  readonly trouble?: string;
}

/** `loadCounters`, for Orders setup: the browsers that are a counter, so a lost one can be stopped. */
export interface CounterRow {
  readonly counterId: string;
  readonly createdAt: string;
  /** The last tap we know of, or null. */
  readonly usedAt: string | null;
  /** "20 wrong PINs at 4:10 pm. Locked until 4:25 pm.", for a week. */
  readonly trouble?: string;
}
