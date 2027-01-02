import 'server-only';
import { sharedReads } from '@/features/orders/live-reads';
import type { Order } from '@/features/orders/schema';
import { averageMinutes, isInKitchen } from '@/features/orders/wait';
import type { ResolvedScreen } from '@/features/screens/repository';
import type { PickupMessage } from './message';
import { numbersForTv, showingNumbers } from './ready';

/** Orders with the kitchen before a TV says how long new ones take. */
const BUSY_FROM = 5;

/** What a TV with the strip on is told. All of a restaurant's TVs share the reads. */
export async function loadPickup({ screen, called }: Pick<ResolvedScreen, 'screen' | 'called'>, now: Date): Promise<PickupMessage> {
  const open = await sharedReads(now).open(screen.restaurantId);
  return { numbers: numbersForTv(showingNumbers(open, called, now)), waitMinutes: await waitNow(screen.restaurantId, open, now), now: now.getTime() };
}

async function waitNow(restaurantId: string, open: readonly Order[], now: Date): Promise<number | null> {
  if (open.filter((order) => isInKitchen(order) && !order.test).length < BUSY_FROM) return null;
  const read = sharedReads(now);
  const [ordering, finished] = await Promise.all([read.ordering(restaurantId), read.finished(restaurantId)]);
  return ordering.tellWait ? averageMinutes([...open, ...finished], now) : null;
}
