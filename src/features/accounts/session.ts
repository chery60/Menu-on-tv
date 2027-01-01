import 'server-only';
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { connection } from 'next/server';
import { cache } from 'react';
import { hashSecret } from '@/features/screens/tokens';
import { SESSION_COOKIE } from './cookie';
import { getAccountsRepository, type Access } from './repository';
import { may, type Permission } from './permissions';
import type { Role } from './roles';
import type { Restaurant } from './schema';

/** The owner app's session: a random token in an HttpOnly cookie, stored on our side only as a hash. */

const TOKEN_SHAPE = /^[A-Za-z0-9_-]{43}$/;

export interface RestaurantAccess extends Access {
  readonly restaurant: Restaurant;
  readonly role: Role;
}

/** Who is signed in on this request, read once per request. */
export const currentAccess = cache(async (): Promise<Access | null> => {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  if (!token || !TOKEN_SHAPE.test(token)) return null;
  // Sessions expire by the clock, so this is request-time work, never part of a prerender.
  await connection();
  return getAccountsRepository().access(token, new Date());
});

export function hasRestaurant(access: Access | null): access is RestaurantAccess {
  return Boolean(access?.restaurant && access.role);
}

/** For owner app pages: someone signed in with a restaurant, or a redirect to sign in or to set one up. */
export async function requireRestaurant(nextPath: string): Promise<RestaurantAccess> {
  const access = await currentAccess();
  if (!access) redirect(`/sign-in?next=${encodeURIComponent(nextPath)}`);
  if (!hasRestaurant(access)) redirect('/studio/setup');
  return access;
}

/** The same for a page not everyone may open: someone who may not goes to `elsewhere`. */
export async function requirePermission(nextPath: string, permission: Permission, elsewhere = '/studio/orders'): Promise<RestaurantAccess> {
  const access = await requireRestaurant(nextPath);
  if (!may(access.role, permission)) redirect(elsewhere);
  return access;
}

export async function startSession(token: string, expiresAt: string): Promise<void> {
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

/** Signs this browser out: the cookie goes too, so a failed write can't leave someone signed in. */
export async function endSession(): Promise<void> {
  const store = await cookies();
  const token = store.get(SESSION_COOKIE)?.value;
  store.delete(SESSION_COOKIE);
  if (token && TOKEN_SHAPE.test(token)) await getAccountsRepository().endSession(token);
}
