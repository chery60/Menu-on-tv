import 'server-only';
import { getRepsRepository } from '@/features/accounts/reps';
import { getAccountsRepository } from '@/features/accounts/repository';
import { DEFAULT_TIME_ZONE } from '@/features/accounts/schema';
import { getMenusRepository } from '@/features/menu/repository';
import { screenRestaurant } from '@/features/menu/to-screen';
import { getPromosRepository } from '@/features/promos/repository';
import { buildQrCodes } from '@/features/screen/qr';
import { fail } from '@/lib/api-response';
import { localClock } from '@/lib/local-date';
import { clientKey, type RateLimiter } from '@/lib/rate-limit';
import { buildBundle, type ScreenBundle } from './bundle';
import { getScreensRepository, type ResolvedScreen } from './repository';
import { LINK_WORDS, marked, type LinkAnswer } from './tv-answer';

/** Server helpers shared by the screen routes. */

const TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/;

export const LINK_GONE = 'This screen link no longer works. Open /pair on the TV to connect it again.';

/** The answer to a TV whose link isn't in use, saying whether we know that it was removed (tv-answer.ts). */
export async function linkGone(token: string, answer: (why: LinkAnswer) => Response): Promise<Response> {
  const why = isTokenShaped(token) && (await getScreensRepository().wasRemoved(token)) ? 'removed' : 'unknown';
  return marked(answer(why), why);
}

/** `linkGone` for the routes that answer JSON. */
export const linkGoneJson = (token: string): Promise<Response> => linkGone(token, (why) => fail(LINK_GONE, 404, [LINK_WORDS[why]]));

export function isTokenShaped(token: string): boolean {
  return TOKEN_PATTERN.test(token);
}

export interface LiveScreen extends ResolvedScreen {
  readonly bundle: ScreenBundle;
  /** The outlet's, which its hours and days go by. */
  readonly timeZone: string;
  /** A rep's demo TV: what it plays is no restaurant's (MT-35). */
  readonly isDemo?: true;
}

/**
 * The screen and its current bundle for a TV's token, or null if the link is unknown or revoked, or its
 * restaurant is gone. The bundle is the restaurant's own menu as guests should see it today; on a rep's demo TV, the menu
 * of the demo they are in, or the standby card.
 */
export async function loadLiveScreen(token: string, now = new Date()): Promise<LiveScreen | null> {
  if (!isTokenShaped(token)) return null;
  const resolved = await getScreensRepository().resolveToken(token);
  if (!resolved) return null;
  const own = await getAccountsRepository().restaurant(resolved.screen.restaurantId);
  const restaurant = own ?? (await getRepsRepository().showing(resolved.screen.restaurantId));
  if (restaurant === undefined) return null;
  if (!restaurant) return { ...resolved, timeZone: DEFAULT_TIME_ZONE, isDemo: true, bundle: buildBundle(resolved.screen, null, {}, now.getTime()) };
  const [menu, promos] = await Promise.all([getMenusRepository().get(restaurant.id, now), getPromosRepository().list(restaurant.id)]);
  const timeZone = restaurant.outlets[0].timeZone;
  const playing = screenRestaurant(restaurant, menu, localClock(now, timeZone), { promos, timeZone });
  return { ...resolved, timeZone, ...(own ? {} : { isDemo: true as const }), bundle: buildBundle(resolved.screen, playing, await buildQrCodes(playing), now.getTime()) };
}

export interface LinkGate {
  readonly link: string;
  /** Says the link no longer works. */
  readonly gone: string;
  readonly scope: string;
  readonly perAddress: RateLimiter;
  readonly perLink?: RateLimiter;
  readonly isShaped?: (link: string) => boolean;
}

/**
 * What every route behind a link asks before it reads anything: a 404 for a link that can't be real, then a 429 past the
 * address's limit, then past the link's own. Null lets the request in. Only a link of the right shape becomes a limiter's key.
 */
export function turnedAway(request: Request, { link, gone, scope, perAddress, perLink, isShaped = isTokenShaped }: LinkGate): Response | null {
  if (!isShaped(link)) return fail(gone, 404);
  return rateLimited(perAddress, request, scope) ?? (perLink ? rateLimited(perLink, request, scope, link) : null);
}

/**
 * A 429 with Retry-After when the caller is over its limit, otherwise null. Keyed by the caller's address,
 * or by `key` when given: screen routes limit each TV by its own link, because a restaurant's TVs share one address.
 */
export function rateLimited(limiter: RateLimiter, request: Request, scope = '', key?: string): Response | null {
  const result = limiter.take(`${scope}:${key ?? clientKey(request.headers)}`, Date.now());
  if (result.allowed) return null;
  const response = fail('Too many requests. Wait a moment and try again.', 429);
  response.headers.set('Retry-After', String(result.retryAfterSeconds));
  return response;
}
