import Link from 'next/link';
import { card, heading, textLink } from '@/components/owner/ui';
import { rupees } from '@/features/orders/components/guest/cart';
import type { DishCost, OwnerIngredient, OwnerStock, OwnerStockActions, StockDish } from '../contract';
import { LostRecipe, RecipeForm, type CopyChoice } from './recipe-form';
import { partName, partsOf } from './recipe-draft';
import { ingredientHref } from './stock-list';
import { inSentence } from './words';

/** "₹28 for what's in its recipe", or what is missing before it can say. */
function Cost({ cost, ingredients }: { readonly cost: DishCost | null; readonly ingredients: readonly OwnerIngredient[] }) {
  if (!cost) return null;
  if (cost.kind === 'cost') return <p className="font-semibold">{rupees(cost.paise)} for what’s in its recipe.</p>;
  const [first] = cost.ingredients;
  const known = ingredients.find(({ id, name }) => id === first || name === first);
  if (!known) return null;
  return (
    <p>
      <Link href={ingredientHref(known.id)} className={textLink}>
        Add a price for {inSentence(known.name)}
      </Link>{' '}
      to see what it costs to make.
    </p>
  );
}

/** A dish's recipe, a card for each size, with what it costs beside what it sells for. */
export function DishView({ dish, stock, actions }: { readonly dish: StockDish; readonly stock: OwnerStock; readonly actions: OwnerStockActions }) {
  const known: readonly CopyChoice[] = partsOf(stock.dishes)
    .filter(({ uses }) => uses.length > 0)
    .map((part) => ({ from: { itemId: part.itemId, size: part.size }, name: part.itemId === dish.itemId ? part.size : partName(part) }));
  return (
    <div className="grid max-w-2xl gap-6">
      {dish.lost.map((lost) => (
        <LostRecipe key={lost.size} itemId={dish.itemId} size={lost.size} couldBeFor={lost.couldBeFor} copy={actions.copyRecipeAction} />
      ))}
      {dish.sizes.map((size) => (
        <section key={size.size} aria-labelledby={`size-${size.size}`} className={card}>
          <div className="mb-4 flex flex-wrap items-baseline justify-between gap-x-4">
            <h2 id={`size-${size.size}`} className={heading}>
              {size.size ? `${size.size}.` : 'What goes in one.'}
            </h2>
            <p className="text-night-soft">Sells for {rupees(size.pricePaise)}</p>
          </div>
          <RecipeForm
            // What was saved is what the boxes start from, so a save or a copy starts them again.
            key={JSON.stringify(size.uses)}
            itemId={dish.itemId}
            size={size}
            ingredients={stock.ingredients}
            copyFrom={known.filter(({ from }) => from.itemId !== dish.itemId || from.size !== size.size)}
            save={actions.saveUsesAction}
            copy={actions.copyRecipeAction}
          />
          {size.cost ? (
            <div className="mt-5 border-t border-hairline pt-4">
              <Cost cost={size.cost} ingredients={stock.ingredients} />
              <p className="mt-1 text-sm text-night-dim">Only what you’ve added here is counted.</p>
            </div>
          ) : null}
        </section>
      ))}
    </div>
  );
}
