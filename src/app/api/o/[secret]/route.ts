import { loadGuestOrder } from '@/features/orders/guest';
import { answer, ORDER_GONE } from '@/features/orders/order-api';
import { rateLimited } from '@/features/screens/live';
import { RateLimiter } from '@/lib/rate-limit';

const perLink = new RateLimiter(120, 60_000);
const perAddress = new RateLimiter(600, 60_000);

/** A guest's own order, by the secret only their phone has. */
export async function GET(request: Request, context: RouteContext<'/api/o/[secret]'>): Promise<Response> {
  const { secret } = await context.params;
  const limited = rateLimited(perAddress, request, 'order') ?? rateLimited(perLink, request, 'order', secret);
  return limited ?? answer('orders.status_failed', ORDER_GONE, () => loadGuestOrder(secret, new Date()));
}
