'use client';

import { ArrowLeft } from 'lucide-react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { textLink } from '@/components/owner/ui';
import type { OwnerStock, OwnerStockActions, StockActions, StockIngredient, StockUnit } from '../contract';
import { AskAmount } from './ask-amount';
import { PickDishes } from './pick-dishes';
import { PickIngredient } from './pick-ingredient';
import { partsOf } from './recipe-draft';
import { SET_UP, setUpHref } from './set-up-href';
import { inSentence, RECORDS, setText } from './words';

const go = (href: string): void => window.history.pushState(null, '', href);

const NEW = { level: null, warnAt: null, isLow: false, dishes: [], lastCount: null } as const;

/** Setting up what a restaurant runs out of: three questions for each ingredient, and every answer is kept when it is given (MT-116). */
export function SetUp({ stock, actions }: { readonly stock: OwnerStock; readonly actions: StockActions & OwnerStockActions }) {
  const router = useRouter();
  const search = useSearchParams();
  // One that was added a moment ago, until the page has read it back.
  const [added, setAdded] = useState<StockIngredient | null>(null);
  const find = (id: string | null): StockIngredient | null => (id ? (stock.ingredients.find((one) => one.id === id) ?? (added?.id === id ? added : null)) : null);
  const amountFor = find(search.get('amount'));
  const dishesFor = find(search.get('dishes'));
  const done = find(search.get('set'));
  const step = amountFor ? `amount-${amountFor.id}` : dishesFor ? `dishes-${dishesFor.id}` : 'which';

  // A new question starts at the top, and is read out.
  const title = useRef<HTMLHeadingElement>(null);
  const last = useRef(step);
  useEffect(() => {
    if (last.current === step) return;
    last.current = step;
    window.scrollTo(0, 0);
    // The amount's own box takes focus, so the number keyboard is up.
    if (!step.startsWith('amount')) title.current?.focus({ preventScroll: true });
  }, [step]);

  const heading = (text: string) => (
    <h1 ref={title} tabIndex={-1} className="mt-1 font-display text-[clamp(1.75rem,6vw,2.6rem)] leading-[1.02] break-words outline-none">
      {text}
    </h1>
  );
  const up = stock.ingredients.length > 0 ? { href: '/studio/stock', name: 'Stock' } : { href: '/studio/menu', name: 'Menu' };

  return (
    <div className="mx-auto max-w-md">
      <Link href={up.href} className={`${textLink} inline-flex min-h-11 items-center gap-2`}>
        <ArrowLeft className="size-4" aria-hidden="true" />
        {up.name}
      </Link>
      {amountFor ? (
        <>
          {heading(RECORDS.counted.titleOne(amountFor))}
          <AskAmount key={amountFor.id} ingredient={amountFor} record={actions.recordStockAction} change={actions.changeIngredientAction} onNext={() => go(setUpHref('dishes', amountFor.id))} />
        </>
      ) : dishesFor ? (
        <>
          {heading(`Which dishes use ${inSentence(dishesFor.name)}?`)}
          <PickDishes key={dishesFor.id} ingredient={dishesFor} parts={partsOf(stock.dishes)} save={actions.saveUsesAction} onSaved={() => (search.has('from') ? router.push(`/studio/stock/${encodeURIComponent(dishesFor.id)}`) : go(`${SET_UP}?set=${encodeURIComponent(dishesFor.id)}`))} />
        </>
      ) : (
        <>
          {heading('What do you run out of?')}
          <PickIngredient
            tracked={stock.ingredients}
            just={done ? setText(done) : null}
            add={actions.addIngredientAction}
            onPicked={(id: string, name: string, unit: StockUnit | null) => {
              if (unit) setAdded({ ...NEW, id, name, unit });
              go(setUpHref('amount', id));
            }}
          />
        </>
      )}
    </div>
  );
}
