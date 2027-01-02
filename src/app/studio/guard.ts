import 'server-only';
import { refresh } from 'next/cache';
import { headers } from 'next/headers';
import { DEMO_PARAM } from '@/features/accounts/demo-param';
import { AccountsLimitError } from '@/features/accounts/repository';
import { may, refusalOf, type Permission } from '@/features/accounts/permissions';
import { currentAccess, hasRestaurant, isSharedCounter, type RestaurantAccess } from '@/features/accounts/session';
import { tapped } from '@/features/counter/who-is-in';
import type { User } from '@/features/accounts/schema';
import { recordActivity } from '@/features/funnel/record';
import type { Activity } from '@/features/funnel/schema';
import { MenuEditError } from '@/features/menu/edit';
import { PhotoRejectedError } from '@/features/menu/photos';
import { OrderingError } from '@/features/orders/lifecycle';
import { PromoError } from '@/features/promos/repository';
import { ScreensLimitError } from '@/features/screens/repository';
import { BusyError } from '@/lib/lanes';
import { logger } from '@/lib/logger';
import type { ActionState } from './action-state';

/**
 * Every owner app action starts here. Server Actions can be called from any page, so each one checks who is
 * signed in, that they work at a restaurant, and that they may do it (`permissions.ts`), before touching data.
 */

export const SIGN_IN_AGAIN = 'You’ve been signed out. Sign in again, then try again.';
/** At a shared counter that nobody is in at (MT-118). */
export const NOBODY_IN = 'Nobody is in here. Tap your name first, then try again.';
/** A rep between two demos, or whose demo was handed over (MT-35). */
export const NO_DEMO_OPEN = 'That demo isn’t open any more. Open it again from Demos.';
/** A rep's old tab, from before they opened the demo they are in now (MT-35). */
export const ANOTHER_DEMO_OPEN = 'You’ve opened another demo since. Open this one again from Demos.';
export const TRY_AGAIN = 'Something went wrong. Try again.';

export const failed = (message: string): ActionState => ({ status: 'error', message });

export type Gate = { readonly ok: true; readonly access: RestaurantAccess } | { readonly ok: false; readonly message: string; /** For a route: signed out, or signed in and not allowed. A device keeps different things for each. */ readonly status: 401 | 403 };

export async function gate(permission: Permission): Promise<Gate> {
  const access = await currentAccess();
  if (access?.user.rep && !access.restaurant) return { ok: false, message: NO_DEMO_OPEN, status: 403 };
  if (!hasRestaurant(access)) return { ok: false, message: (await isSharedCounter()) ? NOBODY_IN : SIGN_IN_AGAIN, status: 401 };
  if (!may(access.role, permission)) return { ok: false, message: refusalOf(permission, access.role), status: 403 };
  return { ok: true, access };
}

/** Whether the page this was done on was opened for that demo. `DemoHere` puts it in the page's address. */
async function isPageOf(demoId: string): Promise<boolean> {
  const page = URL.parse((await headers()).get('referer') ?? '');
  return page?.searchParams.get(DEMO_PARAM) === demoId;
}

/** `gate` for an action. Someone tapped, so whoever is in at a shared counter stays in. A page or a route can run by itself, and doesn't count. */
export async function actionGate(permission: Permission): Promise<Gate> {
  const checked = await gate(permission);
  if (checked.ok && checked.access.role === 'rep' && !(await isPageOf(checked.access.restaurant.id))) return { ok: false, message: ANOTHER_DEMO_OPEN, status: 403 };
  if (checked.ok && checked.access.counterId) await tapped({ restaurantId: checked.access.restaurant.id, counterId: checked.access.counterId }, new Date());
  return checked;
}

/** The message for an error the owner can act on, or null for a fault, which is logged. */
export function userMessage(error: unknown): string | null {
  const known = error instanceof ScreensLimitError || error instanceof AccountsLimitError || error instanceof MenuEditError || error instanceof PhotoRejectedError || error instanceof PromoError || error instanceof OrderingError || error instanceof BusyError;
  return known ? error.message : null;
}

/** What an action that worked says about the day, in the team's funnel (MT-36). One with no line here, like running orders or printing a slip, says nothing. */
const ACTIVITY: Readonly<Partial<Record<Permission, Activity>>> = { 'menu.sold-out': 'quick', 'menu.edit': 'change', 'promos.change': 'change', 'tvs.change': 'change', 'tvs.link': 'change', 'restaurant.change': 'change', 'orders.set-up': 'change' };

interface GuardedOptions {
  /** The page is about to be left, so it isn't refreshed. */
  readonly leaving?: boolean;
  /** It changes nothing of the restaurant's, whatever its permission is for. */
  readonly changesNothing?: boolean;
}

/** Runs a form action for a signed-in member who may do it, and refreshes the page when it worked. */
export async function guarded<T extends ActionState>(permission: Permission, event: string, run: (access: RestaurantAccess) => Promise<T | ActionState>, { leaving = false, changesNothing = false }: GuardedOptions = {}): Promise<T | ActionState> {
  const checked = await actionGate(permission);
  if (!checked.ok) return failed(checked.message);
  return attempt(event, () => run(checked.access), () => {
    const activity = changesNothing ? undefined : ACTIVITY[permission];
    if (activity) recordActivity(checked.access.restaurant.id, activity);
    if (!leaving) refresh();
  });
}

/** Runs an action that only a rep may do (MT-35), whichever demo they have open. */
export async function asRep(event: string, run: (rep: User) => Promise<ActionState>, staysHere = false): Promise<ActionState> {
  const access = await currentAccess();
  if (!access) return failed((await isSharedCounter()) ? NOBODY_IN : SIGN_IN_AGAIN);
  if (!access.user.rep) return failed('Only MenuOnTV’s own team can do that.');
  return attempt(event, () => run(access.user), () => staysHere && refresh());
}

async function attempt<T extends ActionState>(event: string, run: () => Promise<T | ActionState>, whenDone: () => void): Promise<T | ActionState> {
  try {
    const result = await run();
    if (result.status === 'ok') whenDone();
    return result;
  } catch (error) {
    const message = userMessage(error);
    if (message) return failed(message);
    logger.error(event, error);
    return failed(TRY_AGAIN);
  }
}
