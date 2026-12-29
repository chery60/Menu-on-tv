import 'server-only';
import { busy, fail, ok } from '@/lib/api-response';
import { BusyError } from '@/lib/lanes';
import { logger } from '@/lib/logger';
import { OrderingError } from './lifecycle';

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
    if (error instanceof OrderingError) return fail(error.message, 409);
    if (error instanceof BusyError) {
      logger.warn('orders.busy', { event });
      return busy(error.message);
    }
    logger.error(event, error);
    return fail('Something went wrong. Try again in a moment.', 500);
  }
}
