import { guestByLink } from '@/features/orders/guest';
import { LINK_GONE, orderResponse } from '@/features/orders/guest-api';

/** Places a guest's order from a table or the reception. */
export async function POST(request: Request, context: RouteContext<'/api/t/[link]/orders'>): Promise<Response> {
  const { link } = await context.params;
  return orderResponse(request, link, () => guestByLink(link), LINK_GONE);
}
