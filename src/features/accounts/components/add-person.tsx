'use client';

import { useState } from 'react';
import { Busy, Feedback, field, hint, label, primary, quiet, type Notice } from '@/components/owner/ui';
import { sheetFooter } from '@/features/menu/components/sheet';
import { PERSON_NAME_LETTERS } from '../schema';
import { JobCards } from './job-cards';
import { NEW_JOBS, type Job } from './jobs';

export interface NewPerson {
  readonly name: string;
  readonly job: Job;
  /** Their number or email, or null for someone who only gets a PIN for the counter. */
  readonly contact: string | null;
}

const WAYS = [
  { id: 'counter', name: 'With a PIN, at the counter', says: 'On the tablet or phone you all share.' },
  { id: 'own', name: 'On their own phone', says: 'They sign in with their number or email.' },
] as const;
type Way = (typeof WAYS)[number]['id'];

/** Someone new, in one sheet: a name, a job, and how they get in (MT-118). */
export function AddPersonForm({ onAdd, pending = false, state = { status: 'idle' } }: { readonly onAdd: (person: NewPerson) => void; readonly pending?: boolean; readonly state?: Notice }) {
  const [name, setName] = useState('');
  const [job, setJob] = useState<Job | null>(null);
  const [picked, setWay] = useState<Way>('counter');
  const [contact, setContact] = useState('');
  // An owner signs in for real: a PIN is not enough for TVs, people or the UPI ID.
  const way = job === 'owner' ? 'own' : picked;
  const missing = name.trim() === '' ? 'Type their name' : job === null ? 'Pick what they’ll do' : way === 'own' && contact.trim() === '' ? 'Type their number or email' : null;
  return (
    <form
      className="space-y-5"
      onSubmit={(event) => {
        event.preventDefault();
        if (job && !missing) onAdd({ name: name.trim(), job, contact: way === 'own' ? contact.trim() : null });
      }}
    >
      <div>
        <label htmlFor="new-name" className={label}>
          Their name
        </label>
        <input id="new-name" data-autofocus value={name} onChange={(event) => setName(event.target.value)} maxLength={PERSON_NAME_LETTERS} autoComplete="off" className={field} />
        <p className={hint}>As you call them. Guests never see it.</p>
      </div>
      <JobCards jobs={NEW_JOBS} value={job} onPick={setJob} />
      <fieldset>
        <legend className={label}>How do they get in?</legend>
        <div className="mt-1.5 grid gap-2 sm:grid-cols-2">
          {WAYS.map(({ id, name: title, says }) => (
            <label key={id} className={`flex gap-3 border border-night/30 p-3 has-checked:border-night has-checked:bg-mist has-checked:shadow-[inset_0_0_0_1px_var(--color-night)] has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-chilli ${id === 'counter' && job === 'owner' ? 'text-night-dim' : 'cursor-pointer'}`}>
              <input type="radio" name="way" checked={way === id} disabled={id === 'counter' && job === 'owner'} onChange={() => setWay(id)} className="mt-1 size-5 shrink-0 accent-night outline-none!" />
              <span>
                <span className="block font-bold">{title}</span>
                <span className="block text-[0.95rem] leading-snug text-night-soft">{id === 'counter' && job === 'owner' ? 'An owner needs their own number.' : says}</span>
              </span>
            </label>
          ))}
        </div>
      </fieldset>
      {way === 'own' ? (
        <div>
          <label htmlFor="new-contact" className={label}>
            Their mobile number or email
          </label>
          <input id="new-contact" value={contact} onChange={(event) => setContact(event.target.value)} maxLength={254} autoComplete="off" autoCapitalize="none" spellCheck={false} className={field} />
        </div>
      ) : null}
      {/* It says how they get in, since that question may be under the foot on a small phone. */}
      <div className={sheetFooter}>
        <button type="submit" className={`${primary} w-full disabled:cursor-default`} disabled={pending || missing !== null}>
          <Busy pending={pending}>{missing ?? `Add ${name.trim()}${way === 'counter' ? ' with a PIN' : ''}`}</Busy>
        </button>
        <Feedback state={state} />
      </div>
    </form>
  );
}

/** The first PIN, once and large, to say out loud. It is never put in a message (MT-118). */
export function FirstPin({ name, pin, onDone }: { readonly name: string; readonly pin: string; readonly onDone: () => void }) {
  return (
    <div>
      <p className="text-lg">
        {name}’s first PIN is
        <span className="tabular mt-3 mb-4 block border-2 border-night bg-mist py-5 text-center font-display text-[3.2rem] leading-none tracking-[0.18em] pl-[0.18em]">{pin}</span>
      </p>
      <p className="font-semibold">Tell {name} now. You won’t see it again.</p>
      <p className="mt-1 text-night-soft">At the counter, {name} taps their name, types this, and picks a PIN of their own.</p>
      <button type="button" className={`${quiet} mt-5 h-12 w-full`} onClick={onDone}>
        I’ve told {name}
      </button>
    </div>
  );
}
