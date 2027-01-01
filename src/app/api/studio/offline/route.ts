import { gate } from '@/app/studio/guard';
import { isSharedCounter, noteLocked } from '@/features/accounts/session';
import { may, refusalOf, SALE_NEEDS } from '@/features/accounts/permissions';
import { NOBODY_IN, NOT_ALLOWED, offlineSendSchema, SERVER_TIME_HEADER } from '@/features/orders/offline-contract';
import { wasCounter } from '@/features/counter/counter-cookie';
import { offlineSnapshotFor, recordSale } from '@/features/orders/offline-sales';
import { failure, versioned } from '@/features/orders/order-api';
import { getOrdersRepository } from '@/features/orders/orders-store';
import { rateLimited } from '@/features/screens/live';
import { describeIssues, fail, ok, readJson, type ApiResponse } from '@/lib/api-response';
import { logger } from '@/lib/logger';
import { isSameOrigin } from '@/lib/origin';
import { RateLimiter } from '@/lib/rate-limit';

/** Selling without internet (MT-115): what every answer means is in `offline-contract.ts`. */

/** A day's sales can come from several devices at once, one after another. */
const sales = new RateLimiter(1200, 60_000);

/** Nobody is signed in, nobody is in at the counter, or it isn't part of their job: the device must never take one for another. */
async function turnedAway({ message, status }: { readonly message: string; readonly status: 401 | 403 }): Promise<Response> {
  if (status === 401 && !(await isSharedCounter())) return fail(message, status);
  const body: ApiResponse<never> & { readonly code: string } = { success: false, error: message, code: status === 401 ? NOBODY_IN : NOT_ALLOWED };
  return Response.json(body, { status });
}

export async function GET(request: Request): Promise<Response> {
  const checked = await gate('offline.sell');
  if (!checked.ok) {
    await noteLocked();
    return turnedAway(checked);
  }
  const now = new Date();
  try {
    const snapshot = await offlineSnapshotFor(checked.access, now);
    return versioned(request, snapshot.version, snapshot, { [SERVER_TIME_HEADER]: now.toISOString() });
  } catch (error) {
    return failure('orders.offline_snapshot_failed', error);
  }
}

/**
 * Whether our server works, for a page that asks before each refresh (`internet.ts`): so it reads little, and answers
 * nothing but yes. It comes by itself, so it is no tap, and it puts nobody out at a shared counter.
 */
export async function HEAD(): Promise<Response> {
  const checked = await gate('offline.sell');
  if (!checked.ok) return turnedAway(checked);
  try {
    // For no order at all: it only shows whether orders can be read.
    await getOrdersRepository().byIds(checked.access.restaurant.id, [], new Date());
    return ok(null);
  } catch (error) {
    return failure('orders.offline_check_failed', error);
  }
}

export async function POST(request: Request): Promise<Response> {
  if (!(await isSameOrigin(request))) return fail('Send this from MenuOnTV itself.', 403);
  const checked = await gate('offline.sell');
  if (!checked.ok) return turnedAway(checked);
  const { restaurant, role, user, counterId } = checked.access;
  const refusal = rateLimited(sales, request, 'offline-sale', restaurant.id);
  if (refusal) return refusal;
  const parsed = offlineSendSchema.safeParse(await readJson(request));
  if (!parsed.success) return fail('We can’t read this sale.', 422, describeIssues(parsed.error));
  if (parsed.data.restaurantId !== restaurant.id) return fail('This was sold at another restaurant. Sign in there to send it.', 403);
  const needs = SALE_NEEDS[parsed.data.sale.kind];
  if (!may(role, needs)) return turnedAway({ message: refusalOf(needs), status: 403 });
  // Only whoever is signed in can allow something: a device may name anyone.
  const allowedById = parsed.data.allowedById === user.id ? user.id : undefined;
  try {
    const response = ok(await recordSale(restaurant, { ...parsed.data, allowedById }, may(role, 'bills.discount'), new Date(), { sentById: user.id, counterId, wasCounter: await wasCounter(counterId) }));
    response.headers.set(SERVER_TIME_HEADER, new Date().toISOString());
    return response;
  } catch (error) {
    return failure('orders.offline_failed', error);
  }
}

/** Whether whoever is signed in may put a sale under "Needs a look" away. The device asks before it does. */
export async function DELETE(request: Request): Promise<Response> {
  if (!(await isSameOrigin(request))) return fail('Send this from MenuOnTV itself.', 403);
  const checked = await gate('offline.sort-out');
  if (!checked.ok) return turnedAway(checked);
  logger.info('orders.offline_sorted_out', { restaurantId: checked.access.restaurant.id });
  return ok(null);
}
