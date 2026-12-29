'use client';

import Link from 'next/link';
import { useState } from 'react';
import { Busy, card, Feedback, field, heading, hint, label, primary, quiet } from '@/components/owner/ui';
import { Sheet } from '@/features/menu/components/sheet';
import { ORDERING_LIMITS, type OrderingActions, type SetupPlace } from '../../setup-contract';
import { CancelWaiting } from './cancel-waiting';
import { AskFirst, SaveField, Toggle } from './controls';
import { useRun } from './use-run';

interface PlacesProps {
  readonly reception: SetupPlace;
  readonly tables: readonly SetupPlace[];
  readonly actions: Pick<OrderingActions, 'addTablesAction' | 'renameTableAction' | 'removeTableAction' | 'replaceLinkAction' | 'pausePlaceAction' | 'cancelWaitingAction'>;
}

function PlaceSheet({ place, isTable, actions, onClose }: { readonly place: SetupPlace; readonly isTable: boolean; readonly onClose: () => void } & Pick<PlacesProps, 'actions'>) {
  return (
    <Sheet title={place.name} onClose={onClose}>
      <div className="flex items-center gap-4">
        <span className="block w-32 shrink-0 bg-white p-1.5" role="img" aria-label={`QR code for ${place.name}`} dangerouslySetInnerHTML={{ __html: place.qrSvg }} />
        <div className="min-w-0">
          <p className="font-brand-mono text-[0.78rem] break-all text-night-soft">{place.url}</p>
          <Link href={`/studio/orders/print?only=${place.id}`} className={`${quiet} mt-3`}>
            Print this card
          </Link>
        </div>
      </div>
      {isTable ? (
        <div className="mt-5">
          <SaveField id="table-name" name="Name" value={place.name} maxLength={ORDERING_LIMITS.tableName} action={(name) => actions.renameTableAction(place.id, name)} />
        </div>
      ) : null}
      <ul className="mt-4 border-y border-hairline">
        <Toggle name="Take orders here" line="Turn off to pause this card and keep the others going." on={!place.paused} action={(on) => actions.pausePlaceAction(place.id, !on)} />
      </ul>
      {place.paused && place.waiting > 0 ? (
        <div className="mt-4">
          <CancelWaiting place={place} action={actions.cancelWaitingAction} />
        </div>
      ) : null}
      <div className="mt-5 flex flex-wrap gap-2">
        <AskFirst label="Make a new QR code" question={`Make a new QR code for ${place.name}? The printed card stops working, so print the new one.`} yes="Yes, make a new one" action={() => actions.replaceLinkAction(place.id)} />
        {isTable ? <AskFirst label="Remove table" question={`Remove ${place.name}? Its card stops working.`} yes="Yes, remove it" action={() => actions.removeTableAction(place.id)} done={onClose} /> : null}
      </div>
    </Sheet>
  );
}

function AddTables({ add, onClose }: { readonly add: OrderingActions['addTablesAction']; readonly onClose: () => void }) {
  const { pending, state, run } = useRun();
  return (
    <Sheet title="Add tables" onClose={onClose}>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          const typed = String(new FormData(event.currentTarget).get('tables') ?? '');
          run(() => add(typed), onClose);
        }}
      >
        <label htmlFor="new-tables" className={label}>
          Table name or range
        </label>
        <input id="new-tables" name="tables" data-autofocus required maxLength={ORDERING_LIMITS.tableName + 10} autoComplete="off" placeholder="Tables 9 to 12" className={field} />
        <p className={hint}>One name, like “Terrace 2”, or a range, like “Tables 9 to 12”.</p>
        <button type="submit" className={`${primary} mt-4 w-full`} disabled={pending}>
          <Busy pending={pending}>Add tables</Busy>
        </button>
        <Feedback state={state} />
      </form>
    </Sheet>
  );
}

/** Every QR code: a tile each, so a hundred tables still fit, and everything about one is a tap away. */
export function Places({ reception, tables, actions }: PlacesProps) {
  const [open, setOpen] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const place = [reception, ...tables].find((entry) => entry.id === open);
  return (
    <section aria-labelledby="places-title" className={card}>
      <h2 id="places-title" className={heading}>
        Tables and QR codes.
      </h2>
      <p className="mt-2 max-w-[44rem] text-night-soft">Tap one to see its QR code, rename it, pause it or replace a lost card.</p>
      <ul className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-5">
        {[reception, ...tables].map((entry) => (
          <li key={entry.id}>
            <button type="button" onClick={() => setOpen(entry.id)} className="flex min-h-14 w-full flex-col justify-center rounded-control border border-night/30 px-3 py-2 text-left font-semibold break-words transition-colors hover:border-night">
              {entry.name}
              {entry.paused ? <span className="text-sm text-masala">Paused</span> : null}
            </button>
          </li>
        ))}
      </ul>
      <div className="mt-4 flex flex-wrap gap-2">
        <button type="button" className={quiet} onClick={() => setAdding(true)}>
          Add tables
        </button>
        <Link href="/studio/orders/print" className={quiet}>
          Print all cards
        </Link>
      </div>
      {place ? <PlaceSheet key={place.id} place={place} isTable={place.id !== reception.id} actions={actions} onClose={() => setOpen(null)} /> : null}
      {adding ? <AddTables add={actions.addTablesAction} onClose={() => setAdding(false)} /> : null}
    </section>
  );
}
