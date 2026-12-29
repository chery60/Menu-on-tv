import { loadGuestOrder } from '@/features/orders/guest';
import { ORDER_GONE } from '@/features/orders/order-api';
import { versionStream } from '@/features/orders/stream';
import { rateLimited } from '@/features/screens/live';
import { RateLimiter } from '@/lib/rate-limit';

// Streams reconnect about once a minute; the rest is room for a page that comes and goes.
const perLink = new RateLimiter(20, 60_000);
const perAddress = new RateLimiter(600, 60_000);

/** Tells a guest's page when their order changed. */
export async function GET(request: Request, context: RouteContext<'/api/o/[secret]/events'>): Promise<Response> {
  const { secret } = await context.params;
  const limited = rateLimited(perAddress, request, 'order-events') ?? rateLimited(perLink, request, 'order-events', secret);
  return limited ?? versionStream({ request, gone: ORDER_GONE, version: async () => (await loadGuestOrder(secret, new Date()))?.version ?? null });
}
