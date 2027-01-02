'use client';

import Link from 'next/link';
import { useState } from 'react';
import { Busy, card, Feedback, heading, quiet, textLink } from '@/components/owner/ui';
import { useRun } from '@/features/orders/components/studio/use-run';
import type { LowIngredient, StockActions } from '../contract';
import { dishesText, lowText } from './words';

const SHOWN = 3;

function LowRow({ low, actions }: { readonly low: LowIngredient; readonly actions: Pick<StockActions, 'sellOutDishesAction' | 'undoSellOutAction'> }) {
  const { pending, state, run } = useRun();
  // What this tap marked, so Undo brings back only those.
  const [marked, setMarked] = useState<readonly string[]>([]);
  const inStock = low.dishes.filter(({ soldOut }) => !soldOut);
  return (
    <li className="border-t border-hairline py-4 last:pb-0">
      <p className="font-semibold break-words">{lowText(low)}</p>
      {marked.length > 0 ? (
        <p role="status" className="mt-2 flex min-h-11 flex-wrap items-center gap-x-4">
          {marked.length === 1 ? '1 dish is' : `${dishesText(marked.length)} are`} sold out until tomorrow.
          {/* Never held back while the page catches up: a quick Undo is the one that matters. */}
          <button type="button" className={`${textLink} min-h-11`} onClick={() => run(() => actions.undoSellOutAction(marked), () => setMarked([]))}>
            Undo
          </button>
        </p>
      ) : inStock.length > 0 ? (
        <button
          type="button"
          className={`${quiet} mt-3 h-12!`}
          disabled={pending}
          onClick={() =>
            run(
              () => actions.sellOutDishesAction(inStock.map(({ itemId }) => itemId)),
              ({ soldOut }) => setMarked(soldOut ?? []),
            )
          }
        >
          <Busy pending={pending}>Mark {dishesText(inStock.length)} sold out</Busy>
        </button>
      ) : low.dishes.length > 0 ? (
        <p className="mt-1 text-sm text-night-soft">{low.dishes.length === 1 ? 'It’s' : 'They’re all'} sold out until tomorrow.</p>
      ) : null}
      {state.status === 'error' ? <Feedback state={state} /> : null}
    </li>
  );
}

/** On Today, and only when something is at or below its mark. Nothing is ever marked by itself (MT-116). */
export function LowStockCard({ low, actions }: { readonly low: readonly LowIngredient[]; readonly actions: Pick<StockActions, 'sellOutDishesAction' | 'undoSellOutAction'> }) {
  if (low.length === 0) return null;
  return (
    <section aria-labelledby="low-title" className={card}>
      <div className="flex flex-wrap items-baseline justify-between gap-x-4">
        <h2 id="low-title" className={heading}>
          Running low.
        </h2>
        <Link href="/studio/stock" className={`${textLink} inline-flex min-h-11 items-center`}>
          {low.length > SHOWN ? `See all ${low.length} in Stock` : 'Open Stock'}
        </Link>
      </div>
      <ul className="mt-2">
        {low.slice(0, SHOWN).map((one) => (
          <LowRow key={one.id} low={one} actions={actions} />
        ))}
      </ul>
    </section>
  );
}
