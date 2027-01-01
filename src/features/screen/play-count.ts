import { slideLabel, WELCOME_ID, type Slide } from './loop';

/**
 * Counts what one TV really played (MT-31, ADR-018), hour by hour, and keeps it until the server has it. It counts plays,
 * never people. Nothing here may stop the screen: every step that fails is let go, storage that is full or blocked too.
 */

const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;
/** Until the server has told us the time and the outlet's hours. Every time zone's hours start on a quarter. */
const QUARTER_MS = 15 * MINUTE_MS;
/**
 * The server's time is a moment old when it reaches us, so a right clock looks a little fast: without this, a quarter that
 * starts on the hour would fall into the hour before.
 */
const SETTLE_MS = MINUTE_MS;
const KEEP_MS = 7 * 24 * HOUR_MS;
/** Runs kept on the TV, for one that restarts all day without internet. */
const MAX_RUNS = 50;
/** The most hours a TV sends in one heartbeat, oldest first. */
export const HOURS_PER_BEAT = 24;
/** How far a slide's time on screen may be from its length: a slow TV draws a change late. */
const SLACK_MS = 1_500;

/** Plays and seconds on screen, by slide label. */
export type SlideCounts = Readonly<Record<string, readonly [plays: number, seconds: number]>>;

/** Everything one run has played in one hour so far: a later copy replaces an earlier one, so sending it twice adds nothing. */
export interface HourCount {
  /** One page load. A reload counts from zero under a new id. */
  readonly run: string;
  /** When the hour starts, in epoch milliseconds. */
  readonly hour: number;
  readonly slides: SlideCounts;
}

/** A slide on screen now, and when it ends by the loop's clock. */
export interface Shown {
  readonly slide: Slide;
  readonly endsAt: number;
}

export interface BeatAnswer {
  readonly serverNow: number;
  /** Minutes past the UTC hour at which the outlet's hours start: 30 in India. */
  readonly hourStart: number;
  /** Whether the server dealt with the counts we sent. */
  readonly isCounted: boolean;
}

export interface PlayCount {
  /** At every slide change, with what each zone shows now. */
  shown(zones: readonly Shown[]): void;
  /** The page was hidden, so what is on now wasn't seen whole. */
  hidden(): void;
  /** What to send with this heartbeat. */
  unsent(): readonly HourCount[];
  answered(sent: readonly HourCount[], answer: BeatAnswer): void;
  save(): void;
  /** The link no longer works, so nobody can take these counts. */
  forget(): void;
}

/** What the browser gives us; tests bring their own. */
export interface PlayCountDevice {
  readonly storage: () => Storage;
  /** The device's clock, which can be wrong and can jump. */
  readonly wall: () => number;
  /** Milliseconds since the page opened, which can't. */
  readonly steady: () => number;
  readonly isVisible: () => boolean;
  readonly newId: () => string;
}

type Hours = Readonly<Record<string, SlideCounts>>;

interface Run {
  /** False while its times are quarter hours by a clock nobody has checked. */
  readonly isChecked: boolean;
  readonly hours: Hours;
}

interface OnScreen extends Shown {
  readonly since: number;
  readonly wasSeen: boolean;
}

const browser: PlayCountDevice = {
  storage: () => window.localStorage,
  wall: () => Date.now(),
  steady: () => performance.now(),
  isVisible: () => document.visibilityState !== 'hidden',
  // Not randomUUID: older TV browsers don't have it.
  newId: () => Array.from(crypto.getRandomValues(new Uint8Array(16)), (byte) => byte.toString(16).padStart(2, '0')).join(''),
};

const floorTo = (time: number, step: number): number => Math.floor(time / step) * step;
const playsIn = (slides: SlideCounts): number => Object.values(slides).reduce((sum, [plays]) => sum + plays, 0);
const isEmpty = (hours: Hours): boolean => Object.keys(hours).length === 0;
const newestHour = (hours: Hours): number => Math.max(...Object.keys(hours).map(Number));
const without = (hours: Hours, isGone: (start: number) => boolean): Hours => Object.fromEntries(Object.entries(hours).filter(([start]) => !isGone(Number(start))));

function added(slides: SlideCounts, label: string, [plays, seconds]: SlideCounts[string]): SlideCounts {
  const [playsBefore, secondsBefore] = slides[label] ?? [0, 0];
  return { ...slides, [label]: [playsBefore + plays, secondsBefore + seconds] };
}

/** The same counts under other hours; those that land in the same one are added together. */
function moved(hours: Hours, toHour: (start: number) => number): Hours {
  return Object.entries(hours).reduce<Hours>((all, [start, slides]) => {
    const hour = toHour(Number(start));
    return { ...all, [hour]: Object.entries(slides).reduce((sums, [label, count]) => added(sums, label, count), all[hour] ?? {}) };
  }, {});
}

/** What an earlier page left, or null for anything we didn't write. */
function parseRun(text: string | null): Run | null {
  try {
    const { isChecked, hours } = JSON.parse(text ?? '') as Run;
    const isCount = (count: readonly number[]): boolean => count.length === 2 && count.every(Number.isFinite);
    const isWhole = !isEmpty(hours) && Object.entries(hours).every(([start, slides]) => Number.isFinite(Number(start)) && Object.values(slides).every(isCount));
    return isWhole ? { isChecked, hours } : null;
  } catch {
    return null;
  }
}

/** Counting is never worth a blank screen. */
function quietly<A extends unknown[], R>(run: (...args: A) => R, otherwise: R): (...args: A) => R {
  return (...args) => {
    try {
      return run(...args);
    } catch {
      return otherwise;
    }
  };
}

export function createPlayCount(token: string, device: PlayCountDevice = browser): PlayCount {
  // Apart for each link, so a TV paired again never sends one restaurant's counts to another. The start of the link
  // tells them apart, and isn't enough to open it.
  const prefix = `menuontv-plays:${token.slice(0, 8)}:`;
  const runs = new Map<string, Run>();
  let current = '';
  let onScreen: readonly OnScreen[] = [];
  /** The time when the page opened: by the device's clock, until the server says. */
  let openedAt = 0;
  let hourStartMs: number | null = null;

  const now = (): number => openedAt + device.steady();
  const hourOf = (time: number): number => (hourStartMs === null ? floorTo(time, QUARTER_MS) : floorTo(time - hourStartMs, HOUR_MS) + hourStartMs);

  const startRun = (): void => {
    current = device.newId();
    runs.set(current, { isChecked: hourStartMs !== null, hours: {} });
  };

  const save = quietly((id: string): void => {
    const run = runs.get(id);
    if (run && !isEmpty(run.hours)) device.storage().setItem(prefix + id, JSON.stringify(run));
    else device.storage().removeItem(prefix + id);
  }, undefined);

  const change = (id: string, run: Run): void => {
    if (id !== current && isEmpty(run.hours)) runs.delete(id);
    else runs.set(id, run);
    save(id);
  };

  const loadEarlierRuns = quietly((): void => {
    const storage = device.storage();
    const keys = Array.from({ length: storage.length }, (_, index) => storage.key(index) ?? '').filter((key) => key.startsWith(prefix));
    const newestFirst = keys.flatMap((key) => {
      const run = parseRun(storage.getItem(key));
      return run ? [{ key, run }] : [];
    });
    newestFirst.sort((a, b) => newestHour(b.run.hours) - newestHour(a.run.hours));
    const kept = newestFirst.slice(0, MAX_RUNS);
    kept.forEach(({ key, run }) => runs.set(key.slice(prefix.length), run));
    keys.filter((key) => !kept.some((entry) => entry.key === key)).forEach((key) => storage.removeItem(key));
  }, undefined);

  const count = ({ slide }: OnScreen): void => {
    const run = runs.get(current);
    if (!run) return;
    const hour = hourOf(now());
    const kept = run.hours[hour] ? run.hours : without(run.hours, (start) => start < hour - KEEP_MS);
    runs.set(current, { ...run, hours: { ...kept, [hour]: added(kept[hour] ?? {}, slideLabel(slide), [1, Math.round(slide.durationMs / 1000)]) } });
  };

  const wasWhole = ({ slide, since, wasSeen }: OnScreen): boolean => wasSeen && Math.abs(device.steady() - since - slide.durationMs) <= SLACK_MS;
  const isWelcome = ({ slide }: OnScreen): boolean => slide.kind === 'promo' && slide.promo.id === WELCOME_ID;

  /** The first answer says what the time really was, so quarters counted by the device's clock go to their real hours. */
  const checkTimes = (ownShift: number): void => {
    // An earlier page's steady clock is gone: for its runs there is only what the device's clock says now.
    const deviceShift = now() - device.wall();
    const own = current;
    // A new id, because this run's moved hours will be sent and more may be counted in the same hour.
    if (!isEmpty(runs.get(own)?.hours ?? {})) startRun();
    for (const [id, run] of [...runs]) {
      if (run.isChecked) continue;
      const shift = SETTLE_MS + (id === own ? ownShift : deviceShift);
      const hours = moved(run.hours, (start) => hourOf(Math.min(start + shift, now())));
      change(id, { isChecked: true, hours: without(hours, (start) => start > now()) });
    }
  };

  quietly(() => {
    openedAt = device.wall() - device.steady();
    loadEarlierRuns();
    startRun();
  }, undefined)();

  return {
    shown: quietly((zones) => {
      const next = zones.map((zone, index): OnScreen => {
        const before = onScreen[index];
        const isSame = before?.endsAt === zone.endsAt && slideLabel(before.slide) === slideLabel(zone.slide);
        return isSame ? before : { ...zone, since: device.steady(), wasSeen: device.isVisible() };
      });
      const ended = onScreen.filter((zone, index) => next[index] !== zone);
      onScreen = next;
      ended.filter((zone) => wasWhole(zone) && !isWelcome(zone)).forEach(count);
    }, undefined),
    hidden: () => {
      onScreen = onScreen.map((zone) => ({ ...zone, wasSeen: false }));
    },
    unsent: quietly((): readonly HourCount[] => {
      save(current);
      return [...runs]
        .filter(([, { isChecked }]) => isChecked)
        .flatMap(([run, { hours }]) => Object.entries(hours).map(([hour, slides]) => ({ run, hour: Number(hour), slides })))
        .sort((a, b) => a.hour - b.hour)
        .slice(0, HOURS_PER_BEAT);
    }, []),
    answered: quietly((sent, { serverNow, hourStart, isCounted }) => {
      // An older server says nothing about hours: keep counting as we were.
      if (!Number.isFinite(serverNow) || !Number.isFinite(hourStart)) return;
      const isFirst = hourStartMs === null;
      const ownShift = serverNow - now();
      openedAt += ownShift;
      hourStartMs = hourStart * MINUTE_MS;
      if (isFirst) checkTimes(ownShift);
      if (!isCounted) return;
      for (const { run: id, hour, slides } of sent) {
        const run = runs.get(id);
        // An hour still running is sent again whatever the server made of it, and so is one that has grown since.
        const isOver = hour + HOUR_MS <= now();
        if (run?.hours[hour] && isOver && playsIn(run.hours[hour]) === playsIn(slides)) change(id, { ...run, hours: without(run.hours, (start) => start === hour) });
      }
    }, undefined),
    save: () => save(current),
    forget: quietly(() => {
      const ids = [...runs.keys()];
      runs.clear();
      ids.forEach(save);
    }, undefined),
  };
}
