'use client';

import { useState } from 'react';
import { IDLE, type ActionState } from '@/app/studio/action-state';
import { quiet } from '@/components/owner/ui';
import { Sheet } from '@/features/menu/components/sheet';
import { useRun } from '@/features/orders/components/studio/use-run';
import { AddPersonForm, FirstPin, type NewPerson } from './add-person';
import { PeopleList, ShareLink, type Person } from './people-list';
import { PersonSheet } from './person-sheet';

type FormAction<T extends ActionState = ActionState> = (previous: ActionState, form: FormData) => Promise<T>;
type WithPin = ActionState & { readonly pin?: string };

export interface PeopleActions {
  readonly addPersonAction: FormAction;
  readonly addAtCounterAction: FormAction<WithPin>;
  readonly changePersonAction: FormAction;
  readonly removePersonAction: FormAction;
  readonly cancelInviteAction: FormAction;
  readonly newPinAction: (userId: string) => Promise<WithPin>;
}

const send = <T extends ActionState>(action: FormAction<T>, fields: Readonly<Record<string, string>>): Promise<T> => {
  const form = new FormData();
  Object.entries(fields).forEach(([name, value]) => form.set(name, value));
  return action(IDLE, form);
};

/** Who works here: everyone in a row, and a sheet for each and for someone new (MT-118). */
export function People({ people, actions }: { readonly people: readonly Person[]; readonly actions: PeopleActions }) {
  const [open, setOpen] = useState<string | null>(null);
  const [isAdding, setIsAdding] = useState(false);
  const person = people.find(({ userId }) => userId === open);
  const isOnlyOwner = person?.job === 'owner' && !person.invite && people.filter(({ job, invite }) => job === 'owner' && !invite).length === 1;
  return (
    <>
      <PeopleList people={people} onOpen={setOpen} />
      <button type="button" className={`${quiet} mt-4 h-12 w-full sm:w-auto`} onClick={() => setIsAdding(true)}>
        Add someone
      </button>
      {person ? (
        <PersonSheet
          key={person.userId}
          person={person}
          isOnlyOwner={isOnlyOwner}
          onClose={() => setOpen(null)}
          actions={{
            // What stays isn't sent: an older job can't be given again.
            save: (id, { name, job }) => send(actions.changePersonAction, { id, ...(name === person.name ? {} : { name }), ...(job === person.job ? {} : { role: job }) }),
            newPin: actions.newPinAction,
            remove: (id) => (person.invite ? send(actions.cancelInviteAction, { inviteId: id }) : send(actions.removePersonAction, { userId: id })),
          }}
        />
      ) : null}
      {isAdding ? <AddSheet people={people} actions={actions} onClose={() => setIsAdding(false)} /> : null}
    </>
  );
}

interface Added {
  readonly name: string;
  readonly isAtCounter: boolean;
  readonly says: string;
  readonly pin?: string;
}

function AddSheet({ people, actions, onClose }: { readonly people: readonly Person[]; readonly actions: PeopleActions; readonly onClose: () => void }) {
  const { pending, state, run } = useRun();
  const [added, setAdded] = useState<Added | null>(null);
  const add = ({ name, job, contact }: NewPerson): void =>
    run(
      (): Promise<WithPin> => (contact === null ? send(actions.addAtCounterAction, { name, role: job }) : send(actions.addPersonAction, { name, role: job, identifier: contact })),
      ({ message, pin }) => setAdded({ name, isAtCounter: contact === null, says: message ?? '', pin }),
    );
  if (!added) {
    return (
      <Sheet key="form" title="Add someone" held={pending} onClose={onClose}>
        <AddPersonForm onAdd={add} pending={pending} state={state} />
      </Sheet>
    );
  }
  if (added.pin) {
    return (
      <Sheet key="pin" title={`${added.name} is added`} onClose={onClose}>
        <FirstPin name={added.name} pin={added.pin} onDone={onClose} />
      </Sheet>
    );
  }
  // The page was read again with them on it, the newest last.
  const invite = added.isAtCounter ? undefined : people.findLast(({ name, invite: link }) => name === added.name && link)?.invite;
  return (
    <Sheet key="done" title={`${added.name} is added`} onClose={onClose}>
      <p className="text-lg">{invite ? `${added.name} is in once they sign in with that number or email. Send them the link.` : added.says}</p>
      <div className="mt-5 flex flex-wrap gap-3">
        {invite ? <ShareLink {...invite} /> : null}
        <button type="button" className={`${quiet} h-12`} onClick={onClose}>
          Done
        </button>
      </div>
    </Sheet>
  );
}
