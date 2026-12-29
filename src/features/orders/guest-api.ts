import 'server-only';
import { bundleEtag, isFresh } from '@/features/screens/bundle';
import { rateLimited } from '@/features/screens/live';
import { describeIssues, fail, ok, readJson, type ApiResponse } from '@/lib/api-response';
import { logger } from '@/lib/logger';
import { RateLimiter } from '@/lib/rate-limit';
import type { OrderRefusal, PlacedOrder } from './contract';
import { loadGuestMenu, placeGuestOrder, type Guest } from './guest';
import { versionOf } from './guest-view';
import { placeOrderSchema } from './schema';

/** The menu and order routes, the same for a QR code's link and a kiosk's token. */

const MINUTE = 60_000;
export const LINK_GONE = 'This QR code no longer works. Ask the staff for the menu.';
export const KIOSK_GONE = 'This kiosk is no longer connected. Ask the staff.';

/** Per address only, and high: every phone in a café shares one. Orders are also limited per link, above the caps. */
const menusPerAddress = new RateLimiter(600, MINUTE);
const ordersPerAddress = new RateLimiter(600, MINUTE);
const ordersPerLink = new RateLimiter(60, MINUTE);

/** The live menu with an ETag. A 304 costs the guest a few bytes and counts against no limit. */
export async function menuResponse(request: Request, find: () => Promise<Guest | null>, gone: string): Promise<Response> {
  try {
    const guest = await find();
    const menu = guest && (await loadGuestMenu(guest, new Date()));
    const version = versionOf(menu);
    const headers = { ETag: bundleEtag(version), 'Cache-Control': 'private, no-cache' };
    if (menu && isFresh(request.headers.get('if-none-match'), version)) return new Response(null, { status: 304, headers });
    const limited = rateLimited(menusPerAddress, request, 'guest-menu');
    if (limited) return limited;
    if (!menu) return fail(gone, 404);
    const response = ok(menu);
    Object.entries(headers).forEach(([key, value]) => response.headers.set(key, value));
    return response;
  } catch (error) {
    logger.error('orders.menu_failed', error);
    return fail('We couldn’t load the menu. Try again in a moment.', 500);
  }
}

function refused(refusal: OrderRefusal): Response {
  const body: ApiResponse<never> & { readonly refusal: OrderRefusal } = { success: false, error: refusal.message, refusal };
  return Response.json(body, { status: 409 });
}

export async function orderResponse(request: Request, key: string, find: () => Promise<Guest | null>, gone: string): Promise<Response> {
  const limited = rateLimited(ordersPerAddress, request, 'guest-order') ?? rateLimited(ordersPerLink, request, 'guest-order', key);
  if (limited) return limited;
  const parsed = placeOrderSchema.safeParse(await readJson(request));
  if (!parsed.success) return fail('Check your order and try again.', 422, describeIssues(parsed.error));
  try {
    const guest = await find();
    if (!guest) return fail(gone, 404);
    const outcome = await placeGuestOrder(guest, parsed.data, new Date());
    if (!outcome.ok) return refused(outcome.refusal);
    logger.info('orders.placed', { orderId: outcome.order.id, sourceId: outcome.order.sourceId });
    return ok<PlacedOrder>({ number: outcome.order.number }, 201);
  } catch (error) {
    logger.error('orders.place_failed', error);
    return fail('We couldn’t place your order. Try again, or order at the counter.', 500);
  }
}
