import 'server-only';
import { getOrderingRepository } from '@/features/orders/ordering-repository';
import { logger } from '@/lib/logger';
import { tap, whoIsAt } from './book';
import { getCounterRepository } from './repository';

/** Who a request from a shared counter comes from (MT-118), for `currentAccess`. It says who, never what they may do. */

export interface AtCounter {
  readonly counterId: string;
  readonly restaurantId: string;
  /** Null when nobody is in. `since`: when that person joined this restaurant. Someone who joined at another moment isn't them. */
  readonly person: { readonly userId: string; readonly since: string } | null;
}

/** Null when this browser isn't a counter, or an owner stopped it. */
export async function whoIsIn(token: string | undefined, now: Date): Promise<AtCounter | null> {
  const found = token ? await getOrderingRepository().findCounter(token) : null;
  if (!found) return null;
  const { restaurantId, counterId } = found;
  return { counterId, restaurantId, person: whoIsAt(await getCounterRepository().book(restaurantId), counterId, now) };
}

/** An action is a tap, so whoever is in stays in. A page that reads itself again isn't, and must not call this. The action goes on whatever happens here. */
export async function tapped({ restaurantId, counterId }: Pick<AtCounter, 'restaurantId' | 'counterId'>, now: Date): Promise<void> {
  try {
    await getCounterRepository().update(restaurantId, (book) => [tap(book, counterId, now), null]);
  } catch (error) {
    logger.error('counter.tap_failed', error, { restaurantId, counterId });
  }
}
