import { guestAtKiosk } from '@/features/orders/guest';
import { KIOSK_GONE, orderResponse } from '@/features/orders/guest-api';

/** Places a takeaway order from a kiosk. */
export async function POST(request: Request, context: RouteContext<'/api/kiosk/[token]/orders'>): Promise<Response> {
  const { token } = await context.params;
  return orderResponse(request, token, () => guestAtKiosk(token, new Date()), KIOSK_GONE);
}
