'use client';

import { useState } from 'react';
import type { ActionState } from '@/app/studio/action-state';
import { Busy, card, Feedback, heading, primary, quiet } from '@/components/owner/ui';
import { Sheet, sheetFooter } from '@/features/menu/components/sheet';
import { useRun } from '@/features/orders/components/studio/use-run';
import { JOB_NAMES } from './jobs';
import { PickPin } from './pick-pin';
import type { NameTag } from './who-here';

export interface SetUpCounterProps {
  readonly people: readonly NameTag[];
  /** The owner doing this. Without a PIN of theirs nobody could open the counter again. */
  readonly you: string;
  readonly pickOwn: (pin: string) => Promise<string | null>;
  /** Ends this browser's sign-in and locks it as the counter. */
  readonly makeCounter: () => Promise<ActionState>;
  /** Whoever set it up is signed out here now, so the page has to go. */
  readonly onDone: () => void;
}

/** "Use this device as the counter", in Orders setup: once for a device, by an owner (MT-118). */
export function SetUpCounter(props: SetUpCounterProps) {
  const [isOpen, setIsOpen] = useState(false);
  return (
    <section aria-labelledby="counter-title" className={card}>
      <h2 id="counter-title" className={heading}>
        The shared counter.
      </h2>
      <p className="mt-2 max-w-[44rem] text-night-soft">One tablet or phone for everyone at the counter. Each person taps their name and types a PIN, so every bill says who took it.</p>
      <button type="button" className={`${quiet} mt-4 h-12`} onClick={() => setIsOpen(true)}>
        Use this device as the counter
      </button>
      {isOpen ? <Steps {...props} onClose={() => setIsOpen(false)} /> : null}
    </section>
  );
}

function Steps({ people, you, pickOwn, makeCounter, onDone, onClose }: SetUpCounterProps & { readonly onClose: () => void }) {
  const [hasOwn, setHasOwn] = useState(people.some(({ userId, hasPin }) => userId === you && hasPin));
  const { pending, state, run } = useRun();
  const others = people.filter(({ userId }) => userId !== you);
  if (!hasOwn) {
    return (
      <Sheet title="First, your own PIN" onClose={onClose}>
        <p className="mb-4 text-night-soft">You open the counter with it too, if nobody else can.</p>
        <div className="-mx-5 -mb-6 bg-night px-5 pt-5 pb-6 text-page">
          <PickPin
            onPick={async (pin) => {
              const why = await pickOwn(pin);
              if (why === null) setHasOwn(true);
              return why;
            }}
          />
        </div>
      </Sheet>
    );
  }
  return (
    <Sheet title="Use this device as the counter" held={pending} onClose={onClose}>
      <p className="font-semibold">This signs you out here.</p>
      <p className="mt-1 text-night-soft">With your PIN you can do a manager’s work on it. For TVs, people and setup, use your own phone.</p>
      <h3 className="mt-5 font-semibold">Who can use it</h3>
      <ul className="mt-2 divide-y divide-hairline border-y border-hairline">
        {[...people.filter(({ userId }) => userId === you).map((one) => ({ ...one, hasPin: true })), ...others].map(({ userId, name, job, hasPin }) => (
          <li key={userId} className="flex justify-between gap-4 py-2.5">
            <span className="min-w-0 break-words">
              {name}, {JOB_NAMES[job].toLowerCase()}
            </span>
            <span className={`shrink-0 ${hasPin ? 'text-night-soft' : 'font-semibold'}`}>{hasPin ? 'Has a PIN' : 'No PIN yet'}</span>
          </li>
        ))}
      </ul>
      {others.every(({ hasPin }) => hasPin) ? null : <p className="mt-2 text-sm text-night-soft">Make the missing ones on your phone, under Restaurant, People. You can do that after this.</p>}
      <div className={sheetFooter}>
        <button type="button" className={`${primary} w-full`} disabled={pending} onClick={() => run(makeCounter, onDone)}>
          <Busy pending={pending}>Make this the counter</Busy>
        </button>
        <Feedback state={state} />
      </div>
    </Sheet>
  );
}
