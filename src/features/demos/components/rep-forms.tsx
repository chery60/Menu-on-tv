'use client';

import { useActionState, useState } from 'react';
import { IDLE, type ActionState } from '@/app/studio/action-state';
import { addRepAction, removeRepAction } from '@/app/tracker/reps/actions';

/** The team area's own look: the tracker's, in light and dark. */
const input = 'mt-1 block h-11 w-full rounded-md border border-rule bg-paper px-3 text-base font-normal text-ink';
const button = 'h-11 rounded-md border border-rule px-4 text-sm font-semibold text-ink hover:bg-hover disabled:opacity-60';
const textButton = 'min-h-11 rounded text-sm text-ink-dim underline underline-offset-4 hover:text-ink disabled:opacity-60';

const Said = ({ state }: { readonly state: ActionState }) => (
  <p role={state.status === 'error' ? 'alert' : 'status'} className={`text-sm ${state.status === 'error' ? 'text-danger' : 'text-ink'} ${state.message ? 'mt-2' : ''}`}>
    {state.message}
  </p>
);

export function AddRep() {
  const [state, add, pending] = useActionState(addRepAction, IDLE);
  // React empties a form after its action. What was typed stays when it was refused.
  const [name, setName] = useState('');
  const [contact, setContact] = useState('');
  const [settled, setSettled] = useState(state);
  if (state !== settled) {
    setSettled(state);
    if (state.status === 'ok') {
      setName('');
      setContact('');
    }
  }
  return (
    <form action={add}>
      <div className="grid gap-3 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
        <label className="text-sm font-semibold text-ink">
          Name
          <input name="name" required maxLength={40} autoComplete="off" value={name} onChange={(event) => setName(event.currentTarget.value)} className={input} />
        </label>
        <label className="text-sm font-semibold text-ink">
          Mobile number or email
          <input name="identifier" required autoComplete="off" autoCapitalize="none" spellCheck={false} value={contact} onChange={(event) => setContact(event.currentTarget.value)} className={input} />
        </label>
        <button type="submit" disabled={pending} className={button}>
          {pending ? 'Adding' : 'Add rep'}
        </button>
      </div>
      <Said state={state} />
    </form>
  );
}

/** Asks first: a removed rep loses their open demos. */
export function RemoveRep({ userId, name, openDrafts }: { readonly userId: string; readonly name: string; readonly openDrafts: number }) {
  const [isAsking, setIsAsking] = useState(false);
  const [state, remove, pending] = useActionState(removeRepAction, IDLE);
  if (!isAsking) {
    return (
      <button type="button" className={textButton} onClick={() => setIsAsking(true)}>
        Remove<span className="sr-only"> {name}</span>
      </button>
    );
  }
  return (
    <form action={remove}>
      <input type="hidden" name="userId" value={userId} />
      <p className="text-sm text-ink">{openDrafts === 0 ? `Remove ${name}?` : `Remove ${name}? They can’t open their ${openDrafts === 1 ? 'demo' : `${openDrafts} demos`} any more.`}</p>
      <div className="mt-1 flex flex-wrap justify-end gap-x-4">
        <button type="button" className={textButton} disabled={pending} onClick={() => setIsAsking(false)} autoFocus>
          Keep
        </button>
        <button type="submit" disabled={pending} className={button}>
          {pending ? 'Removing' : 'Remove'}
        </button>
      </div>
      <Said state={state} />
    </form>
  );
}
