'use client';

import { useState, type FormEvent } from 'react';
import { Busy, Feedback, label, primary, textLink } from '@/components/owner/ui';
import { useRun } from '@/features/orders/components/studio/use-run';
import { readAmount } from '../amounts';
import type { OwnerStockActions, StockActions, StockActionState, StockIngredient, StockUnit } from '../contract';
import { AmountBox, draftText, EMPTY, toDraft, type AmountDraft } from './amount-box';

/** Below zero is empty: nobody can count that. */
const draftOf = (amount: number | null, unit: StockUnit): AmountDraft => (amount === null || amount < 0 ? EMPTY : toDraft(amount, unit));

/** What the box means in g, ml or pieces, or null while it is empty or can't be read. */
const read = (draft: AmountDraft, unit: StockUnit): number | null => {
  const result = readAmount(draftText(draft, unit), unit, 0);
  return result.ok ? result.amount : null;
};

type Asked = Pick<StockIngredient, 'id' | 'unit' | 'level' | 'warnAt' | 'lastCount'>;

/** "How much paneer is there now?" and when to warn. Both can wait. */
export function AskAmount({ ingredient, record, change, onNext }: { readonly ingredient: Asked; readonly record: StockActions['recordStockAction']; readonly change: OwnerStockActions['changeIngredientAction']; readonly onNext: () => void }) {
  const { id, unit } = ingredient;
  const { pending, state, run } = useRun();
  const [key] = useState(() => crypto.randomUUID());
  const [seenCountAt, setSeen] = useState(ingredient.lastCount?.at ?? null);
  const [count, setCount] = useState(() => draftOf(ingredient.level, unit));
  const [warn, setWarn] = useState(() => draftOf(ingredient.warnAt, unit));
  const counted = read(count, unit);
  const warnAt = read(warn, unit);

  const go = (withCount: boolean): void => {
    // Only what was typed here: going past an old count mustn't count it again.
    const amount = draftText(count, unit);
    const isNewCount = withCount && amount !== '' && amount !== draftText(draftOf(ingredient.level, unit), unit);
    const mark = draftText(warn, unit);
    const isNewMark = mark !== draftText(draftOf(ingredient.warnAt, unit), unit);
    if (!isNewCount && !isNewMark) return onNext();
    const save = async (): Promise<StockActionState> => {
      if (isNewCount) {
        const result = await record({ kind: 'counted', key, entries: [{ ingredientId: id, amount, seenCountAt }] });
        const [newer] = result.newerCounts ?? [];
        // Said once. Next again puts this one in its place.
        if (newer) setSeen(newer.at);
        if (result.status !== 'ok') return { ...result, message: result.problems?.[id] ?? result.message };
      }
      return isNewMark ? change({ ingredientId: id, warnAt: mark || null }) : { status: 'ok' };
    };
    run(save, onNext);
  };

  return (
    <form
      className="mt-6"
      noValidate
      onSubmit={(event: FormEvent) => {
        event.preventDefault();
        go(true);
      }}
    >
      <AmountBox id="count" big unit={unit} value={count} onChange={setCount} label="What’s there now" autoFocus />
      <div className="mt-7">
        <label htmlFor="warn" className={label}>
          Warn me at
        </label>
        <div className="mt-1.5">
          <AmountBox id="warn" wide unit={unit} value={warn} onChange={setWarn} describedBy="warn-says" />
        </div>
        <p id="warn-says" className="mt-2 text-sm text-night-dim">
          {counted !== null && warnAt !== null && warnAt >= counted ? 'That’s as much as you have, so Today says it’s low straight away.' : 'Today tells you when only this much is left. It can wait.'}
        </p>
      </div>
      <button type="submit" className={`${primary} mt-6 w-full`} disabled={pending}>
        <Busy pending={pending}>Next</Busy>
      </button>
      <Feedback state={state} />
      {ingredient.level === null ? (
        <button type="button" className={`${textLink} mt-2 flex min-h-11 w-full items-center justify-center`} disabled={pending} onClick={() => go(false)}>
          I’ll count later
        </button>
      ) : null}
    </form>
  );
}
