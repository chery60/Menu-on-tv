'use client';

import { Search } from 'lucide-react';
import { useRef, useState } from 'react';
import { fieldBox } from '@/components/owner/ui';
import { DietMark } from '@/features/menu/components/item-row';
import { closeSheet, Sheet } from '@/features/menu/components/sheet';
import type { GuestDish, GuestMenu } from '../../contract';
import { combosWith, listPrice } from '../../list-prices';
import { comboText, quantityOf, roomFor, rupees, type Cart } from '../guest/cart';

type Listed = Pick<GuestMenu, 'categories' | 'deals'>;
type Add = (dish: GuestDish, size: string) => void;

interface PickerProps {
  readonly menu: Listed;
  readonly cart: Cart;
  readonly onAdd: Add;
}

const matches = (dish: GuestDish, typed: string): boolean => `${dish.name} ${dish.nameHi}`.toLowerCase().includes(typed);

/** A price now; in a happy hour with the menu price struck through and when it ends, as the guest sees it on their phone. */
function PriceNow({ dish, size, menu }: { readonly dish: GuestDish; readonly size: string; readonly menu: Listed }) {
  const { paise, deal, menuPaise } = listPrice(dish, size, menu);
  return (
    <span className="tabular">
      <span className={deal ? 'font-semibold text-night' : ''}>{rupees(paise)}</span>{' '}
      {deal ? (
        <>
          {/* Outside the struck price, or a screen reader runs it into the price before it. */}
          <span className="sr-only"> instead of </span>
          <s className="font-normal text-night-soft">{rupees(menuPaise)}</s>
        </>
      ) : null}{' '}
      {deal?.until ? <span className="text-sm font-normal whitespace-nowrap text-night-soft">until {deal.until}</span> : null}
    </span>
  );
}

function DishTile({ dish, menu, count, full, onPick }: { readonly dish: GuestDish; readonly menu: Listed; readonly count: number; readonly full: boolean; readonly onPick: () => void }) {
  const hasSizes = dish.prices.length > 1;
  const prices = dish.prices.map(({ size }) => ({ size, ...listPrice(dish, size, menu) }));
  const fromPaise = Math.min(...prices.map(({ paise }) => paise));
  const onOffer = hasSizes ? prices.filter(({ deal }) => deal) : [];
  // "from ₹60" above "Half ₹60" would say it twice.
  const isLowestOnOffer = onOffer.some(({ paise }) => paise === fromPaise);
  return (
    <button
      type="button"
      disabled={dish.soldOut || full}
      onClick={onPick}
      className={`flex min-h-22 w-full flex-col items-start justify-between gap-2 border bg-page p-3 text-left transition-colors enabled:hover:border-night enabled:active:bg-telly-soft disabled:opacity-60 ${count > 0 ? 'border-night' : 'border-hairline'}`}
    >
      <span className="flex w-full items-start gap-2">
        <span className="mt-0.5">
          <DietMark diet={dish.diet} />
        </span>
        <span className="min-w-0 flex-1 leading-snug font-semibold break-words">{dish.name}</span>
        {count > 0 ? (
          <span className="tabular grid h-6 min-w-6 shrink-0 place-items-center bg-night px-1.5 text-sm font-bold text-mist">
            {count}
            <span className="sr-only"> in this order</span>
          </span>
        ) : null}
      </span>
      <span className="tabular grid gap-0.5 text-sm text-night-soft">
        {dish.soldOut ? 'Sold out' : !hasSizes ? <PriceNow dish={dish} size={dish.prices[0]?.size ?? ''} menu={menu} /> : isLowestOnOffer ? null : `from ${rupees(fromPaise)}`}
        {onOffer.map(({ size }) => (
          <span key={size}>
            {/* One string: on its own, the space is lost to a screen reader. */}
            {`${size} `}
            <PriceNow dish={dish} size={size} menu={menu} />
          </span>
        ))}
        {combosWith(dish, menu).map((combo) => (
          <span key={combo.id} className="break-words">
            {comboText(combo)}
          </span>
        ))}
      </span>
    </button>
  );
}

function SizeSheet({ dish, menu, onAdd, onClose }: { readonly dish: GuestDish; readonly menu: Listed; readonly onAdd: Add; readonly onClose: () => void }) {
  return (
    <Sheet title={dish.name} onClose={onClose}>
      <div className="grid gap-2">
        {dish.prices.map((price) => (
          <button
            key={price.size}
            type="button"
            className="flex min-h-14 items-center justify-between gap-3 border border-night/30 px-4 text-lg font-semibold hover:border-night active:bg-telly-soft"
            onClick={(event) => {
              onAdd(dish, price.size);
              closeSheet(event.currentTarget);
            }}
          >
            {price.size}
            <PriceNow dish={dish} size={price.size} menu={menu} />
          </button>
        ))}
      </div>
    </Sheet>
  );
}

/** Every dish served now: one tap adds it, and a dish with sizes asks which. */
export function DishPicker({ menu, cart, onAdd }: PickerProps) {
  const { categories } = menu;
  const [typed, setTyped] = useState('');
  const [chosen, setChosen] = useState<string | null>(null);
  const list = useRef<HTMLDivElement>(null);
  const [sizing, setSizing] = useState<GuestDish | null>(null);
  const query = typed.trim().toLowerCase();
  const found = categories
    .filter((category) => query !== '' || chosen === null || category.id === chosen)
    .map((category) => ({ ...category, dishes: category.dishes.filter((dish) => matches(dish, query)) }))
    .filter((category) => category.dishes.length > 0);
  const pick = (dish: GuestDish): void => (dish.prices.length > 1 ? setSizing(dish) : onAdd(dish, dish.prices[0]?.size ?? ''));
  /** Narrowing the list from far down it would leave staff looking at its end, or at nothing. */
  const toTop = (): void => {
    if ((list.current?.getBoundingClientRect().top ?? 0) < 0) list.current?.scrollIntoView();
  };
  const first = found.flatMap((category) => category.dishes).find((dish) => !dish.soldOut);

  return (
    <div>
      {/* Stays in reach while the dishes scroll under it: a long menu is worked from here. */}
      <div className="sticky top-14 z-10 -mx-4 space-y-3 bg-mist px-4 py-3 sm:top-16 sm:mx-0 sm:px-0">
        <form
          role="search"
          onSubmit={(event) => {
            event.preventDefault();
            if (query === '' || !first) return;
            pick(first);
            setTyped('');
          }}
          className="relative"
        >
          <Search className="pointer-events-none absolute top-1/2 left-3 size-5 -translate-y-1/2 text-night-dim" aria-hidden="true" />
          <input type="search" value={typed} onChange={(event) => {
              setTyped(event.target.value);
              toTop();
            }} placeholder="Find a dish" aria-label="Find a dish. Enter adds the first one." autoComplete="off" enterKeyHint="done" className={`${fieldBox} w-full pl-11`} />
        </form>
        {categories.length > 1 && query === '' ? (
          <div role="group" aria-label="Categories" className="-mx-4 -my-1 flex gap-2 overflow-x-auto px-4 py-1 sm:mx-0 sm:flex-wrap sm:overflow-visible sm:px-0">
            {[{ id: null, name: 'All' }, ...categories].map(({ id, name }) => (
              <button key={id ?? 'all'} type="button" aria-pressed={chosen === id} onClick={() => {
                  setChosen(id);
                  toTop();
                }} className={`h-11 shrink-0 border px-4 text-sm font-semibold ${chosen === id ? 'border-night bg-night text-mist' : 'border-night/30 bg-page hover:border-night'}`}>
                {name}
              </button>
            ))}
          </div>
        ) : null}
      </div>
      {/* The space above it is what the bars cover. */}
      <div ref={list} className="scroll-mt-48 space-y-4 pt-1">
        {found.length === 0 ? <p className="border border-hairline bg-page p-5 text-night-soft">{query === '' ? 'Nothing on your menu is served at this hour.' : `No dish matches “${typed.trim()}”.`}</p> : null}
        {found.map((category) => (
          <section key={category.id} aria-label={category.name}>
            <h2 className="mb-2 font-semibold">{category.name}</h2>
            <ul className="grid grid-cols-2 gap-2 sm:grid-cols-3">
              {category.dishes.map((dish) => (
                <li key={dish.id} className="flex">
                  <DishTile dish={dish} menu={menu} count={quantityOf(cart, dish.id)} full={roomFor(cart, dish.id) === 0} onPick={() => pick(dish)} />
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
      {sizing ? <SizeSheet dish={sizing} menu={menu} onAdd={onAdd} onClose={() => setSizing(null)} /> : null}
    </div>
  );
}
