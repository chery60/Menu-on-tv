import { byPlaceLink, menuResponse } from '@/features/orders/guest-api';

/** The live menu behind a table's or the reception's QR code. */
export async function GET(request: Request, context: RouteContext<'/api/t/[link]/menu'>): Promise<Response> {
  const { link } = await context.params;
  return menuResponse(request, byPlaceLink(link));
}
