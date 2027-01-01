'use client';

import { Pencil } from 'lucide-react';
import { useActionState, useEffect, useRef, useState } from 'react';
import { IDLE } from '@/app/studio/action-state';
import { renameDemoAction } from '@/app/studio/demos/actions';
import { Busy, Feedback, field, hint, label, primary } from '@/components/owner/ui';
import { closeSheet, Sheet } from '@/features/menu/components/sheet';

function NameForm({ draftId, name }: { readonly draftId: string; readonly name: string }) {
  const [state, action, pending] = useActionState(renameDemoAction, IDLE);
  const form = useRef<HTMLFormElement>(null);
  useEffect(() => {
    if (state.status === 'ok') closeSheet(form.current);
  }, [state]);
  return (
    <form ref={form} action={action}>
      <input type="hidden" name="draftId" value={draftId} />
      <label htmlFor="demo-name" className={label}>
        The shop’s name
      </label>
      <input id="demo-name" name="name" required maxLength={60} defaultValue={name} autoComplete="off" autoCapitalize="words" enterKeyHint="done" data-autofocus className={field} />
      <p className={hint}>It goes at the top of every screen.</p>
      <button type="submit" className={`${primary} mt-4`} disabled={pending}>
        <Busy pending={pending}>Save name</Busy>
      </button>
      <Feedback state={state} />
    </form>
  );
}

/** Whose demo this is. Tapping it puts the name right, as Restaurant isn't there in a demo (MT-35). */
export function RenameDemo({ draftId, name }: { readonly draftId: string; readonly name: string }) {
  const [isOpen, setIsOpen] = useState(false);
  return (
    <>
      <button type="button" onClick={() => setIsOpen(true)} aria-label={`Demo for ${name}. Change the name`} className="flex min-h-11 max-w-full items-center gap-2 text-left text-base leading-tight hover:text-masala">
        <span className="min-w-0 break-words">
          <span className="font-brand-mono text-sm text-night-soft">Demo for</span> <strong className="block font-bold">{name}</strong>
        </span>
        <Pencil className="size-4 shrink-0" aria-hidden="true" />
      </button>
      {isOpen ? (
        <Sheet title="Change the name" onClose={() => setIsOpen(false)}>
          <NameForm draftId={draftId} name={name} />
        </Sheet>
      ) : null}
    </>
  );
}
