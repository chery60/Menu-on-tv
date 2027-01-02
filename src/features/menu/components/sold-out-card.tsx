'use client';

import Link from 'next/link';
import { useState } from 'react';
import { card, field, heading, kicker, label, quiet, textLink } from '@/components/owner/ui';
import { SoldOutToggle } from '@/features/screens/components/studio-forms';
import { isSoldOut } from '../edit';
import type { Menu } from '../schema';
import { countDishes, dishGroups, searchGroups, SEARCH_FROM } from './quick-actions';
import { Sheet } from './sheet';

/** Today's sold-out dishes, each one tap from coming back, and every other dish one search away. */
export function SoldOutCard({ menu, today }: { readonly menu: Menu; readonly today: string }) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const all = dishGroups(menu);
  const groups = searchGroups(all, query);
  const out = all.flatMap(({ items }) => items).filter((item) => isSoldOut(item, today));
  return (
    <section aria-labelledby="sold-title" className={card}>
      <div className="flex flex-wrap items-baseline justify-between gap-3">
        <h2 id="sold-title" className={heading}>
          Sold out today.
        </h2>
        {all.length > 0 ? <p className={kicker}>{out.length === 0 ? 'Everything is available' : `${out.length} sold out`}</p> : null}
      </div>
      {all.length === 0 ? (
        <p className="mt-2 text-night-soft">
          Nothing on the menu yet. <Link href="/studio/menu" className={textLink}>Add your menu</Link> and it shows here.
        </p>
      ) : (
        <>
          <p className="mt-2 max-w-[44rem] text-night-soft">Every TV and every guest’s phone shows it within seconds, and it comes back by itself tomorrow.</p>
          {out.length > 0 ? (
            <ul className="mt-4 grid gap-2 md:grid-cols-2" aria-label="Sold out">
              {out.map((item) => (
                <li key={item.id}>
                  <SoldOutToggle itemId={item.id} name={item.name} soldOut />
                </li>
              ))}
            </ul>
          ) : null}
          <button type="button" className={`${quiet} mt-5`} onClick={() => setOpen(true)}>
            Mark a dish sold out
          </button>
        </>
      )}
      {open ? (
        <Sheet
          title="Sold out today"
          onClose={() => {
            setOpen(false);
            setQuery('');
          }}
        >
          {countDishes(all) >= SEARCH_FROM ? (
            <div className="mb-5">
              <label htmlFor="sold-search" className={label}>
                Find a dish
              </label>
              <input id="sold-search" type="search" value={query} onChange={(event) => setQuery(event.currentTarget.value)} className={field} autoComplete="off" data-autofocus />
            </div>
          ) : null}
          {groups.length === 0 ? <p className="text-night-soft">No dish matches “{query.trim()}”.</p> : null}
          <div className="space-y-5">
            {groups.map(({ category, items }) => (
              <section key={category.id}>
                <h3 className={kicker}>{category.name}</h3>
                <ul className="mt-2 space-y-2">
                  {items.map((item) => (
                    <li key={item.id}>
                      <SoldOutToggle itemId={item.id} name={item.name} soldOut={isSoldOut(item, today)} />
                    </li>
                  ))}
                </ul>
              </section>
            ))}
          </div>
        </Sheet>
      ) : null}
    </section>
  );
}
