'use client';

import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { ActionState } from '@/app/studio/action-state';
import { Busy, Feedback, primary, textLink } from '@/components/owner/ui';
import { sheetFooter } from '@/features/menu/components/sheet';
import type { TableMove } from '../../move-table';
import type { OrderRow } from '../../setup-contract';
import { rupees } from '../guest/cart';

/** A table to pick, and what it still has to pay. */
export interface TableToPick {
  readonly id: string;
  readonly name: string;
  readonly owesPaise: number;
}

const cell = 'relative flex cursor-pointer flex-col justify-center border px-3 py-2 has-focus-visible:z-10 has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-chilli';
const cellColour = (isChosen: boolean): string => (isChosen ? 'border-night bg-night text-mist' : 'border-hairline bg-page hover:border-night');

function Cell({ name, isChosen, onChoose, className = '', children }: { readonly name: string; readonly isChosen: boolean; readonly onChoose: () => void; readonly className?: string; readonly children: ReactNode }) {
  return (
    <label className={`${cell} ${cellColour(isChosen)} ${className}`}>
      <input type="radio" name={name} checked={isChosen} onChange={onChoose} className="absolute inset-0 cursor-pointer appearance-none opacity-0" />
      {children}
    </label>
  );
}

interface MoveToTableProps {
  readonly order: OrderRow;
  /** This order and the others at its table that aren't paid. */
  readonly together: readonly OrderRow[];
  /** Opened from the table, not from one order: any of them can move by itself. */
  readonly isWholeTable?: boolean;
  readonly tables: readonly TableToPick[];
  readonly pending: boolean;
  readonly state: ActionState;
  readonly onMove: (move: TableMove) => void;
  readonly onKeep: () => void;
}

/** Where the guests sit now (MT-103). The button says what will happen, so nothing asks twice: moving back is the same few taps. */
export function MoveToTable({ order, together, isWholeTable = false, tables, pending, state, onMove, onKeep }: MoveToTableProps) {
  const [onlyId, setOnlyId] = useState<string | null>(null);
  const [pick, setPick] = useState<{ readonly id: string; readonly from: string | null } | null>(null);
  // Someone moved the order since: they pick again, from where it is now. What moves stays as they said.
  const picked = pick?.from === order.tableId ? pick.id : null;
  const form = useRef<HTMLFormElement>(null);
  // The button that opened this is gone.
  useEffect(() => form.current?.focus(), []);
  const singles = isWholeTable ? together : [order];
  const only = singles.find(({ orderId }) => orderId === onlyId);
  const moving = only ? [only] : together;
  // The page can be newer than the tap: a table that was removed isn't picked any more.
  const others = tables.filter(({ id }) => id !== order.tableId);
  const to = others.find(({ id }) => id === picked);
  const what = moving.length === 1 ? `order ${moving[0].number}` : `${moving.length} orders`;
  const total = together.reduce((sum, { totalPaise }) => sum + totalPaise, 0);
  return (
    <form
      ref={form}
      tabIndex={-1}
      aria-label="Move to another table"
      className="outline-none!"
      onSubmit={(event) => {
        event.preventDefault();
        if (to && order.tableId && !pending) onMove({ orderIds: moving.map(({ orderId }) => orderId), fromTableId: order.tableId, toTableId: to.id });
      }}
    >
      {together.length > 1 ? (
        <fieldset className="mb-5">
          <legend className="mb-2 font-semibold">What moves?</legend>
          <div className={`grid gap-2 ${isWholeTable ? 'grid-cols-3 sm:grid-cols-5' : ''}`}>
            {[undefined, ...singles].map((one) => (
              <Cell key={one?.orderId ?? 'all'} name="what" isChosen={only === one} onChoose={() => setOnlyId(one?.orderId ?? null)} className={`min-h-14 min-w-0 ${one ? '' : 'col-span-full'}`}>
                <span className={`flex font-semibold ${one && isWholeTable ? 'flex-col' : 'items-baseline justify-between gap-3'}`}>
                  <span className="min-w-0 break-words">{one ? `${isWholeTable ? 'Order' : 'Only order'} ${one.number}` : `All ${together.length} orders at ${order.table}`}</span>{' '}
                  <span className="tabular shrink-0">{rupees(one ? one.totalPaise : total)}</span>
                </span>
              </Cell>
            ))}
          </div>
        </fieldset>
      ) : null}
      <fieldset>
        <legend className="mb-2 font-semibold">Where are they now?</legend>
        <div className="grid grid-cols-3 gap-2 sm:grid-cols-5">
          {others.map(({ id, name, owesPaise }) => (
            <Cell key={id} name="table" isChosen={picked === id} onChoose={() => setPick({ id, from: order.tableId })} className="min-h-14 min-w-0">
              <span className="font-semibold break-words hyphens-auto">{name}</span>{' '}
              {owesPaise > 0 ? <span className={`tabular text-sm ${picked === id ? '' : 'text-night-soft'}`}>{rupees(owesPaise)} to pay</span> : null}
            </Cell>
          ))}
        </div>
      </fieldset>
      <div className={sheetFooter}>
        {state.status === 'error' ? (
          <div className="mb-3">
            <Feedback state={state} />
          </div>
        ) : null}
        <p role="status" className={to && to.owesPaise > 0 ? 'mb-3 text-sm' : ''}>
          {to && to.owesPaise > 0 ? `${to.name} already has ${rupees(to.owesPaise)} to pay. It will be one bill.` : ''}
        </p>
        <button type="submit" className={`${primary} h-auto! min-h-12 w-full py-2 aria-disabled:cursor-default aria-disabled:opacity-70`} aria-disabled={!to || pending}>
          <Busy pending={pending}>{to ? `Move ${what} to ${to.name}` : 'Pick a table'}</Busy>
        </button>
        <button type="button" className={`${textLink} mx-auto mt-1 flex min-h-11 items-center px-2`} disabled={pending} onClick={onKeep}>
          Keep {moving.length === 1 ? 'it' : 'them'} at {order.table}
        </button>
      </div>
    </form>
  );
}
