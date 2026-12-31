'use client';

import { useRouter } from 'next/navigation';
import { useState, type FormEvent } from 'react';
import { Busy, card, Feedback, field, heading, hint, label, primary } from '@/components/owner/ui';
import { formatPaise } from '@/features/menu/money';
import { AskFirst } from '@/features/orders/components/studio/controls';
import { useRun } from '@/features/orders/components/studio/use-run';
import { STOCK_LIMITS, type OwnerIngredient, type OwnerStockActions } from '../contract';
import { AmountBox, draftText, EMPTY, toDraft } from './amount-box';
import { ONE, someDishes } from './words';

/** What an owner sets once: its name, when to warn, what it costs, and stopping. */
export function IngredientSettings({ ingredient, change, stop }: { readonly ingredient: OwnerIngredient; readonly change: OwnerStockActions['changeIngredientAction']; readonly stop: OwnerStockActions['stopTrackingAction'] }) {
  const { id, unit, dishes } = ingredient;
  const router = useRouter();
  const { pending, state, run } = useRun();
  const [name, setName] = useState(ingredient.name);
  const [warn, setWarn] = useState(() => (ingredient.warnAt === null ? EMPTY : toDraft(ingredient.warnAt, unit)));
  const [price, setPrice] = useState(ingredient.pricePaise === null ? '' : formatPaise(ingredient.pricePaise));
  const save = (event: FormEvent): void => {
    event.preventDefault();
    run(() => change({ ingredientId: id, name: name.trim(), warnAt: draftText(warn, unit) || null, price: price.trim() || null }));
  };
  return (
    <section aria-labelledby="settings-title" className={card}>
      <h2 id="settings-title" className={heading}>
        About {ingredient.name}.
      </h2>
      <form onSubmit={save} noValidate className="mt-4 max-w-md space-y-5">
        <div>
          <label htmlFor="settings-name" className={label}>
            Name
          </label>
          <input id="settings-name" className={field} value={name} onChange={(event) => setName(event.currentTarget.value)} maxLength={STOCK_LIMITS.name} autoComplete="off" />
        </div>
        <div>
          <label htmlFor="settings-warn" className={label}>
            Warn me at
          </label>
          <div className="mt-1.5">
            <AmountBox id="settings-warn" wide unit={unit} value={warn} onChange={setWarn} />
          </div>
        </div>
        <div>
          <label htmlFor="settings-price" className={label}>
            Price for one {ONE[unit]}, in rupees
          </label>
          <input id="settings-price" className={field} inputMode="decimal" value={price} onChange={(event) => setPrice(event.currentTarget.value)} maxLength={12} autoComplete="off" aria-describedby="settings-price-says" />
          <p id="settings-price-says" className={hint}>
            You can leave it empty. With it, a dish says what goes into it costs. Staff never see it.
          </p>
        </div>
        <div>
          <button type="submit" className={`${primary} w-full`} disabled={pending || !name.trim()}>
            <Busy pending={pending}>Save</Busy>
          </button>
          <Feedback state={state} />
        </div>
      </form>
      <div className="mt-6 border-t border-hairline pt-5">
        <AskFirst
          label="Stop tracking"
          question={dishes.length === 0 ? `Stop tracking ${ingredient.name}?` : `Stop tracking ${ingredient.name}? It comes out of ${someDishes(dishes)}.`}
          yes="Stop tracking"
          action={() => stop(id)}
          done={() => router.push('/studio/stock')}
        />
      </div>
    </section>
  );
}
