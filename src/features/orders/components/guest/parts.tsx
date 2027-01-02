'use client';

import { Minus, Plus } from 'lucide-react';
import { BADGE_LABELS } from '@/features/menu/labels';
import { ALLERGEN_LABELS } from '@/features/menu/schema';
import type { Badge } from '@/features/screen/types';
import type { GuestDish, GuestMenu } from '../../contract';
import { combosWith, listPrice } from '../../list-prices';
import { comboText, rupees } from './cart';

/** Small pieces of the guest's menu, on the phone and the kiosk. The marks match the TV's, in rem instead of screen units. */

export function DietMark({ diet }: { readonly diet: GuestDish['diet'] }) {
  return <span className={`od-diet od-diet-${diet}`} role="img" aria-label={diet === 'veg' ? 'Vegetarian' : 'Non-vegetarian'} />;
}

export function Badges({ badges }: { readonly badges: readonly Badge[] }) {
  return badges.map((badge) => (
    <span key={badge} className={`od-badge od-badge-${badge}`}>
      {BADGE_LABELS[badge]}
    </span>
  ));
}

export function Hindi({ text }: { readonly text: string }) {
  return text ? (
    <span className="od-hi" lang="hi">
      {text}
    </span>
  ) : null;
}

type Listed = Pick<GuestMenu, 'categories' | 'deals'>;

/** One size's price now. In a happy hour the menu price follows it, struck through, and when it ends. */
export function PriceNow({ dish, size, menu }: { readonly dish: GuestDish; readonly size: string; readonly menu: Pick<Listed, 'deals'> }) {
  const { paise, deal, menuPaise } = listPrice(dish, size, menu);
  return (
    <span className="od-price-now">
      <span className="od-price">{rupees(paise)}</span>{' '}
      {deal ? (
        <s className="od-was">
          <span className="sr-only">instead of </span>
          {rupees(menuPaise)}
        </s>
      ) : null}{' '}
      {deal?.until ? <span className="od-badge">until {deal.until}</span> : null}
    </span>
  );
}

export function Prices({ dish, menu }: { readonly dish: GuestDish; readonly menu: Listed }) {
  return (
    <span className="od-prices">
      {dish.prices.map(({ size }) => (
        <span key={size} className="od-price-pair">
          {size ? <span className="od-size">{size}</span> : null}
          <PriceNow dish={dish} size={size} menu={menu} />
        </span>
      ))}
    </span>
  );
}

/** What it costs together with other dishes, a line for each combo that can be ordered now. */
export function Combos({ dish, menu }: { readonly dish: GuestDish; readonly menu: Listed }) {
  return combosWith(dish, menu).map((combo) => (
    <span key={combo.id} className="od-combo">
      {comboText(combo)}
    </span>
  ));
}

export function Photo({ dish, className = '' }: { readonly dish: GuestDish; readonly className?: string }) {
  if (!dish.photo) return null;
  // eslint-disable-next-line @next/next/no-img-element -- owners' photos are already sized for phones; next/image would add a server round trip each.
  return <img src={dish.photo} alt="" loading="lazy" decoding="async" className={`od-photo ${className}`} />;
}

/** Calories, serving and allergens, only when the restaurant shows them (MT-29). */
export function Facts({ dish }: { readonly dish: GuestDish }) {
  const facts = [
    dish.kcal === null ? '' : `${dish.kcal} kcal`,
    dish.serving,
    dish.allergens.length > 0 ? `Contains ${dish.allergens.map((allergen) => ALLERGEN_LABELS[allergen].toLowerCase()).join(', ')}` : '',
  ].filter(Boolean);
  return facts.length > 0 ? <span className="od-facts">{facts.join(' · ')}</span> : null;
}

interface StepperProps {
  readonly name: string;
  readonly quantity: number;
  readonly canAdd: boolean;
  readonly onLess: () => void;
  readonly onMore: () => void;
}

export function Stepper({ name, quantity, canAdd, onLess, onMore }: StepperProps) {
  return (
    <span className="od-stepper" role="group" aria-label={`How many ${name}`}>
      <button type="button" onClick={onLess} aria-label={`One less ${name}`}>
        <Minus aria-hidden="true" />
      </button>
      <output key={quantity} aria-live="off">
        {quantity}
      </output>
      <button type="button" onClick={onMore} disabled={!canAdd} aria-label={`One more ${name}`}>
        <Plus aria-hidden="true" />
      </button>
    </span>
  );
}
