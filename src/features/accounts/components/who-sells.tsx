'use client';

import { useEffect, useRef } from 'react';
import { leave } from '@/features/counter/client';
import { pickByName, useInternet, useSnapshot } from '@/features/orders/offline';
import { NOT_NOTED } from './counter-lock';
import { isOrderKept, LockDialog, useLockWhenIdle } from './lock-dialog';
import { enterCounter, lockCounter, useCounterState } from './locked';
import { SwitchCell } from './switch-cell';
import { WhoHere } from './who-here';

/** A page from the server: only there can a PIN be checked. */
// eslint-disable-next-line @next/next/no-location-assign-relative-destination
const toNames = (): void => window.location.assign('/studio/counter?next=/studio/orders');

/** Who is at a shared counter on the page for selling without internet: by what this device kept, and by name alone (MT-118). Nothing on any other device. */
export function WhoSells() {
  const online = useInternet();
  const snapshot = useSnapshot();
  const { isLocked } = useCounterState();
  const lock = useRef<HTMLDialogElement>(null);
  const people = snapshot?.counter?.people ?? [];
  const isCounter = people.length > 0;
  const here = people.find(({ id }) => id === snapshot?.personId);
  const isLeaving = isCounter && isLocked && online === true;
  const isShown = isCounter && (isLocked || (!here && online !== true));
  useLockWhenIdle(isCounter && !isShown && here !== undefined);
  useEffect(() => {
    // Whoever was in goes out first, or they would go straight on to Orders.
    if (isLeaving) void leave().catch(() => undefined).finally(toNames);
  }, [isLeaving]);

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
    <>
      {here ? <SwitchCell name={here.name} onSwitch={lockCounter} /> : null}
      {isShown ? (
        <LockDialog lock={lock}>
          {isLeaving ? (
            <div className="px-4 py-4 text-page sm:px-8">
              <h1 id="who-title" className="font-display text-[clamp(2.1rem,6vw,3.4rem)] leading-none">
                Who’s here?
              </h1>
              <p id="who-says" role="status" className="mt-2 text-page/80">
                The internet is back. Opening the names.
              </p>
            </div>
          ) : (
            <WhoHere restaurant={snapshot?.name ?? ''} people={people.map(({ id, name, job }) => ({ userId: id, name, job, hasPin: true }))} orderKept={isOrderKept()} onPin={() => Promise.reject(new Error('No PIN without internet'))} onPickOwn={async () => null} cut={{ only: null, onName: pick }} />
          )}
        </LockDialog>
      ) : null}
    </>
  );
}
