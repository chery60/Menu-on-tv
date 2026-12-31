'use client';

import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Busy, Feedback, field, hint, label, quiet } from '@/components/owner/ui';
import type { ActionState } from '@/app/studio/action-state';
import type { SetupStation } from '../../setup-contract';
import { useRun } from './use-run';

/** A button for something that can't be taken back: it says what will happen, and waits for a yes. */
export function AskFirst({ label: text, question, yes, className = quiet, action, done }: { readonly label: string; readonly question: string; readonly yes: string; readonly className?: string; readonly action: () => Promise<ActionState>; readonly done?: () => void }) {
  const [asking, setAsking] = useState(false);
  const { pending, state, run } = useRun();
  // The button that was tapped is gone: on to the question, and back.
  const here = useRef<HTMLElement | null>(null);
  const turned = useRef(false);
  const ask = (next: boolean): void => {
    turned.current = true;
    setAsking(next);
  };
  useEffect(() => {
    if (turned.current) here.current?.focus();
  }, [asking]);
  if (!asking) {
    return (
      <div>
        <button ref={(element) => void (here.current = element)} type="button" className={className} onClick={() => ask(true)}>
          {text}
        </button>
        <Feedback state={state} />
      </div>
    );
  }
  return (
    <div className="basis-full border-l-4 border-chilli bg-masala-soft p-4">
      <p ref={(element) => void (here.current = element)} tabIndex={-1} className="font-semibold outline-none">
        {question}
      </p>
      <div className="mt-3 flex flex-wrap gap-2">
        <button
          type="button"
          className={quiet}
          disabled={pending}
          onClick={() =>
            run(action, () => {
              ask(false);
              done?.();
            })
          }
        >
          <Busy pending={pending}>{yes}</Busy>
        </button>
        <button type="button" className={quiet} onClick={() => ask(false)}>
          Go back
        </button>
      </div>
      <Feedback state={state} />
    </div>
  );
}

/** A setting that saves the moment it is flipped. */
export function Toggle({ name, line, on, action }: { readonly name: string; readonly line: string; readonly on: boolean; readonly action: (on: boolean) => Promise<ActionState> }) {
  const { pending, state, run } = useRun();
  return (
    <li className="py-3">
      <label className="flex min-h-11 cursor-pointer items-start justify-between gap-4">
        <span>
          <span className="block font-semibold">{name}</span>
          <span className="block text-sm text-night-soft">{line}</span>
        </span>
        <input type="checkbox" role="switch" checked={pending ? !on : on} disabled={pending} onChange={(event) => run(() => action(event.target.checked))} className="mt-1 size-7 shrink-0 accent-night" />
      </label>
      {state.status === 'error' ? <Feedback state={state} /> : null}
    </li>
  );
}

/** One field and its Save, for names and numbers. */
export function SaveField({ id, name, value, numeric = false, maxLength, action, help }: { readonly id: string; readonly name: string; readonly value: string; readonly numeric?: boolean; readonly maxLength: number; readonly action: (value: string) => Promise<ActionState>; readonly help?: string }) {
  const { pending, state, run } = useRun();
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        const typed = String(new FormData(event.currentTarget).get('value') ?? '');
        run(() => action(typed));
      }}
    >
      <label htmlFor={id} className={label}>
        {name}
      </label>
      <div className="flex items-end gap-2">
        <input id={id} name="value" defaultValue={value} required maxLength={maxLength} inputMode={numeric ? 'numeric' : undefined} pattern={numeric ? '[0-9]+' : undefined} autoComplete="off" className={`${field} min-w-0 flex-1`} />
        <button type="submit" className={`${quiet} h-12 shrink-0`} disabled={pending}>
          <Busy pending={pending}>Save</Busy>
        </button>
      </div>
      {help ? <p className={hint}>{help}</p> : null}
      <Feedback state={state} />
    </form>
  );
}

/** Which stations a kitchen display shows. Nothing to ask while there is only one. */
export function StationChoice({ stations, chosen, onChange }: { readonly stations: readonly SetupStation[]; readonly chosen: readonly string[] | null; readonly onChange: (stationIds: readonly string[] | null) => void }) {
  if (stations.length < 2) return null;
  const flip = (id: string, on: boolean): void => {
    const next = stations.map((station) => station.id).filter((entry) => (entry === id ? on : (chosen ?? stations.map((station) => station.id)).includes(entry)));
    onChange(next.length === stations.length ? null : next);
  };
  return (
    <fieldset>
      <legend className={label}>Shows orders for</legend>
      <div className="mt-1 divide-y divide-hairline border-y border-hairline">
        {stations.map((station) => (
          <Check key={station.id} name={station.name} checked={chosen === null || chosen.includes(station.id)} onChange={(on) => flip(station.id, on)} />
        ))}
      </div>
    </fieldset>
  );
}

export function Check({ name, detail, checked, onChange }: { readonly name: string; readonly detail?: ReactNode; readonly checked: boolean; readonly onChange: (checked: boolean) => void }) {
  return (
    <label className="flex min-h-12 cursor-pointer items-center gap-3 py-2">
      <input type="checkbox" checked={checked} onChange={(event) => onChange(event.target.checked)} className="size-6 shrink-0 accent-night" />
      <span className="min-w-0 font-semibold">{name}</span>
      {detail ? <span className="ml-auto text-right text-sm text-night-dim">{detail}</span> : null}
    </label>
  );
}

export const codeField = `${field} font-brand-mono text-xl tracking-[0.2em] uppercase`;
