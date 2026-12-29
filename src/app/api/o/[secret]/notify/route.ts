import { setGuestAlert } from '@/features/orders/guest';
import { OrderingError } from '@/features/orders/lifecycle';
import { answer, ORDER_GONE } from '@/features/orders/order-api';
import { pushTargetSchema, type PushTarget } from '@/features/orders/push-target';
import { turnedAway } from '@/features/screens/live';
import { describeIssues, fail, readJson } from '@/lib/api-response';
import { RateLimiter } from '@/lib/rate-limit';

const perAddress = new RateLimiter(60, 60_000);

const gate = (request: Request, secret: string): Response | null => turnedAway(request, { link: secret, gone: ORDER_GONE, scope: 'order-notify', perAddress });

const setAlert = (secret: string, target: PushTarget | null): Promise<Response> =>
  answer('orders.notify_failed', ORDER_GONE, async () => {
    const on = await setGuestAlert(secret, target, new Date());
    if (on === false && target) throw new OrderingError('This order is already finished.');
    return on === null ? null : { on: target !== null };
  });

/** "Notify me when it's ready": keeps the browser's push address with this order only, until it ends. */
export async function POST(request: Request, context: RouteContext<'/api/o/[secret]/notify'>): Promise<Response> {
  const { secret } = await context.params;
  const refusal = gate(request, secret);
  if (refusal) return refusal;
  const parsed = pushTargetSchema.safeParse(await readJson(request));
  if (!parsed.success) return fail('This browser’s notifications aren’t supported.', 422, describeIssues(parsed.error));
  return setAlert(secret, parsed.data);
}

export async function DELETE(request: Request, context: RouteContext<'/api/o/[secret]/notify'>): Promise<Response> {
  const { secret } = await context.params;
  return gate(request, secret) ?? setAlert(secret, null);
}
