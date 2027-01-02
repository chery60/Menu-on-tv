import 'server-only';
import { bundleEtag, isFresh } from '@/features/screens/bundle';
import { busy, fail, ok, type ApiResponse } from '@/lib/api-response';
import { BusyError } from '@/lib/lanes';
import { logger } from '@/lib/logger';
import type { OrderRefusal } from './contract';
import { OrderingError } from './lifecycle';
import type { SaleRefusal } from './offline-contract';

export const ORDER_GONE = 'This order link no longer works. Ask the staff if you need help.';
export const KITCHEN_GONE = 'This kitchen display is no longer connected. Open /pair on it to connect it again.';

/** Runs a route that answers with data, null for a dead link, or a problem the person can act on (409). */
export async function answer<T>(event: string, gone: string, run: () => Promise<T | null>): Promise<Response> {
  try {
    const data = await run();
    if (data === null) return fail(gone, 404);
    const response = ok(data);
    response.headers.set('Cache-Control', 'no-store');
    return response;
  } catch (error) {
    return failure(event, error);
  }
}

/** A problem the person can act on (409), too much at once (503), or a fault, which is logged (500). */
export function failure(event: string, error: unknown): Response {
  if (error instanceof OrderingError) return error.refusal ? refused(error.message, error.refusal) : fail(error.message, 409);
  if (error instanceof BusyError) {
    logger.warn('orders.busy', { event });
    return busy(error.message);
  }
  logger.error(event, error);
  return fail('Something went wrong. Try again in a moment.', 500);
}

/** A 409 whose details the page can act on, beside the message. */
export function refused(message: string, refusal: OrderRefusal | SaleRefusal): Response {
  const body: ApiResponse<never> & { readonly refusal: OrderRefusal | SaleRefusal } = { success: false, error: message, refusal };
  return Response.json(body, { status: 409 });
}

/** The data with an ETag, or a 304 for whoever has this version already, so asking again costs a few bytes. */
export function versioned(request: Request, version: string, data: unknown, more: Readonly<Record<string, string>> = {}): Response {
  const headers = { ETag: bundleEtag(version), 'Cache-Control': 'private, no-cache', ...more };
  if (isFresh(request.headers.get('if-none-match'), version)) return new Response(null, { status: 304, headers });
  const response = ok(data);
  Object.entries(headers).forEach(([key, value]) => response.headers.set(key, value));
  return response;
}
