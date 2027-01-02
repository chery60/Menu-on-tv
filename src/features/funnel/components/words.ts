import { localDate } from '@/lib/local-date';
import { FUNNEL_TIME_ZONE, OWN_CHANNEL, type FunnelStep } from '../schema';
import type { FirstScreenRow, FunnelReport } from '../sums';

/** The Funnel page in words (MT-36): where restaurants stop, and who to call today. Pure, so the page only lays it out. */

const DAY_MS = 24 * 60 * 60 * 1000;
/** Someone who signed up this morning is still at it. */
const STOPPED_AFTER_MS = DAY_MS;
/** On air, and nobody has touched it for a week. */
const QUIET_DAYS = 7;

export const STEP_NAMES: Readonly<Record<FunnelStep, string>> = {
  'signed-up': 'Signed up',
  'set-up': 'Restaurant set up',
  menu: 'Menu added',
  look: 'Look picked',
  tv: 'TV connected',
  'on-air': 'Screen on air',
  paid: 'Paid',
};

/** What they got to, and what is missing: the first thing to talk about on the phone. */
const STOPPED: Readonly<Record<FunnelStep, string>> = {
  'signed-up': 'Signed up, no menu yet',
  'set-up': 'Set up, no menu yet',
  menu: 'Has a menu, no look or TV yet',
  look: 'Has a menu and a look, no TV yet',
  tv: 'TV connected, never on air',
  'on-air': 'On air',
  paid: 'Paid',
};

/** The end of "6 of 17 stop before ...". */
const BEFORE: Readonly<Record<FunnelStep, string>> = {
  'signed-up': 'signing up',
  'set-up': 'setting up their restaurant',
  menu: 'adding a menu',
  look: 'picking a look',
  tv: 'connecting a TV',
  'on-air': 'putting a screen on air',
  paid: 'paying',
};

const dayNumber = (day: string): number => Date.parse(`${day}T00:00:00Z`) / DAY_MS;
const daysSince = (day: string, now: Date): number => dayNumber(localDate(now, FUNNEL_TIME_ZONE)) - dayNumber(day);

/** "today", "yesterday" or "12 days ago", by days in India. */
export function agoText(day: string, now: Date): string {
  const days = daysSince(day, now);
  return days <= 0 ? 'today' : days === 1 ? 'yesterday' : `${days} days ago`;
}

/** "18 min", "2 h 5 min" or "3 days": one glance, never seconds. */
export function durationText(ms: number): string {
  const minutes = Math.max(1, Math.round(ms / 60_000));
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return minutes % 60 === 0 ? `${hours} h` : `${hours} h ${minutes % 60} min`;
  const days = Math.round(ms / DAY_MS);
  return days === 1 ? '1 day' : `${days} days`;
}

export const percent = (share: number): string => `${Math.round(share * 100)}%`;

/** Our reps' names by channel (MT-35). Removing a rep deletes theirs. */
export type RepNames = Readonly<Record<string, string>>;
export const channelName = (channel: string, reps: RepNames): string => (channel === OWN_CHANNEL ? 'On their own' : (reps[channel] ?? 'A former rep'));

export interface ToCall {
  readonly row: FirstScreenRow;
  readonly why: string;
}

/** Yesterday's comes before last week's: they still remember. */
const latestFirst = (rows: readonly (ToCall & { readonly day: string })[]): readonly ToCall[] => rows.toSorted((a, b) => b.day.localeCompare(a.day)).map(({ row, why }) => ({ row, why }));

/**
 * Who to call. First, those on air that nobody has used for a week, whenever they signed up: we stand to lose them.
 * Then the period's restaurants that stopped for a day before a screen was on air.
 * Nothing recorded isn't "not used": older restaurants have no days at all.
 */
export function toCall({ restaurants, onAir }: FunnelReport, now: Date): readonly ToCall[] {
  const quiet = onAir.flatMap((row) => (row.lastUsed !== null && daysSince(row.lastUsed, now) >= QUIET_DAYS ? [{ row, why: `On air, last used ${agoText(row.lastUsed, now)}`, day: row.lastUsed }] : []));
  const stopped = restaurants.flatMap((row) => {
    if (row.reached === 'on-air' || now.getTime() - Date.parse(row.reachedAt) < STOPPED_AFTER_MS) return [];
    const day = localDate(new Date(row.reachedAt), FUNNEL_TIME_ZONE);
    return [{ row, why: `${STOPPED[row.reached]}. Stopped ${agoText(day, now)}`, day }];
  });
  return [...latestFirst(quiet), ...latestFirst(stopped)];
}

/** Not on air and not worth a call yet: they started less than a day ago. */
export const stillAtIt = ({ restaurants }: FunnelReport, now: Date): readonly FirstScreenRow[] => restaurants.filter((row) => row.reached !== 'on-air' && now.getTime() - Date.parse(row.reachedAt) < STOPPED_AFTER_MS);

const countOf = ({ steps }: FunnelReport, step: FunnelStep): number => steps.find((entry) => entry.step === step)?.count ?? 0;

/** "6 of 17 stop before picking a look, the most at any step." */
function biggestLoss({ steps, biggestDrop }: FunnelReport): readonly string[] {
  const at = steps.findIndex(({ step }) => step === biggestDrop);
  const before = steps[at - 1]?.count;
  const count = steps[at]?.count;
  return biggestDrop && before && typeof count === 'number' ? [`${before - count} of ${before} stop before ${BEFORE[biggestDrop]}, the most at any step.`] : [];
}

/** The page's first words: how many came, how many are on air, and where the rest stop. */
export function summary(report: FunnelReport, days: number): readonly string[] {
  const signedUp = countOf(report, 'signed-up');
  const onAir = countOf(report, 'on-air');
  if (signedUp === 0) return ['No restaurants yet in this period.'];
  const nameless = signedUp - countOf(report, 'set-up');
  return [
    `${signedUp} signed up in the last ${days} days, and ${onAir === 0 ? 'none has' : onAir === 1 ? '1 has' : `${onAir} have`} a screen on air.`,
    ...biggestLoss(report),
    ...(nameless > 0 ? [`${nameless} ${nameless === 1 ? 'has' : 'have'} no restaurant yet, so there’s no name to show below.`] : []),
  ];
}
