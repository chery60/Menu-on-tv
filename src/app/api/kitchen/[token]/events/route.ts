import { checkInKitchen, findKitchen, loadBoard } from '@/features/orders/kitchen';
import { KITCHEN_GONE } from '@/features/orders/order-api';
import { versionStream } from '@/features/orders/stream';
import { rateLimited } from '@/features/screens/live';
import { RateLimiter } from '@/lib/rate-limit';

const perLink = new RateLimiter(20, 60_000);
const perAddress = new RateLimiter(600, 60_000);

/** Tells a kitchen display when its board changed, and keeps it counted as on while it listens. */
export async function GET(request: Request, context: RouteContext<'/api/kitchen/[token]/events'>): Promise<Response> {
  const { token } = await context.params;
  const limited = rateLimited(perAddress, request, 'kitchen-events') ?? rateLimited(perLink, request, 'kitchen-events', token);
  if (limited) return limited;
  return versionStream({
    request,
    gone: KITCHEN_GONE,
    version: async () => {
      const kitchen = await findKitchen(token);
      return kitchen ? (await loadBoard(kitchen, new Date())).version : null;
    },
    beat: async () => {
      const kitchen = await findKitchen(token);
      if (kitchen) await checkInKitchen(kitchen, new Date());
    },
  });
}
