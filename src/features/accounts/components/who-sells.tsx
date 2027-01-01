'use client';

import { useEffect, useRef, useState } from 'react';
import { enter, leave, noteTap, pickOwn } from '@/features/counter/client';
import { usePlace } from '@/features/orders/components/offline/use-place';
import { pickByName, useInternet, useSnapshot } from '@/features/orders/offline';
import { NOT_NOTED } from './counter-lock';
import { isOrderKept, LockDialog, useLockWhenIdle } from './lock-dialog';
import { enterCounter, lockCounter, mustTell, useCounterState } from './locked';
import { SwitchCell } from './switch-cell';
import { WhoHere } from './who-here';

/** A page from the server, which knows everybody who can come in. */
const NAMES = '/studio/counter?next=/studio/orders';
const NAMES_MS = 15_000;
/** `counter-sw.js` brings them back here when a page fails, so if only this one is broken they would go round for ever. */
const namesWork = (): Promise<boolean> =>
  fetch(NAMES, { cache: 'no-store', signal: AbortSignal.timeout(NAMES_MS) }).then(
    ({ status }) => status < 500,
    () => false,
  );

/**
 * Who is at a shared counter on the page for selling without internet: by what this device kept, and by name alone (MT-118).
 * With internet it asks for a PIN. An order or a payment that is open stays under the lock; with nothing open, the names
 * come from the server, which knows the people who don't sell too, or stay here if that page fails. Nothing on any other device.
 */
export function WhoSells() {
  const online = useInternet();
  const snapshot = useSnapshot();
  const { isHere, place } = usePlace();
  const { isLocked } = useCounterState();
  const lock = useRef<HTMLDialogElement>(null);
  const left = useRef<Promise<unknown>>(Promise.resolve());
  const [isOpening, setIsOpening] = useState(false);
  const [areNamesBroken, setAreNamesBroken] = useState(false);
  const people = snapshot?.counter?.people ?? [];
  const here = people.find(({ id }) => id === snapshot?.personId);
  // They are here now, so the next one starts at the names again.
  if (isOpening && here) setIsOpening(false);
  const isShown = isHere && people.length > 0 && (isLocked || !here);
  const mustLeave = isShown && isLocked && online === true;
  const isLeaving = isShown && online === true && !isOpening && !areNamesBroken && place === null;
  useLockWhenIdle(here !== undefined && !isShown, noteTap);
  useEffect(() => {
    // Whoever was in goes out first, or the names would send them straight on to Orders.
    if (mustLeave && mustTell()) left.current = leave().catch(() => undefined);
  }, [mustLeave]);
  useEffect(() => {
    if (!isLeaving) return;
    let isOn = true;
    void left.current.then(namesWork).then((work) => {
      if (!isOn) return;
      if (!work) setAreNamesBroken(true);
      // eslint-disable-next-line @next/next/no-location-assign-relative-destination
      else window.location.assign(NAMES);
    });
    return () => {
      isOn = false;
    };
  }, [isLeaving]);
  if (!isShown) return here ? <SwitchCell name={here.name} onSwitch={lockCounter} /> : null;

  const goIn = (userId: string): void => {
    setIsOpening(true);
    enterCounter(userId);
  };
  const pick = (userId: string): string | null => {
    try {
      pickByName(userId);
    } catch {
      return NOT_NOTED;
    }
    enterCounter(userId);
    return null;
  };
  return (
    <LockDialog lock={lock}>
      {isLeaving ? (
        <div className="px-4 py-4 text-page sm:px-8">
          <h1 id="who-title" className="font-display text-[clamp(2.1rem,6vw,3.4rem)] leading-none">
            Who’s here?
          </h1>
          <p id="who-says" role="status" className="mt-2 text-page/80">
            The internet is on. Opening the names.
          </p>
        </div>
      ) : (
        <WhoHere
          restaurant={snapshot?.name ?? ''}
          people={people.map(({ id, name, job }) => ({ userId: id, name, job, hasPin: true }))}
          orderKept={isOrderKept()}
          isOpening={isOpening}
          onPin={async (userId, pin) => {
            await left.current;
            const answer = await enter(userId, pin);
            if (answer.status === 'in') goIn(userId);
            return answer;
          }}
          onPickOwn={async (userId, pin) => {
            const why = await pickOwn(userId, pin);
            if (why === null) goIn(userId);
            return why;
          }}
          cut={online ? null : { only: null, onName: pick }}
        />
      )}
    </LockDialog>
  );
}
