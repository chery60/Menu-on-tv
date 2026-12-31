'use client';

import { Check } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import { Busy, Feedback, field, label, primary, quiet } from '@/components/owner/ui';
import { useRun } from '@/features/orders/components/studio/use-run';
import { sameName } from '../amounts';
import { STOCK_LIMITS, STOCK_UNITS, type OwnerStockActions, type StockUnit } from '../contract';
import { COMMON } from './common';
import { UNIT_NAMES } from './words';

const CELL = 'flex min-h-14 w-full items-center gap-2 border-r border-b border-hairline px-3 py-2 text-left transition-colors hover:bg-telly-soft disabled:opacity-60 sm:px-4';

export interface Tracked {
  readonly id: string;
  readonly name: string;
}

/** "What do you run out of?" A tap picks a common one and goes straight on; only something unusual needs typing (MT-116). */
export function PickIngredient({ tracked, just, add, onPicked }: { readonly tracked: readonly Tracked[]; /** What was just finished, said above the question. */ readonly just: string | null; readonly add: OwnerStockActions['addIngredientAction']; readonly onPicked: (id: string, name: string, unit: StockUnit | null) => void }) {
  const { pending, state, run } = useRun();
  const [picked, setPicked] = useState<string | null>(null);
  const [typing, setTyping] = useState(false);
  const [name, setName] = useState('');
  const [unit, setUnit] = useState<StockUnit>('kg');
  const full = tracked.length >= STOCK_LIMITS.ingredients;

  const pick = (nextName: string, nextUnit: StockUnit): void => {
    setPicked(nextName);
    run(
      () => add({ name: nextName, unit: nextUnit }),
      (result) => {
        if (result.ingredientId) onPicked(result.ingredientId, nextName, nextUnit);
      },
    );
  };
  const others = tracked.filter((one) => !COMMON.some((common) => sameName(common.name, one.name)));

  return (
    <>
      {just ? (
        <p role="status" className="mt-4 flex gap-2 border-l-4 border-night bg-page px-3 py-2 font-semibold break-words">
          <Check className="mt-0.5 size-5 shrink-0" aria-hidden="true" />
          <span className="min-w-0">{just}</span>
        </p>
      ) : null}
      <p className="mt-3 text-night-soft">{tracked.length === 0 ? 'Pick five or fewer. You can stop any time.' : 'Pick another, or stop here. It’s all saved.'}</p>

      <ul className="mt-5 grid grid-cols-2 border-t border-l border-hairline bg-page">
        {COMMON.map((common) => {
          const added = tracked.find((one) => sameName(one.name, common.name));
          return (
            <li key={common.name} className="flex">
              <button type="button" className={CELL} disabled={pending || (full && !added)} onClick={() => (added ? onPicked(added.id, added.name, null) : pick(common.name, common.unit))}>
                <span className="min-w-0 flex-1">
                  <span className="block font-semibold">{common.name}</span>
                  <span className="block text-sm text-night-dim">{added ? 'Added' : UNIT_NAMES[common.unit]}</span>
                </span>
                {added ? <Check className="size-5 shrink-0" aria-hidden="true" /> : null}
                <Busy pending={pending && picked === common.name}>{null}</Busy>
              </button>
            </li>
          );
        })}
        {others.map((one) => (
          <li key={one.id} className="flex">
            <button type="button" className={CELL} disabled={pending} onClick={() => onPicked(one.id, one.name, null)}>
              <span className="min-w-0 flex-1">
                <span className="block font-semibold break-words">{one.name}</span>
                <span className="block text-sm text-night-dim">Added</span>
              </span>
              <Check className="size-5 shrink-0" aria-hidden="true" />
            </button>
          </li>
        ))}
      </ul>

      {full ? (
        <p className="mt-4 text-night-soft">You track {STOCK_LIMITS.ingredients}, which is as many as we keep. Stop tracking one to add another.</p>
      ) : typing ? (
        <form
          className="mt-5 border border-hairline bg-page p-4"
          onSubmit={(event) => {
            event.preventDefault();
            const typed = name.trim();
            const already = tracked.find((one) => sameName(one.name, typed));
            if (already) onPicked(already.id, already.name, null);
            else pick(typed, unit);
          }}
        >
          <label htmlFor="ingredient-name" className={label}>
            What is it?
          </label>
          <input id="ingredient-name" className={field} value={name} onChange={(event) => setName(event.currentTarget.value)} maxLength={STOCK_LIMITS.name} autoComplete="off" autoCapitalize="sentences" required autoFocus />
          <fieldset className="mt-4">
            <legend className={label}>You buy it in</legend>
            <div className="mt-1.5 grid grid-cols-3 border border-night/30">
              {STOCK_UNITS.map((one) => (
                <label key={one} className={`relative flex h-12 cursor-pointer items-center justify-center font-semibold not-first:border-l not-first:border-night/30 has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-chilli ${unit === one ? 'bg-night text-mist' : 'hover:bg-telly-soft'}`}>
                  <input type="radio" name="ingredient-unit" checked={unit === one} onChange={() => setUnit(one)} className="absolute inset-0 cursor-pointer appearance-none opacity-0" />
                  {UNIT_NAMES[one]}
                </label>
              ))}
            </div>
          </fieldset>
          <button type="submit" className={`${primary} mt-4 w-full`} disabled={pending || !name.trim()}>
            <Busy pending={pending}>Next</Busy>
          </button>
        </form>
      ) : (
        <button type="button" className={`${quiet} mt-5 h-12! w-full`} disabled={pending} onClick={() => setTyping(true)}>
          Something else
        </button>
      )}
      <Feedback state={state} />

      {tracked.length > 0 ? (
        <div className="mt-6 border-t border-hairline pt-5">
          <Link href="/studio/stock" className={`${quiet} h-12! w-full`}>
            Done
          </Link>
        </div>
      ) : null}
    </>
  );
}
