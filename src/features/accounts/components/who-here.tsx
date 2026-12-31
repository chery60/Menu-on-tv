'use client';

import { ArrowLeft } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { JOB_NAMES, type Job } from './jobs';
import { PickPin } from './pick-pin';
import { PinPad } from './pin-pad';

export interface NameTag {
  readonly userId: string;
  readonly name: string;
  readonly job: Job;
  readonly hasPin: boolean;
}

/** What came of four digits. `in` closes the screen. `pick-own`: it was the first PIN an owner gave them. */
export type PinAnswer = { readonly status: 'in' | 'pick-own' } | { readonly status: 'wrong'; readonly oneLeft: boolean } | { readonly status: 'locked' | 'device-locked'; readonly until: string };

interface WhoHereProps {
  readonly restaurant: string;
  /** In the order they were added, always: a hand learns the place. */
  readonly people: readonly NameTag[];
  /** The page is being read again for whoever came in. */
  readonly isOpening?: boolean;
  /** An order was being taken on this device. */
  readonly orderKept: boolean;
  readonly onPin: (userId: string, pin: string) => Promise<PinAnswer>;
  /** Set in a cut: nobody can check a PIN, so a name is enough (MT-118). `only`: this device can't sell without internet, so just this person can go on, with the page they had. */
  readonly cut?: { readonly only: string | null; readonly onName: (userId: string) => void } | null;
  /** Their own PIN, typed twice. Null when it was taken; otherwise why not, in words. */
  readonly onPickOwn: (userId: string, pin: string) => Promise<string | null>;
}

type Answered = { readonly userId: string; readonly answer: PinAnswer | null } | null;

function saysOf(answered: Answered, isOpening: boolean): string {
  if (!answered) return '';
  const { answer } = answered;
  if (!answer) return 'We got no answer. Check the internet, then try again.';
  // Someone else's page is read again before they see it.
  if (answer.status === 'in') return isOpening ? 'You’re in. Opening the page.' : 'The page didn’t open. Type your PIN again.';
  if (answer.status !== 'wrong') return '';
  return answer.oneLeft ? 'That PIN didn’t work. One more wrong try locks it for a while.' : 'That PIN didn’t work. Try again.';
}

/** Name tags by the till: tap yours, type four digits (MT-118). Night, so a glance across the counter says nobody is in. */
export function WhoHere({ restaurant, people, orderKept, isOpening = false, onPin, cut = null, onPickOwn }: WhoHereProps) {
  const [userId, setUserId] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [answered, setAnswered] = useState<Answered>(null);
  // A cut that starts while a pad is open closes it: nobody would answer.
  const person = cut ? null : (people.find((one) => one.userId === userId) ?? null);
  const mine = answered?.userId === userId ? answered : null;
  const answer = mine?.answer ?? null;
  const deviceLock = answered?.answer?.status === 'device-locked' ? answered.answer : null;

  const canPick = (id: string, hasPin: boolean): boolean => hasPin && deviceLock === null && (cut === null || cut.only === null || cut.only === id);

  const tags = useRef<HTMLUListElement>(null);
  const back = useRef<string | null>(null);
  // The pad went with the button that closed it: on to the tag it was opened from.
  useEffect(() => {
    if (userId === null && back.current) tags.current?.querySelector<HTMLElement>(`[data-person="${CSS.escape(back.current)}"]`)?.focus();
  }, [userId]);

  const pick = (next: string | null): void => {
    back.current = userId;
    setUserId(next);
    setAnswered(deviceLock ? answered : null);
  };
  const send = async (pin: string): Promise<void> => {
    if (!person) return;
    setPending(true);
    // Empty first, or a screen reader stays silent when the same thing goes wrong twice.
    setAnswered(null);
    // Without an answer nobody is in, and it isn't a wrong try either.
    const answer = await onPin(person.userId, pin).catch(() => null);
    setAnswered({ userId: person.userId, answer });
    setPending(false);
  };

  return (
    <div className="min-h-dvh bg-night px-4 py-4 text-page sm:px-8 md:grid md:grid-cols-[minmax(0,1.4fr)_minmax(18rem,1fr)] md:items-start md:gap-x-10 md:py-6 xl:gap-x-16 xl:px-16 xl:py-10">
      <section aria-labelledby="who-title" className={person ? 'max-md:hidden' : ''}>
        <p className="font-brand-mono text-[0.8rem] text-page/80">{restaurant}</p>
        <h1 id="who-title" className="mt-1 font-display text-[clamp(2.1rem,6vw,3.4rem)] leading-none">
          Who’s here?
        </h1>
        <p id="who-says" role="status" className="mt-2 mb-4 min-h-6 text-page/80">
          {orderKept ? 'An order is half taken. It’s kept. ' : ''}
          {cut ? (cut.only === null ? 'No internet, so no PIN. The record says you were picked.' : 'No internet, and this device can’t sell without it yet. Wait for it to come back.') : isOpening && !person ? 'Opening the page.' : orderKept ? '' : 'Tap your name.'}
        </p>
        <ul ref={tags} className="grid grid-cols-2 gap-2 lg:grid-cols-3">
          {people.map(({ userId: id, name, job, hasPin }) => (
            <li key={id} className="flex">
              <button
                type="button"
                data-person={id}
                disabled={!canPick(id, hasPin)}
                aria-pressed={id === userId}
                onClick={() => (cut ? cut.onName(id) : pick(id))}
                className={`flex min-h-[4.75rem] w-full flex-col items-start justify-center gap-1 border-2 px-3 py-2 text-left touch-manipulation xl:min-h-24 xl:px-4 ${canPick(id, hasPin) ? (id === userId ? 'border-chilli bg-chilli text-night' : 'border-page bg-page text-night hover:bg-telly-soft') : 'border-page/40 text-page/80'}`}
              >
                <span className="max-w-full font-display text-[1.05rem] leading-[1.25] break-words sm:text-[1.2rem] xl:text-[1.4rem]">{name}</span>
                <span className="text-sm leading-tight">{hasPin ? JOB_NAMES[job] : 'No PIN yet. Ask the owner.'}</span>
              </button>
            </li>
          ))}
        </ul>
      </section>

      <section aria-label="PIN" className={`${person ? '' : 'max-md:hidden'} md:sticky md:top-8`}>
        {deviceLock ? (
          <Locked title="This counter is locked." says={`Too many wrong PINs. Try again at ${deviceLock.until}.`} />
        ) : person ? (
          <>
            <button type="button" onClick={() => pick(null)} className="inline-flex min-h-12 items-center gap-2 font-semibold underline decoration-1 underline-offset-4 md:hidden">
              <ArrowLeft className="size-5" aria-hidden="true" />
              Not {person.name}?
            </button>
            <h2 className="mb-3 font-display text-[1.6rem] leading-[1.2] break-words md:text-[2rem]">{person.name}.</h2>
            {answer?.status === 'locked' ? (
              <Locked title={`Locked until ${answer.until}.`} says="Too many wrong PINs. Wait, or ask the owner for a new one." />
            ) : answer?.status === 'pick-own' ? (
              <PickPin key={person.userId} onPick={(pin) => onPickOwn(person.userId, pin)} />
            ) : (
              <>
                <PinPad key={person.userId} label={`${person.name}’s PIN`} says={saysOf(mine, isOpening)} pending={pending || isOpening} onPin={(pin) => void send(pin)} />
                <details className="mt-1">
                  <summary className="flex min-h-11 w-fit cursor-pointer list-none items-center font-semibold underline decoration-1 underline-offset-4">Forgot it?</summary>
                  <p className="text-page/80">Ask the owner. They make a new one under Restaurant, People.</p>
                </details>
              </>
            )}
          </>
        ) : cut ? null : (
          <p className="border border-page/40 p-6 text-page/80">Tap your name, then type your four digits here.</p>
        )}
      </section>
    </div>
  );
}

/** It takes the pad's place, and the keyboard with it. */
function Locked({ title, says }: { readonly title: string; readonly says: string }) {
  const panel = useRef<HTMLDivElement>(null);
  useEffect(() => panel.current?.focus(), []);
  return (
    <div ref={panel} role="alert" tabIndex={-1} className="border-2 border-page p-5 outline-none!">
      <p className="font-display text-[1.4rem] leading-tight">{title}</p>
      <p className="mt-2">{says}</p>
    </div>
  );
}
