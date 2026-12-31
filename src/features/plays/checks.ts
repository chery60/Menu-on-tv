import type { SlideCounts } from '@/features/screen/play-count';
import { localClock } from '@/lib/local-date';
import { hourCountSchema, type CheckedHour } from './schema';

/** What a TV may say it played (ADR-018). Anyone with its link can send counts, so what can't be true is refused. */

const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;
const OLDEST_MS = 7 * 24 * HOUR_MS;
/** A slide that ended just into the hour began in the one before, and a TV's corrected clock can be a little fast. */
const SPARE_MS = 2 * MINUTE_MS;
/** The shortest and longest slide an owner's choices make (`TIMING_CHOICES` in loop.ts), in seconds. */
const SLIDE_SECONDS = { min: 5, max: 60 } as const;
/** The most parts of the screen that change by themselves. */
const ZONES = 2;

export type Refusal = 'shape' | 'not-on-the-hour' | 'future' | 'too-old' | 'slide-length' | 'too-many';

export interface CheckedCounts {
  readonly counts: readonly CheckedHour[];
  readonly refused: readonly Refusal[];
}

export const playsIn = (slides: SlideCounts): number => Object.values(slides).reduce((sum, [plays]) => sum + plays, 0);

/** Each hour by itself, so one that is wrong never holds up the rest. */
export function checkCounts(sent: readonly unknown[], now: Date, timeZone: string): CheckedCounts {
  return sent.reduce<CheckedCounts>(
    ({ counts, refused }, raw) => {
      const parsed = hourCountSchema.safeParse(raw);
      if (!parsed.success) return { counts, refused: [...refused, 'shape'] };
      const refusal = refusalOf(parsed.data, now.getTime(), timeZone);
      return refusal ? { counts, refused: [...refused, refusal] } : { counts: [...counts, parsed.data], refused };
    },
    { counts: [], refused: [] },
  );
}

function refusalOf({ hour, slides }: CheckedHour, now: number, timeZone: string): Refusal | null {
  if (hour > now + SPARE_MS) return 'future';
  if (hour < now - OLDEST_MS - HOUR_MS) return 'too-old';
  if (hour % MINUTE_MS !== 0 || localClock(new Date(hour), timeZone).minute % 60 !== 0) return 'not-on-the-hour';
  const counts = Object.values(slides);
  if (counts.some(([plays, seconds]) => seconds < plays * SLIDE_SECONDS.min || seconds > plays * SLIDE_SECONDS.max)) return 'slide-length';
  // An hour that is still going can only hold what fits in it so far.
  const longest = (Math.min(HOUR_MS, Math.max(0, now - hour)) + SPARE_MS) / 1000;
  const inAll = counts.reduce((sum, [, seconds]) => sum + seconds, 0);
  return counts.some(([, seconds]) => seconds > longest) || inAll > longest * ZONES ? 'too-many' : null;
}
