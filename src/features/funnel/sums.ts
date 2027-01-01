import type { AccountsFile } from '@/features/accounts/schema';
import type { Screen } from '@/features/screens/schema';
import { localDate } from '@/lib/local-date';
import { FUNNEL_STEPS, FUNNEL_TIME_ZONE, OWN_CHANNEL, type Activity, type DayMarks, type FunnelFile, type FunnelStep } from './schema';

/**
 * The team's funnel page, worked out from the funnel store, accounts and screens (MT-36). Pure: the page reads the
 * three documents and passes them in. Restaurants set up before the funnel shipped get the steps their data
 * already shows (signed up, set up, TV connected, screen on air), and the earliest time wins. Test restaurants and restaurants
 * no longer in accounts leave every count.
 */

/** The periods the funnel can show, in days. */
export const FUNNEL_PERIODS = [7, 30, 90] as const;
export const ACTIVE_WEEKS = 8;

/** Steps nothing records yet, shown without a count: paid, until billing (MT-33). */
export const UNCOUNTED_STEPS: ReadonlySet<FunnelStep> = new Set<FunnelStep>(['paid']);

const DAY_MS = 24 * 60 * 60 * 1000;

export interface FunnelSources {
  readonly funnel: FunnelFile;
  readonly accounts: Pick<AccountsFile, 'users' | 'restaurants' | 'members'>;
  readonly screens: readonly Pick<Screen, 'restaurantId' | 'links'>[];
}

export interface FunnelOptions {
  readonly now: Date;
  /** Restaurants that signed up in the last this many days. */
  readonly days: number;
  /** One channel (OWN_CHANNEL, or a rep from MT-35), or every channel when left out. */
  readonly channel?: string;
}

export interface StepCount {
  readonly step: FunnelStep;
  /** Restaurants that reached this step or a later one; null for a step not counted yet. */
  readonly count: number | null;
  /** The count over the counted step before it; null for the first step, or when the step before is zero. */
  readonly share: number | null;
}

export interface FirstScreenRow {
  readonly restaurantId: string;
  readonly name: string;
  readonly channel: string;
  /** From sign-up to the first heartbeat we recorded; null while not on air, or when nobody measured it: it was on before the funnel shipped, or a demo was on before its owner first signed in. */
  readonly ms: number | null;
  /** The furthest counted step reached: where it stopped, if it isn't on air. */
  readonly reached: FunnelStep;
  /** When it got there, as an ISO time. */
  readonly reachedAt: string;
  /** The last India-time day someone used it; null when no use is recorded, as before the funnel shipped. */
  readonly lastUsed: string | null;
}

export interface ActiveWeek {
  /** The week's Monday, India time. */
  readonly weekStart: string;
  /** Restaurants set up by the week's end: what the shares are out of. */
  readonly restaurants: number;
  /** Restaurants where that week someone changed something, used a quick action, or took an order or a payment. */
  readonly active: number;
  /** Restaurants where someone used a quick action (MT-25). */
  readonly quick: number;
  /** Restaurants that took an order or a payment. */
  readonly sales: number;
}

export interface FunnelReport {
  readonly steps: readonly StepCount[];
  /** The counted step that loses the most restaurants from the one before it; null when none is lost. */
  readonly biggestDrop: FunnelStep | null;
  readonly medianToFirstScreenMs: number | null;
  /** The period's restaurants: those not on air yet (longest waiting first), those on air nobody measured, then the slowest times. */
  readonly restaurants: readonly FirstScreenRow[];
  /** Every restaurant on air, whenever it signed up: one that goes quiet after months still needs a call. */
  readonly onAir: readonly FirstScreenRow[];
  /** The last ACTIVE_WEEKS weeks, oldest first; the last one is this week so far. */
  readonly weeks: readonly ActiveWeek[];
  /** Every channel a restaurant came from, whatever is shown now. */
  readonly channels: readonly string[];
  /** Restaurants marked as test, so the page can put them back. */
  readonly tests: readonly { readonly restaurantId: string; readonly name: string }[];
}

interface History {
  readonly restaurantId: string;
  readonly name: string;
  readonly channel: string;
  readonly test: boolean;
  /** Epoch milliseconds. Every restaurant has signed-up and set-up. */
  readonly steps: Partial<Record<FunnelStep, number>>;
  /** From sign-up to the first recorded heartbeat; null for a demo on air before its owner first signed in. */
  readonly toFirstScreenMs: number | null;
  readonly active: Readonly<Record<string, DayMarks>>;
}

const COUNTED_STEPS = FUNNEL_STEPS.filter((step) => !UNCOUNTED_STEPS.has(step));
const stepIndex = (step: FunnelStep): number => FUNNEL_STEPS.indexOf(step);
const indiaDay = (at: number): string => localDate(new Date(at), FUNNEL_TIME_ZONE);
const addDays = (day: string, days: number): string => new Date(Date.parse(`${day}T00:00:00Z`) + days * DAY_MS).toISOString().slice(0, 10);
const earliest = (a: number | undefined, b: number | undefined): number | undefined => (a === undefined ? b : b === undefined ? a : Math.min(a, b));

/** Reaching a step counts every step before it, so a TV that went on air from a link still counts as connected. */
function furthest(steps: History['steps']): FunnelStep {
  return [...COUNTED_STEPS].reverse().find((step) => steps[step] !== undefined) ?? 'signed-up';
}

/** What the data already shows: sign-up is the first member's account, TV connected the first TV link, and on air the first link a TV was ever seen on. */
function derivedSteps(sources: FunnelSources, restaurant: FunnelSources['accounts']['restaurants'][number]): Partial<Record<FunnelStep, number>> {
  const founder = sources.accounts.members.filter((member) => member.restaurantId === restaurant.id).sort((a, b) => a.addedAt.localeCompare(b.addedAt))[0];
  const signedUp = sources.accounts.users.find((user) => user.id === founder?.userId)?.createdAt ?? restaurant.createdAt;
  const links = sources.screens.filter((screen) => screen.restaurantId === restaurant.id).flatMap((screen) => screen.links);
  const madeAt = (made: typeof links): number => Math.min(...made.map((link) => Date.parse(link.createdAt)));
  const seen = links.filter((link) => link.lastSeenAt !== null);
  return { 'signed-up': Date.parse(signedUp), 'set-up': Date.parse(restaurant.createdAt), ...(links.length > 0 ? { tv: madeAt(links) } : {}), ...(seen.length > 0 ? { 'on-air': madeAt(seen) } : {}) };
}

/** A rep's demo counts once it is handed over, under that rep (MT-35). */
function histories(sources: FunnelSources): readonly History[] {
  return sources.accounts.restaurants.filter(({ field }) => field?.handedOverAt !== null).map((restaurant) => {
    const recorded = sources.funnel.restaurants[restaurant.id];
    const derived = derivedSteps(sources, restaurant);
    const steps = Object.fromEntries(
      FUNNEL_STEPS.flatMap((step) => {
        const at = recorded?.steps[step];
        const recordedAt = at === undefined ? undefined : Date.parse(at);
        // A link is older than the first time a TV opened it.
        const first = step === 'on-air' ? (recordedAt ?? derived[step]) : earliest(derived[step], recordedAt);
        return first === undefined ? [] : [[step, first]];
      }),
    ) as History['steps'];
    const onAirAt = recorded?.steps['on-air'] === undefined ? undefined : Date.parse(recorded.steps['on-air']);
    const signedUpAt = steps['signed-up'] ?? 0;
    // A rep put this demo on air before its owner first signed in, so the owner's own time was never measured.
    const isBeforeOwner = onAirAt !== undefined && restaurant.field !== undefined && (onAirAt < signedUpAt || !sources.accounts.members.some(({ restaurantId }) => restaurantId === restaurant.id));
    return { restaurantId: restaurant.id, name: restaurant.name, channel: restaurant.field?.repId ?? recorded?.channel ?? OWN_CHANNEL, test: recorded?.test ?? false, steps, toFirstScreenMs: onAirAt === undefined || isBeforeOwner ? null : onAirAt - signedUpAt, active: recorded?.active ?? {} };
  });
}

/** People counted as signed up with no restaurant: still in accounts, not a member anywhere, and not a rep. */
function pendingSignUps(sources: FunnelSources, from: number, to: number): number {
  const users = new Set(sources.accounts.users.filter((user) => !user.rep).map((user) => user.id));
  const members = new Set(sources.accounts.members.map((member) => member.userId));
  return Object.entries(sources.funnel.signups).filter(([userId, at]) => users.has(userId) && !members.has(userId) && Date.parse(at) > from && Date.parse(at) <= to).length;
}

function stepCounts(cohort: readonly History[], pending: number): readonly StepCount[] {
  const reached = cohort.map((history) => stepIndex(furthest(history.steps)));
  const counts: StepCount[] = [];
  let previous: number | null = null;
  for (const step of FUNNEL_STEPS) {
    if (UNCOUNTED_STEPS.has(step)) {
      counts.push({ step, count: null, share: null });
      continue;
    }
    const count = reached.filter((index) => index >= stepIndex(step)).length + (step === 'signed-up' ? pending : 0);
    counts.push({ step, count, share: previous ? count / previous : null });
    previous = count;
  }
  return counts;
}

function biggestDrop(steps: readonly StepCount[]): FunnelStep | null {
  const counted = steps.filter((entry): entry is StepCount & { readonly count: number } => entry.count !== null);
  let drop: { readonly step: FunnelStep; readonly lost: number } | null = null;
  for (const [index, entry] of counted.entries()) {
    const lost = index === 0 ? 0 : counted[index - 1].count - entry.count;
    if (lost > (drop?.lost ?? 0)) drop = { step: entry.step, lost };
  }
  return drop?.step ?? null;
}

function firstScreens(cohort: readonly History[]): readonly FirstScreenRow[] {
  const waiting = cohort.filter((history) => history.steps['on-air'] === undefined).sort((a, b) => (a.steps['signed-up'] ?? 0) - (b.steps['signed-up'] ?? 0));
  const onAir = cohort.filter((history) => history.steps['on-air'] !== undefined);
  return [...waiting, ...onAir.sort((a, b) => (b.toFirstScreenMs ?? Infinity) - (a.toFirstScreenMs ?? Infinity) || 0)].map((history) => {
    const reached = furthest(history.steps);
    return {
      restaurantId: history.restaurantId,
      name: history.name,
      channel: history.channel,
      ms: history.toFirstScreenMs,
      reached,
      reachedAt: new Date(history.steps[reached] ?? 0).toISOString(),
      lastUsed: Object.keys(history.active).sort().at(-1) ?? null,
    };
  });
}

function median(values: readonly number[]): number | null {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  if (sorted.length === 0) return null;
  return sorted.length % 2 === 1 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

/** Monday-to-Sunday weeks in India time, the last one holding today. */
function activeWeeks(restaurants: readonly History[], now: Date): readonly ActiveWeek[] {
  const today = localDate(now, FUNNEL_TIME_ZONE);
  const monday = addDays(today, -((new Date(`${today}T00:00:00Z`).getUTCDay() + 6) % 7));
  return Array.from({ length: ACTIVE_WEEKS }, (_, index) => {
    const weekStart = addDays(monday, (index - ACTIVE_WEEKS + 1) * 7);
    const weekEnd = addDays(weekStart, 6);
    const daysOf = (history: History): readonly DayMarks[] => Object.entries(history.active).flatMap(([day, marks]) => (day >= weekStart && day <= weekEnd ? [marks] : []));
    const withMark = (activity: Activity): number => restaurants.filter((history) => daysOf(history).some((marks) => marks[activity])).length;
    const setUpBy = (history: History): boolean => history.steps['set-up'] !== undefined && indiaDay(history.steps['set-up']) <= weekEnd;
    return {
      weekStart,
      restaurants: restaurants.filter((history) => setUpBy(history) || daysOf(history).length > 0).length,
      active: restaurants.filter((history) => daysOf(history).length > 0).length,
      quick: withMark('quick'),
      sales: withMark('sale'),
    };
  });
}

export function funnelReport(sources: FunnelSources, { now, days, channel }: FunnelOptions): FunnelReport {
  const all = histories(sources);
  const counted = all.filter((history) => !history.test && (channel === undefined || history.channel === channel));
  const to = now.getTime();
  const from = to - days * DAY_MS;
  const cohort = counted.filter((history) => (history.steps['signed-up'] ?? 0) > from && (history.steps['signed-up'] ?? 0) <= to);
  const pending = channel === undefined || channel === OWN_CHANNEL ? pendingSignUps(sources, from, to) : 0;
  const steps = stepCounts(cohort, pending);
  const restaurants = firstScreens(cohort);
  return {
    steps,
    biggestDrop: biggestDrop(steps),
    medianToFirstScreenMs: median(restaurants.flatMap((row) => (row.ms === null ? [] : [row.ms]))),
    restaurants,
    onAir: firstScreens(counted).filter(({ reached }) => reached === 'on-air'),
    weeks: activeWeeks(counted, now),
    channels: [...new Set(all.filter((history) => !history.test).map((history) => history.channel))].sort(),
    tests: all.filter((history) => history.test).map(({ restaurantId, name }) => ({ restaurantId, name })),
  };
}
