import { findKitchen, loadBoard, moveOrders } from '@/features/orders/kitchen';
import { answer, KITCHEN_GONE } from '@/features/orders/order-api';
import { kitchenMoveSchema } from '@/features/orders/schema';
import { rateLimited } from '@/features/screens/live';
import { describeIssues, fail, readJson } from '@/lib/api-response';
import { RateLimiter } from '@/lib/rate-limit';

const perLink = new RateLimiter(240, 60_000);
const perAddress = new RateLimiter(1200, 60_000);

/** One tap on a kitchen display, answered with the board as it is after it. */
export async function POST(request: Request, context: RouteContext<'/api/kitchen/[token]/moves'>): Promise<Response> {
  const { token } = await context.params;
  const limited = rateLimited(perAddress, request, 'kitchen-moves') ?? rateLimited(perLink, request, 'kitchen-moves', token);
  if (limited) return limited;
  const parsed = kitchenMoveSchema.safeParse(await readJson(request));
  if (!parsed.success) return fail('That tap wasn’t understood. Reload this page and try again.', 422, describeIssues(parsed.error));
  return answer('orders.move_failed', KITCHEN_GONE, async () => {
    const kitchen = await findKitchen(token);
    if (!kitchen) return null;
    await moveOrders(kitchen.restaurant, parsed.data, new Date());
    return loadBoard(kitchen, new Date());
  });
}
