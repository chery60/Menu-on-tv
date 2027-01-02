import Link from 'next/link';
import type { StockIngredient } from '../contract';
import { amountText, rowText } from './words';

export const ingredientHref = (id: string): string => `/studio/stock/${encodeURIComponent(id)}`;

/** The shelf list: a name, and what's left of it. The low ones are first. */
export function StockList({ ingredients, isOwner, openId }: { readonly ingredients: readonly StockIngredient[]; readonly isOwner: boolean; /** The one beside the list, on a computer. */ readonly openId?: string }) {
  return (
    <ul className="divide-y divide-hairline border border-hairline bg-page">
      {ingredients.map((one) => {
        const about = rowText(one);
        return (
          <li key={one.id}>
            <Link href={ingredientHref(one.id)} aria-current={one.id === openId ? 'true' : undefined} className="flex min-h-16 items-center justify-between gap-4 px-4 py-3 hover:bg-telly-soft aria-current:bg-telly-soft sm:px-6">
              <span className="min-w-0 break-words">
                <span className="block font-semibold">{one.name}</span>
                {about ? <span className="block text-sm text-night-soft">{about}</span> : null}
                {one.dishes.length === 0 && isOwner ? <span className="block text-sm font-semibold">Say which dishes use it</span> : null}
              </span>
              <span className="shrink-0 text-right">
                {one.level === null ? <span className="text-sm text-night-soft">Not counted yet</span> : <span className="font-display text-xl tabular-nums">{amountText(one.level, one.unit)}</span>}
                {one.isLow ? (
                  <span className="flex items-center justify-end gap-1.5 text-sm font-semibold">
                    <span aria-hidden="true" className="size-2 bg-chilli" />
                    Low
                  </span>
                ) : null}
              </span>
            </Link>
          </li>
        );
      })}
    </ul>
  );
}
