import 'server-only';
import type { Restaurant } from '@/features/accounts/schema';
import { may } from '@/features/accounts/permissions';
import type { RestaurantAccess } from '@/features/accounts/session';
import { getMenusRepository } from '@/features/menu/repository';
import { businessDay, daysOn, eachDay, startOf } from '@/features/orders/day';
import { getPromosRepository } from '@/features/promos/repository';
import { getScreensRepository } from '@/features/screens/repository';
import { localClock } from '@/lib/local-date';
import { namesFrom, readLabel, tvKey, type Named, type Names, type PlayedSlide } from './names';
import type { PlayedHourOfDay, PlayedKind, PlayedOnTv, PlayedRow, PlaysReport } from './plays-contract';
import { getPlaysRepository } from './plays-store';
import type { PlayedHour } from './schema';

/** What a restaurant's TVs played in the last 7 ordering days (MT-31, ADR-018). */

const REPORT_DAYS = 7;
/** The days the CSV file covers. */
export const FILE_DAYS = 30;

/** This many ordering days up to today, the oldest first. */
export const lastDays = (count: number, now: Date, timeZone: string): readonly string[] => {
  const today = businessDay(now, timeZone);
  return eachDay(daysOn(today, 1 - count), today);
};

const zoneOf = (restaurant: Restaurant): string => restaurant.outlets[0].timeZone;

/** Null for someone who may not see them. */
export async function loadPlays({ restaurant, role }: RestaurantAccess, now: Date): Promise<PlaysReport | null> {
  if (!may(role, 'tvs.plays')) return null;
  const days = lastDays(REPORT_DAYS, now, zoneOf(restaurant));
  const { hours, names } = await readPlayed(restaurant, days[0], now);
  return addUp(hours, names, days, zoneOf(restaurant));
}

/** The week's plays for the TVs tab: the report's own total, without reading what played. Null for someone who may not see them. */
export async function countPlays({ restaurant, role }: RestaurantAccess, now: Date): Promise<number | null> {
  if (!may(role, 'tvs.plays')) return null;
  const timeZone = zoneOf(restaurant);
  return getPlaysRepository().total(restaurant.id, startOf(lastDays(REPORT_DAYS, now, timeZone)[0], timeZone));
}

/** Whether the last 30 days, what the file covers, have anything: the report says so when its own 7 days are empty. */
export async function hasPlayedThisMonth(restaurant: Restaurant, now: Date): Promise<boolean> {
  const timeZone = zoneOf(restaurant);
  return (await getPlaysRepository().total(restaurant.id, startOf(lastDays(FILE_DAYS, now, timeZone)[0], timeZone))) > 0;
}

export async function readPlayed(restaurant: Restaurant, fromDay: string, now: Date): Promise<{ readonly hours: readonly PlayedHour[]; readonly names: Names }> {
  const [hours, menu, promos, screens] = await Promise.all([
    getPlaysRepository().read(restaurant.id, startOf(fromDay, zoneOf(restaurant))),
    getMenusRepository().get(restaurant.id, now),
    getPromosRepository().list(restaurant.id),
    getScreensRepository().listScreens(restaurant.id),
  ]);
  return { hours, names: namesFrom(menu, promos, screens) };
}

interface Played extends PlayedSlide {
  readonly tv: string;
  readonly tvName: string;
  readonly day: string;
  readonly hour: number;
  readonly plays: number;
}

/** The special and the menu are one row each, whatever dish or page it was. */
const rowKey = ({ kind, id }: PlayedSlide): string => (kind === 'special' || kind === 'menu' ? kind : `${kind}:${id}`);
const ROW_NAMES: Partial<Record<PlayedKind, Named>> = { special: { name: 'Today’s special', isRemoved: false }, menu: { name: 'Menu', isRemoved: false } };
const LAST_ROWS: readonly PlayedKind[] = ['special', 'menu'];

const sum = (played: readonly Played[]): number => played.reduce((total, { plays }) => total + plays, 0);
const byPlays = (a: { readonly plays: number }, b: { readonly plays: number }): number => b.plays - a.plays;

export function addUp(hours: readonly PlayedHour[], names: Names, days: readonly string[], timeZone: string): PlaysReport {
  const placed = placeIn(timeZone);
  const played = hours.flatMap((entry) =>
    Object.entries(entry.slides).map(([label, [plays]]): Played => ({ ...readLabel(label), ...placed(entry.hour), tv: tvKey(entry), tvName: names.tv(entry), plays })),
  );
  const rows = [...Map.groupBy(played, rowKey)].map(([key, ofRow]): PlayedRow => {
    const [{ kind, id }] = ofRow;
    return { key, kind, ...(ROW_NAMES[kind] ?? names.slide({ kind, id })), days: days.map((day) => sum(ofRow.filter((entry) => entry.day === day))), plays: sum(ofRow), tvs: byTv(ofRow) };
  });
  return { days, plays: sum(played), rows: rows.sort((a, b) => LAST_ROWS.indexOf(a.kind) - LAST_ROWS.indexOf(b.kind) || byPlays(a, b)) };
}

const byTv = (ofRow: readonly Played[]): readonly PlayedOnTv[] =>
  [...Map.groupBy(ofRow, ({ tv }) => tv)].map(([key, ofTv]) => ({ key, name: ofTv[0].tvName, plays: sum(ofTv), hours: byHour(ofTv) })).sort(byPlays);

/** An ordering day starts at 4 am, so a late night's 12 am comes after its 11 pm. */
const fromOpening = (hour: number): number => (hour + 20) % 24;

const byHour = (ofTv: readonly Played[]): readonly PlayedHourOfDay[] =>
  [...Map.groupBy(ofTv, ({ hour }) => hour)].map(([hour, inHour]) => ({ hour, plays: sum(inHour) })).sort((a, b) => fromOpening(a.hour) - fromOpening(b.hour));

/** The ordering day and the hour of an hour's start. Working one out is slow, and many rows share it. */
function placeIn(timeZone: string): (hour: string) => { readonly day: string; readonly hour: number } {
  const known = new Map<string, { readonly day: string; readonly hour: number }>();
  return (hour) => {
    const start = new Date(hour);
    const place = known.get(hour) ?? { day: businessDay(start, timeZone), hour: Math.floor(localClock(start, timeZone).minute / 60) };
    known.set(hour, place);
    return place;
  };
}
