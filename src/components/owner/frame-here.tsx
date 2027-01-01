'use client';

import { LogOut } from 'lucide-react';
import { useEffect, useSyncExternalStore } from 'react';
import { CounterLock, type CounterActions } from '@/features/accounts/components/counter-lock';
import type { Job } from '@/features/accounts/components/jobs';
import { enter, leave, noteTap, pickOwn } from '@/features/counter/client';
import type { CounterPage } from '@/features/counter/contract';
import { SignOut } from '@/features/orders/components/offline/sign-out';
import { pickByName, useInternet } from '@/features/orders/offline';
import { cell, OwnerTabs, type OwnerSection } from './owner-tabs';

/**
 * What the bar shows that depends on who is here (MT-118). Every page asks the server, and until it answers the bar shows
 * what the last page had: a cashier's tabs don't flash six, and the lock never leaves the screen in between.
 */
const last: { job?: Job; counter?: CounterPage | null } = {};
const never = (): (() => void) => () => undefined;

/** `job` undefined: not known yet. */
export function TabsHere({ current, job, isPhone }: { readonly current: OwnerSection; readonly job?: Job; readonly isPhone?: boolean }) {
  const before = useSyncExternalStore(never, () => last.job, () => undefined);
  useEffect(() => {
    if (job) last.job = job;
  }, [job]);
  return <OwnerTabs current={current} job={job ?? before ?? 'owner'} isPhone={isPhone} />;
}

export const COUNTER_ACTIONS: CounterActions = { leave, enter, pickOwn, pickByName, tapped: noteTap };

/** Sign out, or on a shared counter who is in, with Switch and the lock. `counter` undefined: not known yet. */
export function CornerHere({ counter }: { readonly counter?: CounterPage | null }) {
  const before = useSyncExternalStore(never, () => last.counter, () => undefined);
  const online = useInternet();
  useEffect(() => {
    if (counter !== undefined) last.counter = counter;
  }, [counter]);
  const now = counter === undefined ? before : counter;
  // It stays in a cut too. Signing out doesn't work then, and the bar needs the room.
  if (now) return <CounterLock {...now} actions={COUNTER_ACTIONS} />;
  if (online === false) return null;
  const label = (
    <>
      <LogOut className="size-4" aria-hidden="true" />
      <span className="sr-only sm:not-sr-only">Sign out</span>
    </>
  );
  // It may be a shared counter: there anyone could tap it, without a PIN, and the tablet couldn't sell in a cut. Only its place is kept.
  if (now === undefined) return <span className={`${cell} invisible`}>{label}</span>;
  return (
    <SignOut formClass="flex" className={`${cell} text-night-soft`}>
      {label}
    </SignOut>
  );
}
