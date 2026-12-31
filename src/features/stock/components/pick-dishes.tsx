'use client';

import { useRef, useState, type FormEvent } from 'react';
import { flushSync } from 'react-dom';
import { aboveTabBar, Busy, Feedback, field, kicker, label, primary, quiet } from '@/components/owner/ui';
import { SEARCH_FROM } from '@/features/menu/components/quick-actions';
import { useRun } from '@/features/orders/components/studio/use-run';
import { readAmount } from '../amounts';
import type { OwnerStockActions, StockIngredient } from '../contract';
import { AmountBox, draftText, type AmountDraft } from './amount-box';
import { saysIngredient } from './common';
import { DidYouMean, questionId } from './did-you-mean';
import { amountIn, amountOf, changesIn, draftFrom, partName, setOwn, smallerGuess, tick, type DishPart, type RecipeDraft } from './recipe-draft';
import { amountText, makesText } from './words';

interface Group {
  readonly name: string;
  readonly parts: readonly DishPart[];
}

/** The ones that say it in their name first, then the menu's own order. */
function groupsOf(parts: readonly DishPart[], ingredient: string, query: string): { readonly named: readonly DishPart[]; readonly rest: readonly Group[] } {
  const wanted = query.trim().toLocaleLowerCase();
  const found = wanted ? parts.filter((part) => `${part.name} ${part.nameHi}`.toLocaleLowerCase().includes(wanted)) : parts;
  const named = found.filter((part) => saysIngredient(part, ingredient));
  const rest = found.filter((part) => !named.includes(part));
  const names = [...new Set(rest.map(({ category }) => category))];
  return { named, rest: names.map((name) => ({ name, parts: rest.filter(({ category }) => category === name) })) };
}

const dishCount = (parts: readonly DishPart[]): number => new Set(parts.map(({ itemId }) => itemId)).size;

/** "Which dishes use paneer?" One amount fills every ticked dish; the few that differ keep their own (MT-116). */
export function PickDishes({ ingredient, parts, save, onSaved }: { readonly ingredient: Pick<StockIngredient, 'id' | 'name' | 'unit' | 'level'>; /** Every dish on the menu, a line for each of its sizes. */ readonly parts: readonly DishPart[]; readonly save: OwnerStockActions['saveUsesAction']; readonly onSaved: () => void }) {
  const { unit } = ingredient;
  const { pending, state, run } = useRun();
  const [draft, setDraft] = useState<RecipeDraft>(() => draftFrom(parts, ingredient.id, unit));
  /** Big amounts someone said are right, and the ones that were saved before. */
  const [sure, setSure] = useState<readonly string[]>(() => [draft.each, ...Object.values(draft.own)].map((amount) => draftText(amount, unit)));
  const [open, setOpen] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [missing, setMissing] = useState(false);
  const each = useRef<HTMLInputElement>(null);
  const { named, rest } = groupsOf(parts, ingredient.name, query);
  const unticked = named.filter((part) => !draft.ticked.has(part.key));
  const inOne = readAmount(draftText(draft.each, unit), unit);
  const showBar = draft.ticked.size > 0 || parts.some((part) => amountIn(part, ingredient.id) !== null);

  const submit = (event: FormEvent): void => {
    event.preventDefault();
    const changes = changesIn(draft, parts, ingredient.id, unit);
    if (changes.some(({ amount }) => amount === '')) {
      setMissing(true);
      each.current?.focus();
      return;
    }
    const asks = (amount: AmountDraft | undefined): boolean => amount !== undefined && smallerGuess(amount, unit, sure) !== null;
    if ([...draft.ticked].some((key) => !draft.own[key]) && asks(draft.each)) return document.getElementById(questionId('each'))?.focus();
    const odd = Object.keys(draft.own).find((key) => asks(draft.own[key]));
    if (odd) {
      flushSync(() => {
        setQuery('');
        setOpen(odd);
      });
      return document.getElementById(questionId(`own-${odd}`))?.focus();
    }
    if (changes.length === 0) return onSaved();
    run(() => save(changes), onSaved);
  };

  const row = (part: DishPart) => {
    const { key } = part;
    const name = partName(part);
    const ticked = draft.ticked.has(key);
    const amount = draftText(amountOf(draft, key), unit);
    const read = amount ? readAmount(amount, unit) : null;
    const says = read?.ok ? amountText(read.amount, unit) : (amount || 'Set');
    return (
      <li key={key} className="border-b border-hairline last:border-b-0">
        <div className="flex items-stretch">
          <label className="flex min-h-12 min-w-0 flex-1 cursor-pointer items-center gap-3 py-2 has-focus-visible:outline-2 has-focus-visible:outline-chilli">
            <input
              type="checkbox"
              className="size-5 shrink-0 accent-night outline-none"
              checked={ticked}
              onChange={(event) => {
                setDraft(tick(draft, [key], event.currentTarget.checked));
                if (open === key) setOpen(null);
              }}
            />
            <span className="min-w-0 break-words">
              <span className="font-semibold">{part.name}</span>
              {part.size ? <span className="text-night-soft">, {part.size}</span> : null}
            </span>
          </label>
          {ticked ? (
            <button type="button" aria-expanded={open === key} aria-label={`${name}: ${says}. Change only this one`} className="ml-2 min-w-14 shrink-0 text-right font-semibold tabular-nums underline decoration-1 underline-offset-4 hover:text-masala" onClick={() => setOpen(open === key ? null : key)}>
              {says}
            </button>
          ) : null}
        </div>
        {open === key && ticked ? (
          <div className="pb-3 pl-8">
            <p className={`${label} mb-1.5`}>Only in this one</p>
            <AmountBox id={`own-${key}`} unit={unit} value={amountOf(draft, key)} onChange={(next: AmountDraft) => setDraft(setOwn(draft, key, next))} label={`${ingredient.name} in one ${name}`} autoFocus />
            {draft.own[key] ? <DidYouMean id={`own-${key}`} unit={unit} draft={draft.own[key]} sure={sure} onChange={(next) => setDraft(setOwn(draft, key, next))} onSure={(text) => setSure([...sure, text])} /> : null}
          </div>
        ) : null}
      </li>
    );
  };

  return (
    <form onSubmit={submit} noValidate className="mt-5">
      {dishCount(parts) >= SEARCH_FROM ? (
        <div className="mb-6">
          <label htmlFor="dish-search" className={label}>
            Find a dish
          </label>
          <input id="dish-search" type="search" className={field} value={query} onChange={(event) => setQuery(event.currentTarget.value)} autoComplete="off" />
        </div>
      ) : null}

      {named.length > 0 ? (
        <section aria-labelledby="named-title" className="border-t-2 border-night bg-page px-4 pt-3 pb-1">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 id="named-title" className={kicker}>
              It’s in the name
            </h2>
            {unticked.length > 1 ? (
              <button type="button" className={quiet} onClick={() => setDraft(tick(draft, unticked.map((part) => part.key), true))}>
                Tick these {unticked.length}
              </button>
            ) : null}
          </div>
          <ul className="mt-2">{named.map(row)}</ul>
        </section>
      ) : null}

      {rest.map((group) => (
        <section key={group.name} aria-label={group.name} className="mt-5 border-t border-hairline bg-page px-4 pt-3 pb-1">
          <h2 className={kicker}>{group.name}</h2>
          <ul className="mt-1">{group.parts.map(row)}</ul>
        </section>
      ))}
      {named.length === 0 && rest.length === 0 ? <p className="text-night-soft">{query.trim() ? `No dish matches “${query.trim()}”.` : 'Your menu has no dishes yet. Add them first, then come back.'}</p> : null}

      {showBar ? (
        <div className={`sticky ${aboveTabBar} z-20 -mx-4 mt-6 border-t border-night bg-mist px-4 pt-3 pb-3 sm:mx-0 sm:border-x`}>
          <div className="flex items-end gap-2">
            <div className="min-w-0 flex-1">
              <label htmlFor="each" className={label}>
                How much in one?
              </label>
              <div className="mt-1.5">
                <AmountBox
                  id="each"
                  ref={each}
                  wide
                  unit={unit}
                  value={draft.each}
                  invalid={missing && !draft.each.typed.trim()}
                  describedBy="each-says"
                  onChange={(next) => {
                    setMissing(false);
                    setDraft({ ...draft, each: next });
                  }}
                />
              </div>
            </div>
            <button type="submit" className={`${primary} shrink-0`} disabled={pending}>
              <Busy pending={pending}>Save</Busy>
            </button>
          </div>
          <DidYouMean id="each" unit={unit} draft={draft.each} sure={sure} onChange={(next) => setDraft({ ...draft, each: next })} onSure={(text) => setSure([...sure, text])} />
          <p id="each-says" aria-live="polite" className={`mt-1.5 min-h-5 text-sm ${missing ? 'font-semibold text-masala' : 'text-night-soft'}`}>
            {missing ? 'Type how much goes in one.' : smallerGuess(draft.each, unit, sure) ? '' : inOne.ok ? makesText(ingredient.level, inOne.amount, unit) : 'Fills every dish you ticked.'}
          </p>
          <Feedback state={state} />
        </div>
      ) : null}
    </form>
  );
}
