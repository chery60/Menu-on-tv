'use client';

import { useState } from 'react';
import type { GuestDish } from '../../contract';
import { ORDER_LIMITS } from '../../schema';
import { roomFor, rupees } from './cart';
import { Panel } from './panel';
import { Badges, DietMark, Facts, Hindi, Photo, Stepper } from './parts';
import type { Ordering } from './use-ordering';

interface DishPanelProps {
  readonly dish: GuestDish;
  readonly ordering: Ordering;
  readonly onClose: () => void;
}

/** One dish up close: its size, how many, and a note for the kitchen. */
export function DishPanel({ dish, ordering, onClose }: DishPanelProps) {
  const [size, setSize] = useState(dish.prices[0]?.size ?? '');
  const [quantity, setQuantity] = useState(1);
  const [note, setNote] = useState('');
  const price = dish.prices.find((candidate) => candidate.size === size) ?? dish.prices[0];
  const room = roomFor(ordering.cart, dish.id);
  const { ordering: status } = ordering.menu;

  const add = (): void => {
    ordering.add(dish, { size: price?.size ?? '', quantity, note: note.trim() });
    onClose();
  };

  const foot = !status.open ? (
    <p className="od-note">{status.message}</p>
  ) : dish.soldOut ? (
    <p className="od-note">Sold out today.</p>
  ) : room < 1 ? (
    <p className="od-note">That’s all we can take in one order: {ORDER_LIMITS.perDish} of one dish.</p>
  ) : (
    <div className="od-panel-actions">
      <Stepper name={dish.name} quantity={quantity} canAdd={quantity < room} onLess={() => setQuantity(Math.max(1, quantity - 1))} onMore={() => setQuantity(quantity + 1)} />
      <button type="button" className="od-primary" onClick={add}>
        <span>Add to order</span>
        <span className="od-price">{rupees((price?.paise ?? 0) * quantity)}</span>
      </button>
    </div>
  );

  return (
    <Panel title={dish.name} quietTitle onClose={onClose} foot={foot}>
      <Photo dish={dish} className="od-photo-wide" />
      <div className="od-panel-dish">
        <p className="od-panel-marks">
          <DietMark diet={dish.diet} />
          <Badges badges={dish.badges} />
        </p>
        <p className="od-panel-name" aria-hidden="true">
          {dish.name}
        </p>
        <Hindi text={dish.nameHi} />
        {dish.description ? <p className="od-dish-line">{dish.description}</p> : null}
        <Facts dish={dish} />
      </div>
      {dish.prices.length > 1 ? (
        <fieldset className="od-sizes">
          <legend>Size</legend>
          {dish.prices.map((option) => (
            <label key={option.size}>
              <input type="radio" name="size" value={option.size} checked={option.size === size} onChange={() => setSize(option.size)} />
              <span>{option.size}</span>
              <span className="od-price">{rupees(option.paise)}</span>
            </label>
          ))}
        </fieldset>
      ) : (
        <p className="od-panel-price od-price">{rupees(price?.paise ?? 0)}</p>
      )}
      {status.open && !dish.soldOut ? (
        <label className="od-field">
          <span>Note for the kitchen</span>
          <input type="text" value={note} onChange={(event) => setNote(event.target.value)} maxLength={ORDER_LIMITS.note} placeholder="Less spicy" autoComplete="off" enterKeyHint="done" />
        </label>
      ) : null}
    </Panel>
  );
}
