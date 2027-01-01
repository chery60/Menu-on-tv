'use client';

import { useState } from 'react';
import type { ActionState } from '@/app/studio/action-state';
import { Busy, Feedback, field, hint, label, primary, quiet } from '@/components/owner/ui';
import { PERSON_NAME_LETTERS } from '../schema';
import { Sheet, sheetFooter } from '@/features/menu/components/sheet';
import { AskFirst } from '@/features/orders/components/studio/controls';
import { useRun } from '@/features/orders/components/studio/use-run';
import { FirstPin } from './add-person';
import { OwnPinSheet } from './own-pin';
import { JobCards } from './job-cards';
import { NEW_JOBS, type Job } from './jobs';
import { ShareLink, type Person } from './people-list';

export interface PersonActions {
  readonly save: (userId: string, next: { readonly name: string; readonly job: Job }) => Promise<ActionState>;
  /** Your own, which nobody else ever sees. */
  readonly pickMyPin: (pin: string) => Promise<ActionState>;
  /** A new first PIN, shown this once. */
  readonly newPin: (userId: string) => Promise<ActionState & { readonly pin?: string }>;
  readonly remove: (userId: string) => Promise<ActionState>;
}

const PIN_SAYS = { none: 'No PIN yet.', first: 'Has a first PIN and hasn’t used it yet.', own: 'Has a PIN of their own.' } as const;

/** One person: their name, what they do, their PIN, and taking them off (MT-118). Someone who hasn't signed in yet has the link to send in the PIN's place. */
export function PersonSheet({ person, isOnlyOwner, actions, onClose }: { readonly person: Person; readonly isOnlyOwner: boolean; readonly actions: PersonActions; readonly onClose: () => void }) {
  const { userId, contact, isYou, pin, trouble, invite } = person;
  const [name, setName] = useState(person.name ?? '');
  const [job, setJob] = useState(person.job);
  const [shown, setShown] = useState<string | null>(null);
  const [isPicking, setIsPicking] = useState(false);
  const saving = useRun();
  const making = useRun();
  const called = person.name ?? contact ?? 'them';
  const isSame = name.trim() === (person.name ?? '') && job === person.job;
  // Staff is for whoever has it already. An owner needs a number or email of their own.
  const jobs = [...(person.job === 'staff' ? (['staff'] as const) : []), ...NEW_JOBS.filter((one) => one !== 'owner' || contact !== null)];

  if (shown) {
    return (
      <Sheet title="A new PIN" onClose={onClose}>
        <FirstPin name={called} pin={shown} onDone={onClose} />
      </Sheet>
    );
  }
  if (isPicking) return <OwnPinSheet key="own" title="Your own PIN" pick={actions.pickMyPin} onPicked={() => setIsPicking(false)} onClose={() => setIsPicking(false)} />;
  return (
    <Sheet key="person" title={called} held={saving.pending || making.pending} onClose={onClose}>
      <form
        className="space-y-5"
        onSubmit={(event) => {
          event.preventDefault();
          saving.run(() => actions.save(userId, { name: name.trim(), job }), onClose);
        }}
      >
        <div>
          <label htmlFor="person-name" className={label}>
            Name
          </label>
          <input id="person-name" value={name} onChange={(event) => setName(event.target.value)} maxLength={PERSON_NAME_LETTERS} autoComplete="off" className={field} />
          <p className={hint}>{invite ? `Will sign in with ${contact}. ` : contact ? `Signs in with ${contact}. ` : 'Only at the counter. '}Old bills keep the name from that day.</p>
        </div>
        {isOnlyOwner ? <p>{isYou ? 'You’re the only owner' : 'They’re the only owner'}, so this job stays until someone else is one too.</p> : <JobCards jobs={jobs} value={job} onPick={setJob} legend={isYou ? 'What you do' : 'What they do'} />}
        {invite ? (
          <section aria-labelledby="link-title" className="border-t border-hairline pt-4">
            <h3 id="link-title" className="font-semibold">
              Hasn’t signed in yet
            </h3>
            <p className="mt-1 mb-3 text-night-soft">They’re in once they sign in with {contact}. You can give them a PIN after that.</p>
            <ShareLink {...invite} />
          </section>
        ) : (
          <section aria-labelledby="pin-title" className="border-t border-hairline pt-4">
            <h3 id="pin-title" className="font-semibold">
              PIN for the counter
            </h3>
            {/* The counter shows names, never a number. */}
            <p className="mt-1 text-night-soft">{person.name === null ? `Give ${isYou ? 'yourself' : 'them'} a name first and save it. The counter shows it.` : (trouble ?? PIN_SAYS[pin])}</p>
            {person.name === null ? null : (
              <button type="button" className={`${quiet} mt-3 h-12`} disabled={making.pending} onClick={() => isYou ? setIsPicking(true) : making.run(() => actions.newPin(userId), ({ pin: made }) => setShown(made ?? null))}>
                <Busy pending={making.pending}>{isYou ? (pin === 'none' ? 'Pick your PIN' : 'Pick a new PIN') : pin === 'none' ? 'Make a PIN' : 'Make a new PIN'}</Busy>
              </button>
            )}
            {pin === 'none' ? null : <p className={hint}>The old one stops working.</p>}
            <Feedback state={making.state} />
          </section>
        )}
        {isOnlyOwner ? null : (
          <div className="border-t border-hairline pt-4">
            <AskFirst
              label={isYou ? 'Leave this restaurant' : invite ? 'Cancel the invite' : `Remove ${called}`}
              question={isYou ? 'Leave? You can’t open this restaurant any more.' : invite ? `Cancel the invite? ${called} can’t join with it any more.` : `Remove ${called}? They’re out from their next tap. Old bills keep their name.`}
              yes={isYou ? 'Yes, leave' : invite ? 'Yes, cancel it' : `Yes, remove ${called}`}
              action={() => actions.remove(userId)}
              done={onClose}
            />
          </div>
        )}
        <div className={sheetFooter}>
          <button type="submit" className={`${primary} w-full disabled:cursor-default`} disabled={saving.pending || isSame || name.trim() === ''}>
            <Busy pending={saving.pending}>{name.trim() === '' ? 'Type a name' : isSame ? 'Nothing changed' : 'Save'}</Busy>
          </button>
          <Feedback state={saving.state} />
        </div>
      </form>
    </Sheet>
  );
}
