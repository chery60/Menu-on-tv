'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { slideAt, type Slide, type SlideAt } from '../loop';

/** Re-render only when a slide ends, so cheap TVs do no work between slides. */
const BOUNDARY_SLACK_MS = 30;
const MIN_WAIT_MS = 50;
/** A clock set back by up to this much holds the slide that is up; by more, the TV's clock was wrong and it goes to the right slide. */
const MAX_HOLD_MS = 5_000;

const FROM_ZERO: readonly number[] = [];

export interface LoopPositions {
  readonly positions: readonly (SlideAt | null)[];
  /** True until the first slide change after mounting: the jump to the live slide shouldn't animate. */
  readonly syncing: boolean;
}

/**
 * Where each loop is right now, by the wall clock (corrected by `clockOffsetMs` from the heartbeat), each counted
 * from its entry in `startsMs` (zero when missing; pass a stable array).
 * Returns null positions until mounted, so the server and the first client render agree (slide 0),
 * then jumps to the live slide. `loopsSince` is when these loops took over from others in the middle of a slide: until
 * the next look at the clock they are read at that moment, not at the last look, which can be a whole slide ago.
 */
export function useLoopPositions(loops: readonly (readonly Slide[])[], clockOffsetMs = 0, startsMs: readonly number[] = FROM_ZERO, loopsSince?: number): LoopPositions {
  const [looked, setLooked] = useState<{ readonly at: number; readonly loops: readonly (readonly Slide[])[] } | null>(null);
  const [ticks, setTicks] = useState(0);
  const shownAtRef = useRef(-Infinity);

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    const tick = (): void => {
      const clock = Date.now() + clockOffsetMs;
      // Never back over a slide change for a moment.
      const current = shownAtRef.current - clock <= MAX_HOLD_MS ? Math.max(clock, shownAtRef.current) : clock;
      shownAtRef.current = current;
      setLooked({ at: current, loops });
      setTicks((count) => count + 1);
      const ends = loops.flatMap((loop, index) => (loop.length > 0 ? [slideAt(loop, current, startsMs[index]).endsAt] : []));
      const next = ends.length > 0 ? Math.min(...ends) : current + 60_000;
      timer = setTimeout(tick, Math.max(MIN_WAIT_MS, next - clock + BOUNDARY_SLACK_MS));
    };
    timer = setTimeout(tick, 0);
    return () => clearTimeout(timer);
  }, [loops, clockOffsetMs, startsMs]);

  const now = looked && looked.loops !== loops ? Math.max(loopsSince ?? 0, looked.at) : looked?.at;
  // The same slide objects until the next look at the clock, so a render in between isn't taken for a slide change.
  const positions = useMemo(() => loops.map((loop, index) => (loop.length > 0 && now !== undefined ? slideAt(loop, now, startsMs[index]) : null)), [loops, now, startsMs]);
  return { positions, syncing: ticks <= 1 };
}
