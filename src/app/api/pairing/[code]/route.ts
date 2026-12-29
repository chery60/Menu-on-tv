import { z } from 'zod';
import { fail, ok, readJson } from '@/lib/api-response';
import { logger } from '@/lib/logger';
import { RateLimiter } from '@/lib/rate-limit';
import { OrderingError } from '@/features/orders/lifecycle';
import { getOrderingRepository } from '@/features/orders/ordering-repository';
import { rateLimited } from '@/features/screens/live';
import { getScreensRepository } from '@/features/screens/repository';
import type { PairedDevice } from '@/features/screens/schema';
import { isPairingCode } from '@/features/screens/tokens';

const limiter = new RateLimiter(120, 60 * 1000);
// The secret travels in the body, never the URL, so it doesn't land in access logs.
const bodySchema = z.object({ deviceSecret: z.string().min(20).max(100) });

type Collected = { readonly status: 'waiting' | 'expired' | 'unknown' } | { readonly status: 'paired'; readonly token: string; readonly path: string };

const paired = (token: string, path: string): Collected => ({ status: 'paired', token, path: `${path}${token}` });

async function addDevice({ restaurantId, ...device }: PairedDevice, now: Date): Promise<Collected> {
  try {
    return paired(await getOrderingRepository().addDevice(restaurantId, device, now), device.kind === 'kiosk' ? '/kiosk/' : '/k/');
  } catch (error) {
    // Its stations were removed, or the last place was taken, after the owner entered the code: it starts over.
    if (error instanceof OrderingError) return { status: 'expired' };
    throw error;
  }
}

async function collect(code: string, deviceSecret: string, now: Date): Promise<Collected> {
  const result = await getScreensRepository().collectPairing(code, deviceSecret, now);
  if (result.status === 'paired') return paired(result.token, '/s/');
  return result.status === 'device' ? addDevice(result.device, now) : result;
}

/** The waiting screen checks in. Once the owner has entered its code, it receives its own link, once: a TV's, a kitchen display's or a kiosk's. */
export async function POST(request: Request, context: RouteContext<'/api/pairing/[code]'>): Promise<Response> {
  const limited = rateLimited(limiter, request, 'pair-poll');
  if (limited) return limited;
  const { code } = await context.params;
  const parsed = bodySchema.safeParse(await readJson(request));
  if (!isPairingCode(code) || !parsed.success) return fail('Send the pairing code and this screen’s secret.', 422);
  try {
    return ok(await collect(code, parsed.data.deviceSecret, new Date()));
  } catch (error) {
    logger.error('pairing.collect_failed', error);
    return fail('We couldn’t check the pairing. It will try again.', 500);
  }
}
