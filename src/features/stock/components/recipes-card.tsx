import { ArrowRight, ChevronDown } from 'lucide-react';
import Link from 'next/link';
import { card, heading } from '@/components/owner/ui';
import type { OwnerStock, StockDish } from '../contract';
import { dishHref } from './ingredient-view';
import { dishesText, inSentence, someDishes } from './words';

const hasRecipe = (dish: StockDish): boolean => dish.sizes.some(({ uses }) => uses.length > 0);

/** What goes in each dish, for owners: those with a recipe, the ones with a question first, and the rest behind a tap. */
export function RecipesCard({ stock }: { readonly stock: OwnerStock }) {
  const asks = stock.dishes.filter(({ lost }) => lost.length > 0);
  const known = [...asks, ...stock.dishes.filter((dish) => hasRecipe(dish) && !asks.includes(dish))];
  const rest = stock.dishes.filter((dish) => !known.includes(dish));
  const about = (dish: StockDish): string => {
    if (dish.lost.length > 0) return 'A size changed. Say which one this recipe is for.';
    const used = new Set(dish.sizes.flatMap(({ uses }) => uses.map(({ ingredientId }) => ingredientId)));
    const names = stock.ingredients.filter(({ id }) => used.has(id)).map(({ id, name }) => ({ itemId: id, name: inSentence(name) }));
    const text = someDishes(names);
    return text.charAt(0).toLocaleUpperCase('en-IN') + text.slice(1);
  };
  const row = (dish: StockDish, line: string | null) => (
    <li key={dish.itemId}>
      <Link href={dishHref(dish.itemId)} className="group flex min-h-12 items-center justify-between gap-4 py-2">
        <span className="min-w-0 break-words">
          <span className="block font-semibold group-hover:underline">{dish.name}</span>
          {line ? <span className="block text-sm text-night-soft">{line}</span> : null}
        </span>
        <ArrowRight className="size-4 shrink-0" aria-hidden="true" />
      </Link>
    </li>
  );
  return (
    <section aria-labelledby="recipes-title" className={card}>
      <h2 id="recipes-title" className={heading}>
        What goes in each dish.
      </h2>
      {known.length > 0 ? <ul className="mt-3 divide-y divide-hairline">{known.map((dish) => row(dish, about(dish)))}</ul> : <p className="mt-2 text-night-soft">Say which dishes use an ingredient and they show here.</p>}
      {rest.length > 0 ? (
        <details className="group/rest mt-2 border-t border-hairline">
          <summary className="flex min-h-12 cursor-pointer list-none items-center justify-between gap-4 font-semibold hover:underline [&::-webkit-details-marker]:hidden">
            {dishesText(rest.length)} with nothing added
            <ChevronDown className="size-5 shrink-0 group-open/rest:rotate-180" aria-hidden="true" />
          </summary>
          <ul className="divide-y divide-hairline">{rest.map((dish) => row(dish, null))}</ul>
        </details>
      ) : null}
    </section>
  );
}
