'use client';

import { Plus, X } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { Busy, Feedback, field, label, primary, quiet } from '@/components/owner/ui';
import { useRun } from '@/features/orders/components/studio/use-run';
import { readAmount } from '../amounts';
import { STOCK_LIMITS, type DishSize, type DishSizeName, type OwnerIngredient, type OwnerStockActions, type UseChange } from '../contract';
import { AmountBox, draftText, EMPTY, toDraft, type AmountDraft } from './amount-box';
import { DidYouMean, questionId } from './did-you-mean';
import { smallerGuess } from './recipe-draft';

interface Line {
  readonly ingredientId: string;
  readonly draft: AmountDraft;
}

export interface CopyChoice {
  readonly from: DishSizeName;
  readonly name: string;
}

/** What goes into one size of one dish: a line for each ingredient, saved together (MT-116). */
export function RecipeForm({ itemId, size, ingredients, copyFrom, save, copy }: { readonly itemId: string; readonly size: Pick<DishSize, 'size' | 'uses'>; readonly ingredients: readonly OwnerIngredient[]; /** Dishes and sizes with a recipe to start from. */ readonly copyFrom: readonly CopyChoice[]; readonly save: OwnerStockActions['saveUsesAction']; readonly copy: OwnerStockActions['copyRecipeAction'] }) {
  const { pending, state, run } = useRun();
  const [lines, setLines] = useState<readonly Line[]>(() =>
    size.uses.flatMap(({ ingredientId, amount }) => {
      const ingredient = ingredients.find(({ id }) => id === ingredientId);
      return ingredient ? [{ ingredientId, draft: toDraft(amount, ingredient.unit) }] : [];
    }),
  );
  /** Big amounts someone said are right, and the ones that were saved before. */
  const [sure, setSure] = useState<readonly string[]>(() => lines.map(({ ingredientId, draft }) => draftText(draft, ingredients.find((one) => one.id === ingredientId)?.unit ?? 'piece')));
  const [problems, setProblems] = useState<Readonly<Record<string, string>>>({});
  const [newest, setNewest] = useState<string | null>(null);
  const id = `recipe-${size.size || 'one'}`;
  const unused = ingredients.filter((one) => !lines.some(({ ingredientId }) => ingredientId === one.id));
  const isNew = size.uses.length === 0;

  const submit = (event: FormEvent): void => {
    event.preventDefault();
    const typed = lines.flatMap(({ ingredientId, draft }) => {
      const ingredient = ingredients.find((one) => one.id === ingredientId);
      return ingredient ? [{ ingredientId, unit: ingredient.unit, text: draftText(draft, ingredient.unit) }] : [];
    });
    const wrong = typed.flatMap(({ ingredientId, unit, text }) => {
      const read = readAmount(text, unit);
      return read.ok ? [] : [[ingredientId, text ? read.message : 'Type how much goes in one.'] as const];
    });
    setProblems(Object.fromEntries(wrong));
    const [first] = wrong;
    if (first) return document.getElementById(`${id}-${first[0]}`)?.focus();
    const odd = lines.find(({ ingredientId, draft }) => smallerGuess(draft, ingredients.find((one) => one.id === ingredientId)?.unit ?? 'piece', sure));
    if (odd) return document.getElementById(questionId(`${id}-${odd.ingredientId}`))?.focus();
    const gone = size.uses.filter((use) => !typed.some(({ ingredientId }) => ingredientId === use.ingredientId));
    const changes: readonly UseChange[] = [...typed.map(({ ingredientId, text }) => ({ itemId, size: size.size, ingredientId, amount: text })), ...gone.map(({ ingredientId }) => ({ itemId, size: size.size, ingredientId, amount: null }))];
    run(() => save(changes));
  };

  return (
    <form onSubmit={submit} noValidate>
      {lines.length > 0 ? (
        <ul className="divide-y divide-hairline border-y border-hairline">
          {lines.map(({ ingredientId, draft }) => {
            const ingredient = ingredients.find((one) => one.id === ingredientId);
            if (!ingredient) return null;
            const problem = problems[ingredientId];
            return (
              <li key={ingredientId} className="py-3">
                <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
                  <label htmlFor={`${id}-${ingredientId}`} className="min-w-0 flex-1 basis-36 font-semibold break-words">
                    {ingredient.name}
                  </label>
                  <div className="flex items-center gap-1">
                    <AmountBox
                      id={`${id}-${ingredientId}`}
                      unit={ingredient.unit}
                      value={draft}
                      label={`${ingredient.name} in one`}
                      invalid={Boolean(problem)}
                      describedBy={problem ? `${id}-${ingredientId}-problem` : undefined}
                      autoFocus={newest === ingredientId}
                      onChange={(next) => setLines(lines.map((line) => (line.ingredientId === ingredientId ? { ...line, draft: next } : line)))}
                    />
                    <button type="button" className="grid size-11 shrink-0 place-items-center hover:bg-telly-soft" aria-label={`Take ${ingredient.name} out`} onClick={() => setLines(lines.filter((line) => line.ingredientId !== ingredientId))}>
                      <X className="size-5" aria-hidden="true" />
                    </button>
                  </div>
                </div>
                <DidYouMean
                  id={`${id}-${ingredientId}`}
                  unit={ingredient.unit}
                  draft={draft}
                  sure={sure}
                  onChange={(next) => setLines(lines.map((line) => (line.ingredientId === ingredientId ? { ...line, draft: next } : line)))}
                  onSure={(text) => setSure([...sure, text])}
                />
                {problem ? (
                  <p id={`${id}-${ingredientId}-problem`} role="alert" className="mt-2 text-sm font-semibold text-masala">
                    {problem}
                  </p>
                ) : null}
              </li>
            );
          })}
        </ul>
      ) : null}

      <div className="mt-4 grid gap-4 sm:grid-cols-2">
        {unused.length > 0 && lines.length < STOCK_LIMITS.perRecipe ? (
          <div>
            <label htmlFor={`${id}-add`} className={`${label} flex items-center gap-1.5`}>
              <Plus className="-my-1 size-4" aria-hidden="true" />
              Add an ingredient
            </label>
            <select
              id={`${id}-add`}
              className={field}
              value=""
              onChange={(event) => {
                const picked = event.currentTarget.value;
                if (!picked) return;
                setNewest(picked);
                setLines([...lines, { ingredientId: picked, draft: { ...EMPTY, small: true } }]);
              }}
            >
              <option value="">Choose one</option>
              {unused.map((one) => (
                <option key={one.id} value={one.id}>
                  {one.name}
                </option>
              ))}
            </select>
          </div>
        ) : null}
        {isNew && lines.length === 0 && copyFrom.length > 0 ? (
          <div>
            <label htmlFor={`${id}-copy`} className={label}>
              Copy from
            </label>
            <select
              id={`${id}-copy`}
              className={field}
              value=""
              disabled={pending}
              onChange={(event) => {
                const choice = copyFrom[Number(event.currentTarget.value)];
                if (choice) run(() => copy(choice.from, { itemId, size: size.size }));
              }}
            >
              <option value="">Choose a dish</option>
              {copyFrom.map((choice, index) => (
                <option key={`${choice.from.itemId}/${choice.from.size}`} value={index}>
                  {choice.name}
                </option>
              ))}
            </select>
          </div>
        ) : null}
      </div>
      {lines.length > 0 || !isNew ? (
        <button type="submit" className={`${primary} mt-4 w-full sm:w-auto sm:min-w-40`} disabled={pending}>
          <Busy pending={pending}>Save</Busy>
        </button>
      ) : null}
      <Feedback state={state} />
    </form>
  );
}

const sizeName = (size: string): string => size || 'this dish';

/** A size was renamed or taken away, and its recipe waits for a yes. Until then no size uses it. */
export function LostRecipe({ itemId, size, couldBeFor, copy }: { readonly itemId: string; readonly size: string; readonly couldBeFor: readonly string[]; readonly copy: OwnerStockActions['copyRecipeAction'] }) {
  const { pending, state, run } = useRun();
  const [only] = couldBeFor;
  return (
    <div className="border-l-4 border-chilli bg-page p-4">
      <p className="font-semibold">
        This was for {size || 'the dish before it had sizes'}. {couldBeFor.length === 1 && only !== undefined ? `Use it for ${sizeName(only)}?` : 'Which one is it for now?'}
      </p>
      <p className="mt-1 text-sm text-night-soft">Until you say, sales of it take nothing off.</p>
      <div className="mt-3 flex flex-wrap gap-2">
        {couldBeFor.map((to) => (
          <button key={to} type="button" className={quiet} disabled={pending} onClick={() => run(() => copy({ itemId, size }, { itemId, size: to }))}>
            <Busy pending={pending}>Use it for {sizeName(to)}</Busy>
          </button>
        ))}
      </div>
      <Feedback state={state} />
    </div>
  );
}
