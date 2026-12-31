import 'server-only';
import { getOrdersRepository } from '@/features/orders/orders-store';
import { getScreensRepository } from '@/features/screens/repository';
import type { PickupDesk } from './contract';
import { showingNumbers } from './ready';

/** For the keypad on Orders and the switches: what the restaurant's TVs show for pickup now. */
export async function loadPickupDesk(restaurantId: string, now: Date): Promise<PickupDesk> {
  const screens = getScreensRepository();
  const [mine, called, open] = await Promise.all([screens.listScreens(restaurantId), screens.calledNumbers(restaurantId), getOrdersRepository().open(restaurantId, now)]);
  return { screens: mine.map(({ id, name, readyNumbers = false }) => ({ id, name, readyNumbers })), showing: showingNumbers(open, called, now) };
}
