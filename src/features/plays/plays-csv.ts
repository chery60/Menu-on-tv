import 'server-only';
import type { Restaurant } from '@/features/accounts/schema';
import { businessDay } from '@/features/orders/day';
import { csvFile, csvText } from '@/lib/csv';
import { timeReader } from '@/lib/local-date';
import { readLabel, tvKey, type PlayedSlide } from './names';
import type { PlayedKind } from './plays-contract';
import { lastDays, readPlayed } from './plays-report';

/** What TVs played as a CSV for a spreadsheet (MT-31): a row for each TV, hour and slide of the last 30 days. */

const FILE_DAYS = 30;
/** The ordering day, so rows add up to the report, then the real date and hour: 1 am on Sunday is in Saturday. */
const COLUMNS = ['Day', 'Hour', 'TV', 'Slide type', 'Slide', 'Plays', 'Seconds on screen'] as const;
const KIND_NAMES: Readonly<Record<PlayedKind, string>> = { promo: 'Promo', dish: 'Dish', ad: 'Ad', special: 'Today’s special', menu: 'Menu' };

interface FileRow {
  readonly hour: string;
  readonly tv: string;
  readonly slide: PlayedSlide;
  readonly plays: number;
  readonly seconds: number;
}

export async function playsFile(restaurant: Restaurant, now: Date): Promise<{ readonly name: string; readonly content: string }> {
  const { timeZone } = restaurant.outlets[0];
  const days = lastDays(FILE_DAYS, now, timeZone);
  const { hours, names } = await readPlayed(restaurant, days[0], now);
  const timeOf = timeReader(timeZone);
  // A TV that was restarted has the same hour more than once, and a dish can play as two kinds of slide.
  const rows = new Map<string, FileRow>();
  for (const entry of hours) {
    for (const [label, [plays, seconds]] of Object.entries(entry.slides)) {
      const slide = readLabel(label);
      const key = [entry.hour, tvKey(entry), slide.kind, slide.id].join('|');
      const before = rows.get(key);
      rows.set(key, { hour: entry.hour, tv: names.tv(entry), slide, plays: plays + (before?.plays ?? 0), seconds: seconds + (before?.seconds ?? 0) });
    }
  }
  const sorted = [...rows.values()].sort((a, b) => a.hour.localeCompare(b.hour) || a.tv.localeCompare(b.tv) || b.plays - a.plays);
  const cells = sorted.map(({ hour, tv, slide, plays, seconds }) => [businessDay(new Date(hour), timeZone), timeOf(new Date(hour)), csvText(tv), KIND_NAMES[slide.kind], csvText(names.slide(slide).name), String(plays), String(seconds)]);
  return { name: `plays-${days[0]}-to-${days[days.length - 1]}.csv`, content: csvFile(COLUMNS, cells) };
}
