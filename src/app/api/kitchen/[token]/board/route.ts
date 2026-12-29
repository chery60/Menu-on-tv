import { checkInKitchen, findKitchen, loadBoard } from '@/features/orders/kitchen';
import { answer, KITCHEN_GONE } from '@/features/orders/order-api';
import { rateLimited } from '@/features/screens/live';
import { RateLimiter } from '@/lib/rate-limit';

const perLink = new RateLimiter(240, 60_000);
const perAddress = new RateLimiter(1200, 60_000);

/** A kitchen display's board. Asking also says the display is on, which is what keeps ordering open. */
export async function GET(request: Request, context: RouteContext<'/api/kitchen/[token]/board'>): Promise<Response> {
  const { token } = await context.params;
  const limited = rateLimited(perAddress, request, 'kitchen-board') ?? rateLimited(perLink, request, 'kitchen-board', token);
  return (
    limited ??
    answer('orders.board_failed', KITCHEN_GONE, async () => {
      const kitchen = await findKitchen(token);
      if (!kitchen) return null;
      const now = new Date();
      await checkInKitchen(kitchen, now);
      return loadBoard(kitchen, now);
    })
  );
}
