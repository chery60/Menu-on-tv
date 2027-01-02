import 'server-only';
import { cookies } from 'next/headers';
import { connection } from 'next/server';
import { may } from '@/features/accounts/permissions';
import { getAccountsRepository, type TeamMember } from '@/features/accounts/repository';
import type { RestaurantAccess } from '@/features/accounts/session';
import { getOrderingRepository } from '@/features/orders/ordering-repository';
import { DEVICE_TRIES, PERSON_TRIES, pinOf, troubleOf } from './book';
import type { CounterPage, CounterRow, NameTag, PinsPage } from './contract';
import { COUNTER_COOKIE, LOCKED_COOKIE } from './cookie';
import { getCounterRepository } from './repository';
import type { Book } from './schema';
import { whoIsIn } from './who-is-in';
import { troubleText } from './words';

/** What the pages show about the counter. Nothing here carries a PIN, its hash or a phone number. */

const toTags = (members: readonly TeamMember[], book: Book): readonly NameTag[] =>
  members.flatMap(({ userId, name, role, addedAt }) => (name ? [{ userId, name, job: role, hasPin: pinOf(book, userId, addedAt) !== null }] : []));

const tagsOf = async (restaurantId: string): Promise<readonly NameTag[]> => {
  const [{ members }, book] = await Promise.all([getAccountsRepository().team(restaurantId), getCounterRepository().book(restaurantId)]);
  return toTags(members, book);
};

/** Who works at a counter, for a device to take along for a cut: no PIN, and nothing made from one. */
export const loadWithPin = async (restaurantId: string): Promise<readonly NameTag[]> => (await tagsOf(restaurantId)).filter(({ hasPin }) => hasPin);

/** For the lock on every page. Null when this browser isn't a counter. */
export async function loadCounter(): Promise<CounterPage | null> {
  const jar = await cookies();
  const token = jar.get(COUNTER_COOKIE)?.value;
  if (!token) return null;
  // Who is in goes by the clock.
  await connection();
  const at = await whoIsIn(token, new Date(), jar.get(LOCKED_COOKIE) !== undefined);
  const restaurant = at && (await getAccountsRepository().restaurant(at.restaurantId));
  if (!at || !restaurant) return null;
  const [{ members }, book] = await Promise.all([getAccountsRepository().team(restaurant.id), getCounterRepository().book(restaurant.id)]);
  const here = members.find(({ userId, addedAt }) => userId === at.person?.userId && addedAt === at.person.since);
  return { restaurant: restaurant.name, people: toTags(members, book), here: here?.name ? { userId: here.userId, name: here.name } : null };
}

/** Who could use a counter, for the owner who sets one up. */
export async function loadNameTags({ restaurant, role }: RestaurantAccess): Promise<readonly NameTag[]> {
  return may(role, 'orders.set-up') ? tagsOf(restaurant.id) : [];
}

/** For People. Null for someone who doesn't change them. */
export async function loadPins({ restaurant, role }: RestaurantAccess, now: Date): Promise<PinsPage | null> {
  if (!may(role, 'restaurant.change')) return null;
  const [{ members }, book] = await Promise.all([getAccountsRepository().team(restaurant.id), getCounterRepository().book(restaurant.id)]);
  return Object.fromEntries(
    members.flatMap(({ userId, addedAt }) => {
      const pin = pinOf(book, userId, addedAt);
      const trouble = pin && troubleOf(pin, now);
      return pin ? [[userId, { pin: pin.isFirst ? 'first' : 'own', ...(trouble ? { trouble: troubleText(PERSON_TRIES, trouble, restaurant, now) } : {}) }] as const] : [];
    }),
  );
}

/** For Orders setup. Null for someone who doesn't set up. */
export async function loadCounters({ restaurant, role }: RestaurantAccess, now: Date): Promise<readonly CounterRow[] | null> {
  if (!may(role, 'orders.set-up')) return null;
  const [{ counters }, book] = await Promise.all([getOrderingRepository().get(restaurant.id), getCounterRepository().book(restaurant.id)]);
  return counters.map(({ id, createdAt }) => {
    const here = book.counters[id];
    const trouble = here && troubleOf(here, now);
    return { counterId: id, createdAt, usedAt: here?.tappedAt ?? null, ...(trouble ? { trouble: troubleText(DEVICE_TRIES, trouble, restaurant, now) } : {}) };
  });
}
