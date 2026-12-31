import { findKitchen, loadBoard, moveOrders } from '@/features/orders/kitchen';
import { answer, KITCHEN_GONE } from '@/features/orders/order-api';
import { kitchenMoveSchema } from '@/features/orders/schema';
import { turnedAway } from '@/features/screens/live';
import { describeIssues, fail, readJson } from '@/lib/api-response';
import { RateLimiter } from '@/lib/rate-limit';

const perLink = new RateLimiter(240, 60_000);
const perAddress = new RateLimiter(1200, 60_000);

/** One tap on a kitchen display, answered with the board as it is after it. */
export async function POST(request: Request, context: RouteContext<'/api/kitchen/[token]/moves'>): Promise<Response> {
  const { token } = await context.params;
  const refusal = turnedAway(request, { link: token, gone: KITCHEN_GONE, scope: 'kitchen-moves', perAddress, perLink });
  if (refusal) return refusal;
  const parsed = kitchenMoveSchema.safeParse(await readJson(request));
  // Staff give refunds from the owner app, where they are signed in. This link only opens a display.
  if (parsed.data?.type === 'refunded') return fail('Give refunds from Orders in the owner app.', 403);
  if (!parsed.success) return fail('That tap wasn’t understood. Reload this page and try again.', 422, describeIssues(parsed.error));
  return answer('orders.move_failed', KITCHEN_GONE, async () => {
    const kitchen = await findKitchen(token);
    if (!kitchen) return null;
    // A display has no person behind it, so its name goes on the record, and it cancels as it always has.
    await moveOrders(kitchen.restaurant, parsed.data, true, new Date(), { kind: 'display', name: kitchen.device.name });
    return loadBoard(kitchen, new Date());
  });
}
