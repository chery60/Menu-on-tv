'use client';

import { useActionState } from 'react';
import { IDLE } from '@/app/studio/action-state';
import { deleteDemoAction, openDemoAction } from '@/app/studio/demos/actions';
import { Busy, Feedback, quiet, textLink } from '@/components/owner/ui';
import { AskFirst } from '@/features/orders/components/studio/controls';

export interface DemoRow {
  readonly id: string;
  readonly name: string;
  /** "2 hours old". */
  readonly age: string;
  /** The demo TV shows this one now. */
  readonly isOnTv: boolean;
}

function OpenDemo({ id, name }: Pick<DemoRow, 'id' | 'name'>) {
  const [state, action, pending] = useActionState(openDemoAction, IDLE);
  return (
    <form action={action}>
      <input type="hidden" name="draftId" value={id} />
      <button type="submit" className={quiet} disabled={pending} aria-label={`Open ${name}`}>
        <Busy pending={pending}>Open</Busy>
      </button>
      <Feedback state={state} />
    </form>
  );
}

/** A rep's open demos, newest first (MT-35). */
export function DemoList({ demos }: { readonly demos: readonly DemoRow[] }) {
  return (
    <ul className="mt-3 border-t border-hairline">
      {demos.map(({ id, name, age, isOnTv }) => (
        <li key={id} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-3 border-b border-hairline py-3">
          <div className="min-w-0 flex-1 basis-40">
            <p className="text-lg leading-tight font-semibold break-words">{name}</p>
            <p className="mt-0.5 text-sm text-night-soft">{isOnTv ? `${age}. On your demo TV.` : age}</p>
          </div>
          <OpenDemo id={id} name={name} />
          <AskFirst
            label="Delete"
            question={`Delete ${name}? Its menu and TVs go too, and can’t come back.`}
            yes="Delete"
            className={`${textLink} inline-flex min-h-11 items-center px-1`}
            action={() => {
              const form = new FormData();
              form.set('draftId', id);
              return deleteDemoAction(IDLE, form);
            }}
          />
        </li>
      ))}
    </ul>
  );
}
