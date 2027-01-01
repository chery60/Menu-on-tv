import type { Restaurant } from '@/features/accounts/schema';
import { DEFAULT_TIME_ZONE } from '@/features/accounts/schema';
import { PERSON_TRIES } from './book';

const zoneOf = (restaurant: Restaurant | null): string => restaurant?.outlets[0].timeZone ?? DEFAULT_TIME_ZONE;
const inZone = (at: string, restaurant: Restaurant | null, parts: Intl.DateTimeFormatOptions): string => new Intl.DateTimeFormat('en-IN', { timeZone: zoneOf(restaurant), ...parts }).format(new Date(at));

/** "4:15 pm", at the restaurant. */
export const clockText = (at: string, restaurant: Restaurant | null): string => inZone(at, restaurant, { hour: 'numeric', minute: '2-digit' });

const dayText = (at: string, restaurant: Restaurant): string => inZone(at, restaurant, { day: 'numeric', month: 'short' });

/** For the owner, beside the person's name. */
export function troubleText({ at, lockedUntil }: { readonly at: string; readonly lockedUntil: string | null }, restaurant: Restaurant, now: Date): string {
  const day = dayText(at, restaurant) === dayText(now.toISOString(), restaurant) ? '' : ` on ${dayText(at, restaurant)}`;
  return `${PERSON_TRIES} wrong PINs${day} at ${clockText(at, restaurant)}.${lockedUntil ? ` Locked until ${clockText(lockedUntil, restaurant)}.` : ''}`;
}
