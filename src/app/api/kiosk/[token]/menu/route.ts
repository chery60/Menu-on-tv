import { guestAtKiosk } from '@/features/orders/guest';
import { KIOSK_GONE, menuResponse } from '@/features/orders/guest-api';

/** The live menu on a kiosk. Asking also says the kiosk is on. */
export async function GET(request: Request, context: RouteContext<'/api/kiosk/[token]/menu'>): Promise<Response> {
  const { token } = await context.params;
  return menuResponse(request, () => guestAtKiosk(token, new Date()), KIOSK_GONE);
}
