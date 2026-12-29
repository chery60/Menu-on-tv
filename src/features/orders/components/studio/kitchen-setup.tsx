'use client';

import { useState } from 'react';
import { Busy, card, Feedback, field, fieldBox, heading, label, primary, quiet } from '@/components/owner/ui';
import { Sheet } from '@/features/menu/components/sheet';
import { ORDERING_LIMITS, type OrderingActions, type OrderingSetup, type SetupCategory, type SetupStation } from '../../setup-contract';
import { AskFirst, Check, SaveField, Toggle } from './controls';
import { useRun } from './use-run';

type StationActions = Pick<OrderingActions, 'saveStationAction' | 'removeStationAction'>;

function StationSheet({ station, first, stations, categories, actions, onClose }: {
  readonly station: SetupStation | null;
  readonly first: boolean;
  readonly stations: readonly SetupStation[];
  readonly categories: readonly SetupCategory[];
  readonly actions: StationActions;
  readonly onClose: () => void;
}) {
  const [name, setName] = useState(station?.name ?? '');
  const [chosen, setChosen] = useState<readonly string[]>(station?.categoryIds ?? []);
  const { pending, state, run } = useRun();
  const at = (category: SetupCategory): string | undefined => (category.stationId === station?.id ? undefined : stations.find((entry) => entry.id === category.stationId)?.name);
  return (
    <Sheet title={station ? station.name : 'Add a station'} onClose={onClose}>
      <form
        className="space-y-4"
        onSubmit={(event) => {
          event.preventDefault();
          run(() => actions.saveStationAction({ id: station?.id ?? null, name: name.trim(), categoryIds: chosen }), onClose);
        }}
      >
        <div>
          <label htmlFor="station-name" className={label}>
            Name
          </label>
          <input id="station-name" value={name} onChange={(event) => setName(event.target.value)} required maxLength={ORDERING_LIMITS.stationName} autoComplete="off" placeholder="Drinks" className={field} />
        </div>
        {first ? (
          <p className="text-night-soft">This station makes everything the other stations don’t.</p>
        ) : (
          <fieldset>
            <legend className={label}>What it makes</legend>
            <div className="mt-1 divide-y divide-hairline border-y border-hairline">
              {categories.map((category) => (
                <Check key={category.id} name={category.name} detail={at(category) ? `Now at ${at(category)}` : null} checked={chosen.includes(category.id)} onChange={(on) => setChosen(on ? [...chosen, category.id] : chosen.filter((id) => id !== category.id))} />
              ))}
            </div>
          </fieldset>
        )}
        <button type="submit" className={`${primary} w-full`} disabled={pending}>
          <Busy pending={pending}>{station ? 'Save changes' : 'Add station'}</Busy>
        </button>
        <Feedback state={state} />
      </form>
      {station && !first ? (
        <div className="mt-5 border-t border-hairline pt-5">
          <AskFirst label="Remove station" question={`Remove ${station.name}? ${stations[0].name} makes its dishes from now on.`} yes="Yes, remove it" action={() => actions.removeStationAction(station.id)} done={onClose} />
        </div>
      ) : null}
    </Sheet>
  );
}

/** Splitting the work between parts of the kitchen. Optional, and said so. */
export function Stations({ stations, categories, actions }: { readonly stations: readonly SetupStation[]; readonly categories: readonly SetupCategory[]; readonly actions: StationActions }) {
  const [open, setOpen] = useState<string | null>(null);
  const station = stations.find((entry) => entry.id === open) ?? null;
  const makes = (entry: SetupStation): string => categories.filter((category) => category.stationId === entry.id).map((category) => category.name).join(', ') || 'Nothing yet';
  return (
    <section aria-labelledby="stations-title" className={card}>
      <h2 id="stations-title" className={heading}>
        Stations.
      </h2>
      <p className="mt-2 max-w-[44rem] text-night-soft">Only for kitchens that split the work, like a grill and a drinks counter. After you add one, choose what each kitchen display shows above. An order is ready when every station has finished its dishes.</p>
      <ul className="mt-4 divide-y divide-hairline border-y border-hairline">
        {stations.map((entry) => (
          <li key={entry.id} className="flex items-center justify-between gap-3 py-3">
            <div className="min-w-0">
              <p className="font-semibold break-words">{entry.name}</p>
              <p className="text-sm break-words text-night-soft">{makes(entry)}</p>
              {entry.covered ? null : <p className="text-sm text-night-dim">No display on right now</p>}
            </div>
            <button type="button" className={`${quiet} shrink-0`} onClick={() => setOpen(entry.id)} aria-label={`Change ${entry.name}`}>
              Change
            </button>
          </li>
        ))}
      </ul>
      {stations.length < ORDERING_LIMITS.stations ? (
        <button type="button" className={`${quiet} mt-4`} onClick={() => setOpen('new')}>
          Add a station
        </button>
      ) : null}
      {open === 'new' || station ? <StationSheet key={open} station={station} first={station?.id === stations[0].id} stations={stations} categories={categories} actions={actions} onClose={() => setOpen(null)} /> : null}
    </section>
  );
}

const MINUTES = [2, 3, 5, 8, 10, 12, 15, 20, 25, 30, 45, 60] as const;

function CategoryTime({ category, usual, save }: { readonly category: SetupCategory; readonly usual: number; readonly save: OrderingActions['setPrepMinutesAction'] }) {
  const { pending, state, run } = useRun();
  const choices = [...new Set([...MINUTES, ...(category.prepMinutes === null ? [] : [category.prepMinutes])])].sort((a, b) => a - b);
  return (
    <li className="py-2">
      <div className="flex items-center justify-between gap-3">
        <label htmlFor={`minutes-${category.id}`} className="min-w-0 font-semibold break-words">
          {category.name}
        </label>
        <select id={`minutes-${category.id}`} key={category.prepMinutes ?? 'usual'} defaultValue={category.prepMinutes ?? ''} disabled={pending} onChange={(event) => run(() => save(category.id, event.target.value === '' ? null : Number(event.target.value)))} className={`${fieldBox} shrink-0`}>
          <option value="">Usual ({usual} min)</option>
          {choices.map((minutes) => (
            <option key={minutes} value={minutes}>
              {minutes} min
            </option>
          ))}
        </select>
      </div>
      {state.status === 'error' ? <Feedback state={state} /> : null}
    </li>
  );
}

export function CookingTimes({ categories, usual, save }: { readonly categories: readonly SetupCategory[]; readonly usual: number; readonly save: OrderingActions['setPrepMinutesAction'] }) {
  return (
    <section aria-labelledby="times-title" className={card}>
      <h2 id="times-title" className={heading}>
        Cooking times.
      </h2>
      <p className="mt-2 max-w-[44rem] text-night-soft">Roughly how long each kind of dish takes. The kitchen display uses it to start quick dishes later, so a whole order is ready together.</p>
      <ul className="mt-4 divide-y divide-hairline border-y border-hairline">
        {categories.map((category) => (
          <CategoryTime key={category.id} category={category} usual={usual} save={save} />
        ))}
      </ul>
    </section>
  );
}

type OptionActions = Pick<OrderingActions, 'updateOrderingAction' | 'setOrderingModeAction'>;

export function Options({ setup, actions }: { readonly setup: Pick<OrderingSetup, 'dineIn' | 'takeaway' | 'payFirst' | 'startNumber' | 'maxWaiting' | 'mode'>; readonly actions: OptionActions }) {
  return (
    <section aria-labelledby="options-title" className={card}>
      <h2 id="options-title" className={heading}>
        How guests order.
      </h2>
      <ul className="mt-2 divide-y divide-hairline border-b border-hairline">
        <Toggle name="Eat here" line="Guests can order to a table." on={setup.dineIn} action={(dineIn) => actions.updateOrderingAction({ dineIn })} />
        <Toggle name="Takeaway" line="Guests can order from the counter card and collect." on={setup.takeaway} action={(takeaway) => actions.updateOrderingAction({ takeaway })} />
        <Toggle name="Pay first" line="The kitchen sees an order only after you mark it paid." on={setup.payFirst} action={(payFirst) => actions.updateOrderingAction({ payFirst })} />
      </ul>
      <div className="mt-4 max-w-sm space-y-4">
        <SaveField
          id="max-waiting"
          name="Most orders waiting at once"
          value={String(setup.maxWaiting)}
          numeric
          maxLength={3}
          action={(value) => actions.updateOrderingAction({ maxWaiting: Number(value) })}
          help="When this many wait for the kitchen to start them, guests are asked to hold on. Ordering opens again by itself, and the counter can always send orders."
        />
        <SaveField id="start-number" name="First order number each day" value={String(setup.startNumber)} numeric maxLength={4} action={(value) => actions.updateOrderingAction({ startNumber: Number(value) })} />
      </div>
      {setup.mode === 'off' ? null : (
        <div className="mt-6 border-t border-hairline pt-5">
          <AskFirst label="Turn off ordering" question="Turn off ordering? Guests can still read the menu from every card. Your tables and displays are kept." yes="Yes, turn it off" action={() => actions.setOrderingModeAction('off')} />
        </div>
      )}
    </section>
  );
}
