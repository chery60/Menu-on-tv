import { NextRequest } from 'next/server';
import { z } from 'zod';
import { SESSION_COOKIE } from '@/features/accounts/cookie';
import { revokeSession } from '@/features/accounts/session';
import { COUNTER_COOKIE } from '@/features/counter/cookie';
import { stopCounter } from '@/features/counter/run';
import { fail, ok, readJson } from '@/lib/api-response';
import { logger } from '@/lib/logger';
import { RateLimiter } from '@/lib/rate-limit';
import { OrderingError } from '@/features/orders/lifecycle';
import { getOrderingRepository, type OrderingRepository } from '@/features/orders/ordering-repository';
import { rateLimited } from '@/features/screens/live';
import { getScreensRepository } from '@/features/screens/repository';
import type { PairedDevice } from '@/features/screens/schema';
import { isPairingCode, secretMatches } from '@/features/screens/tokens';

const limiter = new RateLimiter(120, 60 * 1000);
// The secret travels in the body, never the URL, so it doesn't land in access logs.
const bodySchema = z.object({ deviceSecret: z.string().min(20).max(100) });

type Collected = { readonly status: 'waiting' | 'expired' | 'unknown' } | { readonly status: 'paired'; readonly token: string; readonly path: string };

const paired = (token: string, path: string): Collected => ({ status: 'paired', token, path: `${path}${token}` });

/** What this browser was until now. */
interface Before {
  readonly session: string | undefined;
  readonly counter: Awaited<ReturnType<OrderingRepository['findCounter']>>;
}

async function addDevice({ restaurantId, claimedBy, ...device }: PairedDevice, { session, counter }: Before, now: Date): Promise<Collected> {
  // Guests and cooks use another screen from now on, so nobody stays signed in on it. The browser that entered the code
  // is the owner's own: ending its session would sign them out of the Orders page they are looking at.
  if (session && !(claimedBy && secretMatches(session, claimedBy))) await revokeSession(session);
  // Nor is it a shared counter any more: a guest at a kiosk must not find the names of who works here.
  if (counter) await stopCounter(counter.restaurantId, counter.counterId);
  try {
    return paired(await getOrderingRepository().addDevice(restaurantId, device, now), device.kind === 'kiosk' ? '/kiosk/' : '/k/');
  } catch (error) {
    // Its stations were removed, or the last place was taken, after the owner entered the code: it starts over.
    if (error instanceof OrderingError) return { status: 'expired' };
    throw error;
  }
}

async function collect(code: string, deviceSecret: string, before: Before, now: Date): Promise<Collected> {
  // While it is a shared counter, no other restaurant can make it something else.
  const result = await getScreensRepository().collectPairing(code, deviceSecret, now, before.counter?.restaurantId);
  if (result.status === 'paired') return paired(result.token, '/s/');
  return result.status === 'device' ? addDevice(result.device, before, now) : result;
}

/** The waiting screen checks in. Once the owner has entered its code, it receives its own link, once: a TV's, a kitchen display's or a kiosk's. */
export async function POST(request: Request, context: RouteContext<'/api/pairing/[code]'>): Promise<Response> {
  const limited = rateLimited(limiter, request, 'pair-poll');
  if (limited) return limited;
  const { code } = await context.params;
  const parsed = bodySchema.safeParse(await readJson(request));
  if (!isPairingCode(code) || !parsed.success) return fail('Send the pairing code and this screen’s secret.', 422);
  const { cookies } = new NextRequest(request.url, { headers: request.headers });
  const counterKey = cookies.get(COUNTER_COOKIE)?.value;
  try {
    const before = { session: cookies.get(SESSION_COOKIE)?.value, counter: counterKey ? await getOrderingRepository().findCounter(counterKey) : null };
    return ok(await collect(code, parsed.data.deviceSecret, before, new Date()));
  } catch (error) {
    logger.error('pairing.collect_failed', error);
    return fail('We couldn’t check the pairing. It will try again.', 500);
  }
}
