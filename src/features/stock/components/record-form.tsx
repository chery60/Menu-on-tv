'use client';

import { useState, type FormEvent } from 'react';
import { aboveTabBar, Busy, Feedback, primary, textLink } from '@/components/owner/ui';
import { useRun } from '@/features/orders/components/studio/use-run';
import { readAmount } from '../amounts';
import type { NewerCount, RecordKind, StockActions, StockIngredient } from '../contract';
import { AmountBox, draftText, EMPTY, type AmountDraft } from './amount-box';
import { countedText, RECORDS, UNIT_NAMES, weThink } from './words';

type Drafts = Readonly<Record<string, AmountDraft>>;
type Sentences = Readonly<Record<string, string>>;

/** The list with a box beside each name: fill the ones you need, save once (MT-116). */
export function RecordForm({ kind, ingredients, record, onSaved, onCancel }: { readonly kind: RecordKind; readonly ingredients: readonly StockIngredient[]; readonly record: StockActions['recordStockAction']; readonly onSaved: (count: number) => void; readonly onCancel: () => void }) {
  // Kept until a save works, so one sent twice is recorded once.
  const [key] = useState(() => crypto.randomUUID());
  const { pending, state, run } = useRun();
  const [drafts, setDrafts] = useState<Drafts>({});
  const [problems, setProblems] = useState<Sentences>({});
  const [newer, setNewer] = useState<Readonly<Record<string, NewerCount>>>({});
  const [seen, setSeen] = useState<Sentences>({});
  const [askedAt, setAskedAt] = useState(0);
  const filled = ingredients.filter(({ id }) => drafts[id]?.typed.trim());
  const undecided = filled.filter(({ id }) => newer[id]);
  /** Opened from one ingredient: one large box. */
  const only = ingredients.length === 1 ? ingredients[0] : undefined;

  const change = (id: string, draft: AmountDraft): void => {
    setDrafts({ ...drafts, [id]: draft });
    if (problems[id]) setProblems(Object.fromEntries(Object.entries(problems).filter(([one]) => one !== id)));
  };
  const settle = ({ ingredientId, at }: NewerCount, mine: boolean): void => {
    setNewer(Object.fromEntries(Object.entries(newer).filter(([one]) => one !== ingredientId)));
    if (mine) setSeen({ ...seen, [ingredientId]: at });
    else setDrafts({ ...drafts, [ingredientId]: EMPTY });
  };

  const submit = (event: FormEvent): void => {
    event.preventDefault();
    const entries = filled.map(({ id, unit, lastCount }) => ({ ingredientId: id, amount: draftText(drafts[id] ?? EMPTY, unit), ...(kind === 'counted' ? { seenCountAt: seen[id] ?? lastCount?.at ?? null } : {}) }));
    const wrong = filled.flatMap(({ id, unit }) => {
      const read = readAmount(draftText(drafts[id] ?? EMPTY, unit), unit, kind === 'counted' ? 0 : 1);
      return read.ok ? [] : [[id, read.message] as const];
    });
    setProblems(Object.fromEntries(wrong));
    const [first] = wrong;
    if (first) return document.getElementById(`amount-${first[0]}`)?.focus();
    run(
      async () => {
        const result = await record({ kind, key, entries });
        setProblems(result.problems ?? {});
        if (result.newerCounts) {
          setAskedAt(Date.now());
          setNewer(Object.fromEntries(result.newerCounts.map((one) => [one.ingredientId, one])));
        }
        return result;
      },
      () => onSaved(entries.length),
    );
  };

  return (
    <form onSubmit={submit} noValidate>
      <p className="max-w-[40rem] text-night-soft">
        {RECORDS[kind].about} {only ? (kind === 'counted' ? `${weThink(only)}.` : null) : 'Leave empty what you don’t need.'}
      </p>
      <ul className="mt-5 divide-y divide-hairline border border-hairline bg-page">
        {ingredients.map((one) => {
          const { id, name, unit } = one;
          const problem = problems[id];
          const theirs = newer[id];
          return (
            <li key={id} className={`px-4 py-3 sm:px-6 ${theirs ? 'border-l-4 border-l-chilli' : ''}`}>
              <div className="flex items-center justify-between gap-4">
                {only ? null : (
                  <label htmlFor={`amount-${id}`} className="min-w-0 flex-1 break-words">
                    <span className="block font-semibold">{name}</span>
                    {kind === 'counted' ? <span className="block text-sm text-night-dim">{weThink(one)}</span> : null}
                  </label>
                )}
                <div className={only ? 'w-full' : 'shrink-0'}>
                  <AmountBox id={`amount-${id}`} unit={unit} big={Boolean(only)} value={drafts[id] ?? EMPTY} onChange={(next) => change(id, next)} label={`${name}, ${UNIT_NAMES[unit]}`} invalid={Boolean(problem)} describedBy={problem ? `problem-${id}` : undefined} autoFocus={Boolean(only)} />
                </div>
              </div>
              {problem ? (
                <p id={`problem-${id}`} role="alert" className="mt-2 text-sm font-semibold text-masala">
                  {problem}
                </p>
              ) : null}
              {theirs ? (
                <div role="alert" className="mt-3">
                  <p className="text-sm font-semibold">{countedText(theirs.at, theirs.amount, unit, askedAt)}</p>
                  <div className="flex gap-6">
                    <button type="button" className={`${textLink} min-h-11`} onClick={() => settle(theirs, true)}>
                      Use mine
                    </button>
                    <button type="button" className={`${textLink} min-h-11`} onClick={() => settle(theirs, false)}>
                      Keep theirs
                    </button>
                  </div>
                </div>
              ) : null}
            </li>
          );
        })}
      </ul>
      <div className={`sticky ${aboveTabBar} z-20 -mx-4 mt-6 border-t border-night bg-mist px-4 py-3 sm:mx-0 sm:border-x`}>
        <div className="flex items-center gap-3">
          <button type="submit" className={`${primary} flex-1`} disabled={pending || filled.length === 0 || undecided.length > 0}>
            <Busy pending={pending}>{filled.length === 0 || only ? 'Save' : `Save ${filled.length}`}</Busy>
          </button>
          <button type="button" className={`${textLink} min-h-12 px-3`} onClick={onCancel} disabled={pending}>
            Go back
          </button>
        </div>
        {state.status === 'error' && Object.keys(problems).length === 0 && undecided.length === 0 ? <Feedback state={state} /> : null}
      </div>
    </form>
  );
}
