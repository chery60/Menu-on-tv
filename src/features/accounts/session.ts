import 'server-only';
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { connection } from 'next/server';
import { cache } from 'react';
import { COUNTER_COOKIE, LOCKED_COOKIE } from '@/features/counter/cookie';
import { endCounter } from '@/features/counter/counter-cookie';
import { goOut, stopCounter } from '@/features/counter/run';
import { lockedHere, whoIsIn, type AtCounter } from '@/features/counter/who-is-in';
import { hashSecret } from '@/features/screens/tokens';
import { SESSION_COOKIE } from './cookie';
import { getAccountsRepository, type Access } from './repository';
import { may, type Permission, type Who } from './permissions';
import type { Restaurant } from './schema';

/** The owner app's session: a random token in an HttpOnly cookie, stored on our side only as a hash. */

const TOKEN_SHAPE = /^[A-Za-z0-9_-]{43}$/;

export interface RestaurantAccess extends Access {
  readonly restaurant: Restaurant;
  readonly role: Who;
}

/** The shared counter this browser is, and who is in there (MT-118). Null for any other browser. */
const counterHere = cache(async (): Promise<AtCounter | null> => {
  const jar = await cookies();
  const token = jar.get(COUNTER_COOKIE)?.value;
  if (!token || !TOKEN_SHAPE.test(token)) return null;
  // Who is in goes by the clock.
  await connection();
  return whoIsIn(token, new Date(), jar.get(LOCKED_COOKIE) !== undefined);
});

export const isSharedCounter = async (): Promise<boolean> => (await counterHere()) !== null;

/** This counter asked while nobody is in, so it has internet and is locked: whoever was there before is out for good. Nothing for any other browser. */
export async function noteLocked(): Promise<void> {
  const counter = await counterHere();
  if (counter && !counter.person) await lockedHere(counter, new Date());
}

/** Whoever is in at a counter. Anyone can pick up a shared tablet, so an owner may do no more there than a manager. */
async function accessAt({ counterId, restaurantId, person }: AtCounter): Promise<Access | null> {
  const access = person && (await getAccountsRepository().memberAccess(restaurantId, person.userId, person.since));
  return access && { ...access, role: access.role === 'owner' ? 'manager' : access.role, counterId };
}

/** Who this request comes from, read once per request: whoever is in at a shared counter, and elsewhere whoever is signed in. */
export const currentAccess = cache(async (): Promise<Access | null> => {
  // Before the session: someone who signed in on the counter's browser would stay in whatever "Switch" says.
  const counter = await counterHere();
  if (counter) return accessAt(counter);
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  if (!token || !TOKEN_SHAPE.test(token)) return null;
  // Sessions expire by the clock, so this is request-time work, never part of a prerender.
  await connection();
  return getAccountsRepository().access(token, new Date());
});

export function hasRestaurant(access: Access | null): access is RestaurantAccess {
  return Boolean(access?.restaurant && access.role);
}

/** Where someone nobody knows yet says who they are: their name and PIN at a shared counter, and elsewhere a sign-in. */
export const entrance = async (nextPath: string): Promise<string> => `${(await isSharedCounter()) ? '/studio/counter' : '/sign-in'}?next=${encodeURIComponent(nextPath)}`;

/** Where a rep starts, and goes back to from anything a draft doesn't have (MT-35). */
export const DEMOS = '/studio/demos';

/** For owner app pages: someone with a restaurant, or a redirect to come in or to set one up. */
export async function requireRestaurant(nextPath: string): Promise<RestaurantAccess> {
  const access = await currentAccess();
  if (!access) redirect(await entrance(nextPath));
  if (!hasRestaurant(access)) redirect(access.user.rep ? DEMOS : '/studio/setup');
  return access;
}

/** The same for a page not everyone may open: someone who may not goes to `elsewhere`, which is a page that says so. */
export async function requirePermission(nextPath: string, permission: Permission, elsewhere = `/studio/closed?page=${encodeURIComponent(nextPath)}`): Promise<RestaurantAccess> {
  const access = await requireRestaurant(nextPath);
  if (!may(access.role, permission)) redirect(access.role === 'rep' ? DEMOS : elsewhere);
  return access;
}

/**
 * Signs someone in on this browser, once their code was right. A shared counter stops being one by it, so only an owner of
 * its restaurant can: for anyone else the session ends at once and it stays the counter. False then.
 */
export async function signInHere(access: Access | null, token: string, expiresAt: string): Promise<boolean> {
  const counter = await counterHere();
  if (counter) {
    if (!hasRestaurant(access) || access.restaurant.id !== counter.restaurantId || !may(access.role, 'orders.set-up')) {
      await getAccountsRepository().endSession(token);
      return false;
    }
    await stopCounter(counter.restaurantId, counter.counterId);
  }
  await endCounter();
  await startSession(token, expiresAt);
  return true;
}

async function startSession(token: string, expiresAt: string): Promise<void> {
  (await cookies()).set(SESSION_COOKIE, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    path: '/',
    expires: new Date(expiresAt),
  });
}

/**
 * Ends this browser's session and leaves its cookie, which no longer opens anything. For an action whose answer must
 * arrive: deleting a cookie makes Next.js re-render the page with it, and that redirects to sign-in. A route handler
 * passes the token from its request.
 */
export async function revokeSession(sent?: string): Promise<void> {
  const token = sent ?? (await cookies()).get(SESSION_COOKIE)?.value;
  if (token && TOKEN_SHAPE.test(token)) await getAccountsRepository().endSession(token);
}

/** This browser's session as we store it, to recognise the same browser when it comes back. */
export async function sessionHash(): Promise<string | undefined> {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  return token && hashSecret(token);
}

/** Signs this browser out: the cookie goes too, so a failed write can't leave someone signed in. At a shared counter whoever is in goes out. */
export async function endSession(): Promise<void> {
  const store = await cookies();
  const token = store.get(SESSION_COOKIE)?.value;
  store.delete(SESSION_COOKIE);
  if (token && TOKEN_SHAPE.test(token)) await getAccountsRepository().endSession(token);
  const counter = await counterHere();
  if (counter) await goOut(counter);
}
