import { gate } from '@/app/studio/guard';
import { endSession } from '@/features/accounts/session';
import { keepCounter } from '@/features/counter/counter-cookie';
import { getCounterRepository } from '@/features/counter/repository';
import { pinOf } from '@/features/counter/book';
import { OrderingError } from '@/features/orders/lifecycle';
import { getOrderingRepository } from '@/features/orders/ordering-repository';
import { getAccountsRepository } from '@/features/accounts/repository';
import { fail, ok } from '@/lib/api-response';
import { logger } from '@/lib/logger';
import { isSameOrigin } from '@/lib/origin';

/** Makes this browser the shared counter (MT-118): see `contract.ts`. */
export async function POST(request: Request): Promise<Response> {
  if (!(await isSameOrigin(request))) return fail('Send this from MenuOnTV itself.', 403);
  const checked = await gate('orders.set-up');
  if (!checked.ok) return fail(checked.message, checked.status);
  const { restaurant, user } = checked.access;
  try {
    const [{ members }, book] = await Promise.all([getAccountsRepository().team(restaurant.id), getCounterRepository().book(restaurant.id)]);
    // Without one they couldn't open it again themselves.
    if (!pinOf(book, user.id, members.find(({ userId }) => userId === user.id)?.addedAt)) return fail('Pick your own PIN first.', 409);
    const token = await getOrderingRepository().addCounter(restaurant.id, new Date());
    // Nobody works under the owner's sign-in from here on.
    await endSession();
    await keepCounter(token);
    return ok({});
  } catch (error) {
    if (error instanceof OrderingError) return fail(error.message, 409);
    logger.error('counter.set_up_failed', error, { restaurantId: restaurant.id });
    return fail('We couldn’t make this the counter. Try again.', 500);
  }
}
