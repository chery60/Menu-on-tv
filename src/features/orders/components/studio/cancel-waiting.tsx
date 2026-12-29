'use client';

import type { OrderingActions, SetupPlace } from '../../setup-contract';
import { AskFirst } from './controls';

type PausedPlace = Pick<SetupPlace, 'id' | 'name' | 'waiting'>;

/** Clears what someone sent from a card before it was paused, in one go. Paid orders and anything being made stay. */
export function CancelWaiting({ place, action }: { readonly place: PausedPlace; readonly action: OrderingActions['cancelWaitingAction'] }) {
  const orders = place.waiting === 1 ? '1 order' : `${place.waiting} orders`;
  return <AskFirst label={`Cancel ${orders}`} question={`Cancel ${orders} from ${place.name} that nobody has started? The guests are told. Paid orders stay.`} yes={`Yes, cancel ${orders}`} action={() => action(place.id)} />;
}

export function PausedPlaces({ places, action }: { readonly places: readonly PausedPlace[]; readonly action: OrderingActions['cancelWaitingAction'] }) {
  return places.map((place) => (
    <div key={place.id} className="flex flex-wrap items-center justify-between gap-3 border-l-4 border-night bg-telly-soft p-4">
      <p>
        <strong>{place.name}</strong> is paused, with {place.waiting === 1 ? '1 order' : `${place.waiting} orders`} nobody has started.
      </p>
      <CancelWaiting place={place} action={action} />
    </div>
  ));
}
