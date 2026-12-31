import { ArrowRight } from 'lucide-react';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { card, heading, kicker, quiet } from '@/components/owner/ui';
import type { OwnerIngredientPage, StaffIngredientPage, StockIngredient } from '../contract';
import { History } from './history';
import { amountIn, partsOf } from './recipe-draft';
import { setUpHref } from './set-up-href';
import { amountText } from './words';

export const dishHref = (itemId: string): string => `/studio/stock/dish/${encodeURIComponent(itemId)}`;

function Left({ ingredient }: { readonly ingredient: StockIngredient }) {
  const { level, unit, warnAt, isLow } = ingredient;
  return (
    <section aria-label="What’s left" className={card}>
      {level === null ? (
        <>
          <p className={heading}>Not counted yet.</p>
          <p className="mt-2 text-night-soft">Choose Count to say what’s there. Until then it can’t warn you.</p>
        </>
      ) : (
        <>
          <p className={kicker}>What’s left</p>
          <p className="mt-1 font-display text-[clamp(2.6rem,12vw,4rem)] leading-none tabular-nums">{amountText(level, unit)}</p>
          {level < 0 ? <p className="mt-3 font-semibold">More was used than we know about. Did you buy some? Count it.</p> : null}
          <p className="mt-3 flex flex-wrap items-center gap-x-2 text-night-soft">
            {isLow ? (
              <span className="flex items-center gap-1.5 font-semibold text-night">
                <span aria-hidden="true" className="size-2 bg-chilli" />
                Low.
              </span>
            ) : null}
            {warnAt === null ? 'It has no warning.' : `Warns at ${amountText(warnAt, unit)}.`}
          </p>
        </>
      )}
    </section>
  );
}

const row = 'flex min-h-12 items-center justify-between gap-4 py-2';

function OwnerDishes({ page }: { readonly page: OwnerIngredientPage }) {
  const { ingredient, dishes } = page;
  const using = dishes.filter(({ itemId }) => ingredient.dishes.some((dish) => dish.itemId === itemId));
  return (
    <section aria-labelledby="dishes-title" className={card}>
      <h2 id="dishes-title" className={heading}>
        Dishes that use it.
      </h2>
      {using.length === 0 ? <p className="mt-2 text-night-soft">None yet, so sales don’t take anything off.</p> : null}
      {using.length > 0 ? (
        <ul className="mt-3 divide-y divide-hairline">
          {using.map((dish) => {
            const parts = partsOf([dish]);
            return (
              <li key={dish.itemId}>
                <Link href={dishHref(dish.itemId)} className={`${row} group`}>
                  <span className="min-w-0 break-words">
                    <span className="font-semibold group-hover:underline">{dish.name}</span>
                    {parts.length > 1
                      ? parts.map((part) => {
                          const amount = amountIn(part, ingredient.id);
                          return (
                            <span key={part.key} className="block text-sm text-night-soft">
                              {part.size}: {amount === null ? 'none' : amountText(amount, ingredient.unit)}
                            </span>
                          );
                        })
                      : null}
                  </span>
                  <span className="flex shrink-0 items-center gap-3 font-semibold tabular-nums">
                    {parts.length === 1 && parts[0] ? amountText(amountIn(parts[0], ingredient.id) ?? 0, ingredient.unit) : null}
                    <ArrowRight className="size-4" aria-hidden="true" />
                  </span>
                </Link>
              </li>
            );
          })}
        </ul>
      ) : null}
      <Link href={`${setUpHref('dishes', ingredient.id)}&from=stock`} className={`${quiet} mt-4 h-12!`}>
        {using.length === 0 ? 'Say which dishes use it' : 'Change dishes and amounts'}
      </Link>
    </section>
  );
}

/** One ingredient: what's left, the dishes it goes in, what happened to it. Owners also get its amounts and settings. */
export function IngredientView({ page, today, timeZone, settings }: { readonly page: OwnerIngredientPage | StaffIngredientPage; readonly today: string; readonly timeZone: string; /** Name, warning, price and Stop tracking, for owners. */ readonly settings?: ReactNode }) {
  const { ingredient, movements } = page;
  return (
    <div className="grid gap-6">
      <Left ingredient={ingredient} />
      {page.role === 'owner' ? (
        <OwnerDishes page={page} />
      ) : ingredient.dishes.length > 0 ? (
        <section aria-labelledby="dishes-title" className={card}>
          <h2 id="dishes-title" className={heading}>
            Dishes that use it.
          </h2>
          <ul className="mt-2 divide-y divide-hairline">
            {ingredient.dishes.map((dish) => (
              <li key={dish.itemId} className="py-2.5 font-semibold break-words">
                {dish.name}
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      <History movements={movements} unit={ingredient.unit} today={today} timeZone={timeZone} />
      {settings}
    </div>
  );
}
