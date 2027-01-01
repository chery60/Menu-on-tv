'use client';

import { useContext, useEffect, useState } from 'react';
import { tickerAt } from '../ticker';
import type { Restaurant } from '../types';
import { TickerBand } from './parts';
import { ClockOffsetContext } from './promo-countdown';

/** The longest wait for a promo's end: an end can be months away, further than a timer counts. */
const MAX_WAIT_MS = 3_600_000;

/** The moving line, by the loop's corrected clock. It wakes only when a promo in it can end. */
export function Ticker({ restaurant }: { readonly restaurant: Restaurant }) {
  const clockOffsetMs = useContext(ClockOffsetContext);
  const [now, setNow] = useState(-Infinity);
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    const tick = (): void => {
      const clock = Date.now() + clockOffsetMs;
      setNow(clock);
      const nextEnd = Math.min(...restaurant.promos.map(({ endsAt = Infinity }) => endsAt).filter((end) => end > clock));
      if (nextEnd < Infinity) timer = setTimeout(tick, Math.min(MAX_WAIT_MS, nextEnd - clock));
    };
    timer = setTimeout(tick, 0);
    return () => clearTimeout(timer);
  }, [restaurant, clockOffsetMs]);
  return <TickerBand lines={tickerAt(restaurant, now)} />;
}
