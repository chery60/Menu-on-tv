import 'server-only';
import { getOrderingRepository } from '@/features/orders/ordering-repository';
import { logger } from '@/lib/logger';
import { giverOf, lockOver, tap, whoIsAt } from './book';
import { getCounterRepository } from './repository';

/** Who a request from a shared counter comes from (MT-118), for `currentAccess`. It says who, never what they may do. */

export interface AtCounter {
  readonly counterId: string;
  readonly restaurantId: string;
  /** Null when nobody is in. `since`: when that person joined this restaurant. Someone who joined at another moment isn't them. */
  readonly person: { readonly userId: string; readonly since: string } | null;
}

/** Null when this browser isn't a counter, or an owner stopped it. Nobody is in while `isLocked`, which the browser says with `LOCKED_COOKIE`: the book may not know of it yet. */
export async function whoIsIn(token: string | undefined, now: Date, isLocked = false): Promise<AtCounter | null> {
  const found = token ? await getOrderingRepository().findCounter(token) : null;
  if (!found) return null;
  const { restaurantId, counterId } = found;
  return { counterId, restaurantId, person: isLocked ? null : whoIsAt(await getCounterRepository().book(restaurantId), counterId, now) };
}

/**
 * Whose a payment from a cut is, and its discount, or a cancelled order: the user id of the last one in with a PIN when the internet dropped,
 * by our own record. Null when nobody was, or when we can't tell. `offPaise`: what came off, or it isn't the same one.
 */
export const lastInWhenCut = async ({ restaurantId, counterId }: Pick<AtCounter, 'restaurantId' | 'counterId'>, key: string, offPaise: number, now: Date): Promise<string | null> => giverOf(await getCounterRepository().book(restaurantId), counterId, { key, offPaise }, now);

/** For a counter that is online and that nobody is in at any more: whoever was in before can't be the last one in for a cut later. Writes only when there is someone to put out. */
export async function lockedHere({ restaurantId, counterId }: Pick<AtCounter, 'restaurantId' | 'counterId'>, now: Date): Promise<void> {
  const books = getCounterRepository();
  try {
    const book = await books.book(restaurantId);
    if (lockOver(book, counterId, now) !== book) await books.update(restaurantId, (latest) => [lockOver(latest, counterId, now), null]);
  } catch (error) {
    logger.error('counter.lock_failed', error, { restaurantId, counterId });
  }
}

/** An action is a tap, so whoever is in stays in. A page that reads itself again isn't, and must not call this. The action goes on whatever happens here. */
export async function tapped({ restaurantId, counterId }: Pick<AtCounter, 'restaurantId' | 'counterId'>, now: Date): Promise<void> {
  try {
    await getCounterRepository().update(restaurantId, (book) => [tap(book, counterId, now), null]);
  } catch (error) {
    logger.error('counter.tap_failed', error, { restaurantId, counterId });
  }
}
