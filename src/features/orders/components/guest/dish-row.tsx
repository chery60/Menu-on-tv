'use client';

import { Plus } from 'lucide-react';
import type { GuestDish } from '../../contract';
import { quantityOf, roomFor } from './cart';
import { Badges, Combos, DietMark, Facts, Hindi, Photo, Prices, Stepper } from './parts';
import type { Ordering } from './use-ordering';

interface DishProps {
  readonly dish: GuestDish;
  readonly ordering: Ordering;
  readonly onOpen: (dish: GuestDish) => void;
}

/** Add, how many so far, or "Sold out": always the same size, so nothing moves under the guest's thumb. */
export function DishAction({ dish, ordering, onOpen }: DishProps) {
  if (dish.soldOut) return <span className="od-sold-out">Sold out</span>;
  if (!ordering.menu.ordering.open) return null;
  const quantity = quantityOf(ordering.cart, dish.id);
  const canAdd = roomFor(ordering.cart, dish.id) > 0;
  const hasSizes = dish.prices.length > 1;
  const addOne = (): void => (hasSizes ? onOpen(dish) : ordering.add(dish, { size: dish.prices[0]?.size ?? '', quantity: 1, note: '' }));
  if (quantity === 0) {
    return (
      <button type="button" className="od-add" onClick={addOne} aria-label={`Add ${dish.name}`}>
        Add
        <Plus aria-hidden="true" />
      </button>
    );
  }
  return <Stepper name={dish.name} quantity={quantity} canAdd={canAdd} onLess={() => ordering.takeOne(dish)} onMore={addOne} />;
}

export function DishRow({ dish, ordering, onOpen }: DishProps) {
  return (
    <li className={`od-dish ${dish.soldOut ? 'is-sold-out' : ''}`}>
      <div className="od-dish-text">
        <DietMark diet={dish.diet} />
        <div className="od-dish-copy">
          <h3 className="od-dish-name">
            <button type="button" onClick={() => onOpen(dish)} aria-haspopup="dialog">
              {dish.name}
            </button>
          </h3>
          <Hindi text={dish.nameHi} />
          {dish.description ? <p className="od-dish-line">{dish.description}</p> : null}
          <Facts dish={dish} />
          <p className="od-dish-foot">
            <Prices dish={dish} menu={ordering.menu} />
            <Badges badges={dish.badges} />
          </p>
          <Combos dish={dish} menu={ordering.menu} />
        </div>
      </div>
      <div className={`od-dish-side ${dish.photo ? 'has-photo' : ''}`}>
        <Photo dish={dish} />
        <DishAction dish={dish} ordering={ordering} onOpen={onOpen} />
      </div>
    </li>
  );
}

export function SpecialCard({ dish, ordering, onOpen }: DishProps) {
  return (
    <section className="od-special" aria-label="Today’s special">
      <Photo dish={dish} />
      <div className="od-special-copy">
        <p className="od-label">Today’s special</p>
        <h2 className="od-special-name">
          <button type="button" onClick={() => onOpen(dish)} aria-haspopup="dialog">
            {dish.name}
          </button>
        </h2>
        <Hindi text={dish.nameHi} />
        {dish.description ? <p className="od-dish-line">{dish.description}</p> : null}
        <div className="od-special-foot">
          <DietMark diet={dish.diet} />
          <Prices dish={dish} menu={ordering.menu} />
          <DishAction dish={dish} ordering={ordering} onOpen={onOpen} />
        </div>
        <Combos dish={dish} menu={ordering.menu} />
      </div>
    </section>
  );
}
