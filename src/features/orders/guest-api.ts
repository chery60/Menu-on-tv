import 'server-only';
import { bundleEtag, isFresh } from '@/features/screens/bundle';
import { isTokenShaped, turnedAway } from '@/features/screens/live';
import { busy, describeIssues, fail, ok, readJson, type ApiResponse } from '@/lib/api-response';
import { BusyError } from '@/lib/lanes';
import { logger } from '@/lib/logger';
import { RateLimiter } from '@/lib/rate-limit';
import type { OrderRefusal, PlacedOrder } from './contract';
import { guestAtKiosk, guestByLink, loadGuestMenu, placeGuestOrder, type Guest } from './guest';
import { versionOf } from './guest-view';
import { placeOrderSchema } from './schema';

/** The menu and order routes, the same for a QR code's link and a kiosk's token. */

const MINUTE = 60_000;
const LINK_GONE = 'This QR code no longer works. Ask the staff for the menu.';
const KIOSK_GONE = 'This kiosk is no longer connected. Ask the staff.';

/** Per address only, and high: every phone in a café shares one, and each asks for the menu twice a minute. How many orders one QR code or kiosk can place is settled where they are stored. */
const menusPerAddress = new RateLimiter(3000, MINUTE);
const ordersPerAddress = new RateLimiter(600, MINUTE);

/** Where a request comes from: the link in its address, and who it belongs to. */
export interface Entrance {
  readonly link: string;
  readonly isShaped: (link: string) => boolean;
  readonly find: (link: string) => Promise<Guest | null>;
  readonly gone: string;
}

const PLACE_LINK = /^[A-Za-z0-9_-]{22,64}$/;

export const byPlaceLink = (link: string): Entrance => ({ link, isShaped: (typed) => PLACE_LINK.test(typed), find: guestByLink, gone: LINK_GONE });
export const byKioskToken = (link: string): Entrance => ({ link, isShaped: isTokenShaped, find: (token) => guestAtKiosk(token, new Date()), gone: KIOSK_GONE });

/** The live menu with an ETag, so a menu that hasn't changed costs the guest a few bytes. */
export async function menuResponse(request: Request, { link, isShaped, find, gone }: Entrance): Promise<Response> {
  const refusal = turnedAway(request, { link, isShaped, gone, scope: 'guest-menu', perAddress: menusPerAddress });
  if (refusal) return refusal;
  try {
    const guest = await find(link);
    const menu = guest && (await loadGuestMenu(guest, new Date()));
    if (!menu) return fail(gone, 404);
    const version = versionOf(menu);
    const headers = { ETag: bundleEtag(version), 'Cache-Control': 'private, no-cache' };
    if (isFresh(request.headers.get('if-none-match'), version)) return new Response(null, { status: 304, headers });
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

export async function orderResponse(request: Request, { link, isShaped, find, gone }: Entrance): Promise<Response> {
  const refusal = turnedAway(request, { link, isShaped, gone, scope: 'guest-order', perAddress: ordersPerAddress });
  if (refusal) return refusal;
  const parsed = placeOrderSchema.safeParse(await readJson(request));
  if (!parsed.success) return fail('Check your order and try again.', 422, describeIssues(parsed.error));
  const began = performance.now();
  try {
    const guest = await find(link);
    if (!guest) return fail(gone, 404);
    const outcome = await placeGuestOrder(guest, parsed.data, new Date());
    if (!outcome.ok) return refused(outcome.refusal);
    logger.info('orders.placed', { orderId: outcome.order.id, sourceId: outcome.order.sourceId, ms: Math.round(performance.now() - began) });
    return ok<PlacedOrder>({ number: outcome.order.number }, 201);
  } catch (error) {
    if (error instanceof BusyError) {
      logger.warn('orders.busy', { event: 'orders.place', ms: Math.round(performance.now() - began) });
      return busy('A lot of orders are coming in at once. Try again in a moment. It won’t order twice.');
    }
    logger.error('orders.place_failed', error);
    return fail('We couldn’t place your order. Try again, or order at the counter.', 500);
  }
}
