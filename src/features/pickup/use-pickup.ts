import { useCallback, useEffect, useState } from 'react';
import { keepTimes, nextToGo, NO_PICKUP, pickupAt, readPickup, type Pickup } from './on-tv';

/** What this TV shows for pickup now, and what to do with a message about it. */
export function usePickup(): readonly [Pickup, (data: string) => void] {
  const [pickup, setPickup] = useState(NO_PICKUP);
  useEffect(() => {
    const wait = nextToGo(pickup, Date.now());
    if (wait === null) return;
    const timer = setTimeout(() => setPickup((current) => pickupAt(current, Date.now())), wait);
    return () => clearTimeout(timer);
  }, [pickup]);
  const hear = useCallback((data: string): void => {
    const next = readPickup(data, Date.now());
    if (next) setPickup((current) => keepTimes(next, current));
  }, []);
  return [pickup, hear];
}
