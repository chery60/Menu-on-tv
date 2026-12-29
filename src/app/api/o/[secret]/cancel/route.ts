import { cancelGuestOrder } from '@/features/orders/guest';
import { answer, ORDER_GONE } from '@/features/orders/order-api';
import { turnedAway } from '@/features/screens/live';
import { RateLimiter } from '@/lib/rate-limit';

const perAddress = new RateLimiter(60, 60_000);

/** The guest cancels, while the kitchen hasn't started. */
export async function POST(request: Request, context: RouteContext<'/api/o/[secret]/cancel'>): Promise<Response> {
  const { secret } = await context.params;
  return turnedAway(request, { link: secret, gone: ORDER_GONE, scope: 'order-cancel', perAddress }) ?? answer('orders.cancel_failed', ORDER_GONE, () => cancelGuestOrder(secret, new Date()));
}
