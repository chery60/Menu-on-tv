'use client';

import { Search } from 'lucide-react';
import type { GuestMenu } from '../../contract';
import { hasBothDiets, isLong, type DishFilter } from './menu-filter';
import { DietMark } from './parts';

interface FindProps {
  readonly menu: GuestMenu;
  readonly filter: DishFilter;
  readonly onFilter: (filter: DishFilter) => void;
}

export function VegOnly({ menu, filter, onFilter }: FindProps) {
  if (!hasBothDiets(menu.categories)) return null;
  return (
    <button type="button" className="od-quiet od-veg-only" aria-pressed={filter.vegOnly} onClick={() => onFilter({ ...filter, vegOnly: !filter.vegOnly })}>
      <DietMark diet="veg" />
      Veg only
    </button>
  );
}

/** A box to find a dish on a long menu, and "Veg only" on one with both. */
export function FindDish(props: FindProps) {
  const { menu, filter, onFilter } = props;
  if (!isLong(menu.categories) && !hasBothDiets(menu.categories)) return null;
  return (
    <div className="od-find" role="search">
      {isLong(menu.categories) ? (
        <label className="od-find-box">
          <span className="sr-only">Find a dish</span>
          <Search aria-hidden="true" />
          <input type="search" value={filter.typed} placeholder="Find a dish" autoComplete="off" enterKeyHint="search" maxLength={60} onChange={(event) => onFilter({ ...filter, typed: event.target.value })} onKeyDown={(event) => (event.key === 'Enter' ? event.currentTarget.blur() : undefined)} />
        </label>
      ) : null}
      <VegOnly {...props} />
    </div>
  );
}

export function NothingFound({ filter, onClear }: { readonly filter: DishFilter; readonly onClear: () => void }) {
  const typed = filter.typed.trim();
  return (
    <div className="od-nothing" role="status">
      <p>{typed ? `No ${filter.vegOnly ? 'veg ' : ''}dish matches “${typed}”.` : 'Nothing vegetarian is on the menu right now.'}</p>
      <button type="button" className="od-quiet" onClick={onClear}>
        Show the whole menu
      </button>
    </div>
  );
}
