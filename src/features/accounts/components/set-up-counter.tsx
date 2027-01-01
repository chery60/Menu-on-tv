'use client';

import { useEffect, useRef, useState } from 'react';
import type { ActionState } from '@/app/studio/action-state';
import { Busy, card, Feedback, field, heading, hint, label, primary, quiet } from '@/components/owner/ui';
import { makeCounter } from '@/features/counter/client';
import type { NameTag } from '@/features/counter/contract';
import { Sheet, sheetFooter } from '@/features/menu/components/sheet';
import { useRun } from '@/features/orders/components/studio/use-run';
import { PERSON_NAME_LETTERS } from '../schema';
import { send, type FormAction } from './send';
import { Counters, type CountersProps } from './counters';
import { JOB_NAMES } from './jobs';
import { OwnPinSheet } from './own-pin';

interface SetUpProps {
  readonly people: readonly NameTag[];
  /** The owner doing this. Without a name and a PIN of theirs nobody could open the counter again. */
  readonly you: string;
  readonly actions: {
    readonly changePersonAction: FormAction;
    readonly pickMyPinAction: (pin: string) => Promise<ActionState>;
    readonly stopCounterAction: CountersProps['stop'];
  };
}

/** The shared counter, in Orders setup: makes this device one, and stops one from anywhere (MT-118). */
export function SetUpCounter({ counters, timeZone, now, ...setUp }: SetUpProps & Omit<CountersProps, 'stop'>) {
  const [isOpen, setIsOpen] = useState(false);
  const title = useRef<HTMLHeadingElement>(null);
  // From the link in People: this part of the page arrives after the browser looked for it.
  useEffect(() => {
    if (window.location.hash !== `#${title.current?.id}`) return;
    title.current?.scrollIntoView();
    title.current?.focus({ preventScroll: true });
  }, []);
  return (
    <section aria-labelledby="counter-title" className={card}>
      <h2 ref={title} id="counter-title" tabIndex={-1} className={`${heading} outline-none`}>
        The shared counter.
      </h2>
      <p className="mt-2 max-w-[44rem] text-night-soft">One tablet or phone for everyone at the counter. Each person taps their name and types a PIN, so every bill says who took it.</p>
      <button type="button" className={`${quiet} mt-4 h-auto! min-h-12 py-2`} onClick={() => setIsOpen(true)}>
        Use this device as the counter
      </button>
      <Counters counters={counters} timeZone={timeZone} now={now} stop={setUp.actions.stopCounterAction} />
      {isOpen ? <Steps {...setUp} onClose={() => setIsOpen(false)} /> : null}
    </section>
  );
}

/** Whoever set it up is signed out here now, so every page kept in this tab has to go. */
// eslint-disable-next-line @next/next/no-location-assign-relative-destination
const goToNames = (): void => window.location.assign('/studio/orders');

function Steps({ people, you, actions, onClose }: SetUpProps & { readonly onClose: () => void }) {
  const me = people.find(({ userId }) => userId === you);
  const [hasOwn, setHasOwn] = useState(me?.hasPin ?? false);
  const { pending, state, run } = useRun();
  if (!me) return <YourName save={(name) => send(actions.changePersonAction, { id: you, name })} onClose={onClose} />;
  if (!hasOwn) return <OwnPinSheet key="pin" title="First, your own PIN" pick={actions.pickMyPinAction} onPicked={() => setHasOwn(true)} onClose={onClose} />;
  const make = async (): Promise<ActionState> => {
    const why = await makeCounter();
    return why === null ? { status: 'ok' } : { status: 'error', message: why };
  };
  return (
    <Sheet key="ready" title="Use this device as the counter" held={pending} onClose={onClose}>
      <p className="font-semibold">This signs you out here.</p>
      <p className="mt-1 text-night-soft">With your PIN you can do a manager’s work on it. For TVs, people and setup, use your own phone.</p>
      <h3 className="mt-5 font-semibold">Who can use it</h3>
      <ul className="mt-2 divide-y divide-hairline border-y border-hairline">
        {[{ ...me, hasPin: true }, ...people.filter((one) => one !== me)].map(({ userId, name, job, hasPin }) => (
          <li key={userId} className="flex justify-between gap-4 py-2.5">
            <span className="min-w-0 break-words">
              {name}, {JOB_NAMES[job].toLowerCase()}
            </span>
            <span className={`shrink-0 ${hasPin ? 'text-night-soft' : 'font-semibold'}`}>{hasPin ? 'Has a PIN' : 'No PIN yet'}</span>
          </li>
        ))}
      </ul>
      <p className="mt-2 text-sm text-night-soft">Someone missing, or no PIN yet? Give them a name and a PIN on your phone, under Restaurant, People. You can do that after this.</p>
      <div className={sheetFooter}>
        <button type="button" className={`${primary} w-full`} disabled={pending} onClick={() => run(make, goToNames)}>
          <Busy pending={pending}>Make this the counter</Busy>
        </button>
        <Feedback state={state} />
      </div>
    </Sheet>
  );
}

/** The page is read again with the name on it, and the next step takes this one's place. */
function YourName({ save, onClose }: { readonly save: (name: string) => Promise<ActionState>; readonly onClose: () => void }) {
  const [name, setName] = useState('');
  const { pending, state, run } = useRun();
  return (
    <Sheet key="name" title="First, your name" held={pending} onClose={onClose}>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          run(() => save(name.trim()));
        }}
      >
        <label htmlFor="my-name" className={label}>
          Your name
        </label>
        <input id="my-name" data-autofocus required value={name} onChange={(event) => setName(event.target.value)} maxLength={PERSON_NAME_LETTERS} autoComplete="given-name" className={field} />
        <p className={hint}>The counter shows it, and your bills say it to you and your managers. Guests never see it.</p>
        <div className={sheetFooter}>
          <button type="submit" className={`${primary} w-full`} disabled={pending || name.trim() === ''}>
            <Busy pending={pending}>Save my name</Busy>
          </button>
          <Feedback state={state} />
        </div>
      </form>
    </Sheet>
  );
}
