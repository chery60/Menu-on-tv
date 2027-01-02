'use client';

import { Minus, Plus, X } from 'lucide-react';
import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { field, label } from '@/components/owner/ui';
import { sheetFooter } from '@/features/menu/components/sheet';
import type { CounterMenu, CounterOrder } from '../../counter-contract';
import { ORDER_LIMITS } from '../../schema';
import { dishText } from '../order-name';
import { lineKey, roomFor, rupees, setNote, setQuantity, type Cart, type PricedCart, type PricedLine } from '../guest/cart';

export const lockBox = 'border-l-4 border-masala bg-masala-soft px-4 py-3 font-semibold';
const step = 'grid size-11 place-items-center border border-night/30 hover:border-night disabled:opacity-40';

/** Scrolls only the panel, never the page, so that a dish isn't behind the total and the send buttons. */
export function showLine(line: Element | null | undefined): void {
  const panel = line?.closest('[data-order-panel]');
  const foot = panel?.querySelector('[data-order-foot]');
  const scroller = panel?.closest('aside, dialog');
  if (!line || !foot || !scroller) return;
  const box = line.getBoundingClientRect();
  const below = box.bottom - foot.getBoundingClientRect().top;
  const above = box.top - scroller.getBoundingClientRect().top;
  if (below > 0) scroller.scrollTop += below;
  else if (above < 0) scroller.scrollTop += above;
}

function Line({ line, canAdd, onQuantity, onNote }: { readonly line: PricedLine; readonly canAdd: boolean; readonly onQuantity: (quantity: number) => void; readonly onNote: (note: string) => void }) {
  const [writing, setWriting] = useState(false);
  const row = useRef<HTMLLIElement>(null);
  useEffect(() => {
    if (writing) showLine(row.current);
  }, [writing]);
  const name = `${line.name}${line.size ? ` (${line.size})` : ''}`;
  return (
    <li ref={row} className="py-3">
      <div className="flex items-start justify-between gap-3">
        <p className="min-w-0 font-semibold break-words">{name}</p>
        <p className="tabular shrink-0 font-semibold">{line.problem ? '' : rupees(line.totalPaise)}</p>
      </div>
      {line.deals.length > 0 ? (
        <p className="text-sm text-chutney-deep">
          {line.deals.join(', ')}, instead of {rupees(line.paise * line.quantity)}
        </p>
      ) : null}
      {line.problem ? <p className="text-sm font-semibold text-masala">{line.problem === 'sold-out' ? 'Sold out. Remove it to send the order.' : 'Not on the menu right now. Remove it to send the order.'}</p> : null}
      <div className="mt-2 flex items-center gap-2">
        <button type="button" className={step} onClick={() => onQuantity(line.quantity - 1)} aria-label={line.quantity === 1 ? `Remove ${name}` : `One less ${name}`}>
          {line.quantity === 1 ? <X className="size-4" aria-hidden="true" /> : <Minus className="size-4" aria-hidden="true" />}
        </button>
        <span className="tabular min-w-8 text-center font-semibold">{line.quantity}</span>
        <button type="button" className={step} disabled={!canAdd} onClick={() => onQuantity(line.quantity + 1)} aria-label={`One more ${name}`}>
          <Plus className="size-4" aria-hidden="true" />
        </button>
        {writing ? null : (
          <button type="button" className="ml-auto min-h-11 min-w-0 px-2 text-right text-sm font-semibold break-words underline underline-offset-4" onClick={() => setWriting(true)}>
            {line.note ? `Note: ${line.note}` : 'Add a note'}
          </button>
        )}
      </div>
      {writing ? (
        <input
          type="text"
          autoFocus
          defaultValue={line.note}
          maxLength={ORDER_LIMITS.note}
          aria-label={`Note for the kitchen about ${name}`}
          placeholder="Less spicy"
          autoComplete="off"
          enterKeyHint="done"
          className={field}
          onKeyDown={(event) => event.key === 'Enter' && event.currentTarget.blur()}
          onBlur={(event) => {
            setWriting(false);
            onNote(event.target.value.trim());
          }}
        />
      ) : null}
    </li>
  );
}

/** Who the order is for. */
export interface Destination {
  readonly service: 'takeaway' | 'dine-in';
  readonly tableId: string;
  readonly name: string;
}

function DestinationFields({ tables, value, onChange }: { readonly tables: CounterMenu['tables']; readonly value: Destination; readonly onChange: (value: Destination) => void }) {
  const id = useId();
  const choice = (service: Destination['service'], text: string): ReactNode => (
    <button type="button" aria-pressed={value.service === service} onClick={() => onChange({ ...value, service })} className={`h-12 flex-1 border font-semibold ${value.service === service ? 'border-night bg-night text-mist' : 'border-night/30 hover:border-night'}`}>
      {text}
    </button>
  );
  return (
    <div className="space-y-3">
      {tables.length > 0 ? (
        <div role="group" aria-label="Where it goes" className="flex">
          {choice('takeaway', 'Takeaway')}
          {choice('dine-in', 'Table')}
        </div>
      ) : null}
      {value.service === 'dine-in' ? (
        <div>
          <label htmlFor={`${id}-table`} className={label}>
            Table
          </label>
          <select id={`${id}-table`} value={value.tableId} onChange={(event) => onChange({ ...value, tableId: event.target.value })} className={field}>
            <option value="">Pick a table</option>
            {tables.map((table) => (
              <option key={table.id} value={table.id}>
                {table.name}
              </option>
            ))}
          </select>
        </div>
      ) : (
        <div>
          <label htmlFor={`${id}-name`} className={label}>
            Guest’s name, if you want one
          </label>
          <input id={`${id}-name`} type="text" value={value.name} maxLength={ORDER_LIMITS.pickupName} onChange={(event) => onChange({ ...value, name: event.target.value })} autoComplete="off" className={field} />
        </div>
      )}
    </div>
  );
}

function CurrentLines({ order, removed, isLocked, onRemove }: { readonly order: CounterOrder; readonly removed: readonly string[]; readonly isLocked: boolean; readonly onRemove: (lineId: string, off: boolean) => void }) {
  return (
    <ul className="divide-y divide-hairline border-b border-hairline">
      {order.lines.filter((line) => line.state !== 'unavailable').map((line) => {
        const off = removed.includes(line.id);
        const name = `${line.name}${line.size ? ` (${line.size})` : ''}`;
        return (
          <li key={line.id} className="flex min-h-13 items-center justify-between gap-3 py-1">
            <span className="min-w-0">
              <span className={`block break-words ${off ? 'text-night-dim line-through' : ''}`}>
                {line.quantity} × {name}
              </span>
              {line.note ? <span className="block text-sm text-night-soft">Note: {line.note}</span> : null}
            </span>
            {line.state === 'waiting' && isLocked ? null : line.state === 'waiting' ? (
              <button type="button" className="min-h-11 shrink-0 px-2 text-sm font-semibold underline underline-offset-4" onClick={() => onRemove(line.id, !off)} aria-label={`${off ? 'Keep' : 'Take off'} ${name}`}>
                {off ? 'Keep it' : 'Take off'}
              </button>
            ) : (
              <span className="shrink-0 text-sm text-night-dim">{line.state === 'done' ? 'Done' : 'Being made'}</span>
            )}
          </li>
        );
      })}
    </ul>
  );
}

const isTakeaway = ({ service }: Destination): boolean => service === 'takeaway';

/** What may have been sent, to read and not to change. */
function LockedOrder({ menu, order, destination, lines }: { readonly menu: CounterMenu; readonly order: CounterOrder | null; readonly destination: Destination; readonly lines: readonly PricedLine[] }) {
  return (
    <div>
      {order ? null : <p className="font-semibold break-words">{isTakeaway(destination) ? ['Takeaway', destination.name.trim()].filter(Boolean).join(', ') : (menu.tables.find(({ id }) => id === destination.tableId)?.name ?? 'Table')}</p>}
      <ul className="mt-2 divide-y divide-hairline border-y border-hairline">
        {lines.map((line) => (
          <li key={line.key} className="py-3">
            <div className="flex items-start justify-between gap-3">
              <p className="min-w-0 font-semibold break-words">{dishText(line)}</p>
              <p className="tabular shrink-0 font-semibold">{line.problem ? '' : rupees(line.totalPaise)}</p>
            </div>
            {line.note ? <p className="text-sm break-words text-night-soft">Note: {line.note}</p> : null}
            {line.problem ? <p className="text-sm text-night-soft">{line.problem === 'sold-out' ? 'Sold out now.' : 'Not on the menu now.'}</p> : null}
          </li>
        ))}
      </ul>
    </div>
  );
}

interface PanelProps {
  readonly menu: CounterMenu;
  readonly cart: Cart;
  readonly priced: PricedCart;
  readonly onCart: (cart: Cart) => void;
  /** On its way: nothing here can change until it is answered. */
  readonly busy: boolean;
  /** Adding to an order that is already placed. */
  readonly order: CounterOrder | null;
  readonly removed: readonly string[];
  readonly onRemove: (lineId: string, off: boolean) => void;
  readonly destination: Destination;
  readonly onDestination: (value: Destination) => void;
  /** Null when it can't be told. */
  readonly totalPaise: number | null;
  /** What a price did while this order was being taken. */
  readonly news: string | null;
  /** Why nothing in it can change: it may have been sent. Null when it can. */
  readonly lock: string | null;
  /** The way to start again, above the dishes: whoever opens an order someone left sees it first. */
  readonly clear: ReactNode;
  /** The send buttons and what they answered: with the total, always in reach at the foot. */
  readonly children: ReactNode;
}

/** Where the dish is that was just added, or that there is one more of; -1 when none was. */
export const addedLine = (before: Cart, after: Cart): number => after.findIndex((line) => line.quantity > (before.find((old) => lineKey(old) === lineKey(line))?.quantity ?? 0));

/** The order being taken: its dishes, where it goes, the total and the send button. */
export function OrderPanel({ menu, cart, priced, onCart, busy, order, removed, onRemove, destination, onDestination, totalPaise, news, lock, clear, children }: PanelProps) {
  const lines = useRef<HTMLUListElement>(null);
  const shown = useRef(cart);
  useEffect(() => {
    showLine(lines.current?.children[addedLine(shown.current, cart)]);
    shown.current = cart;
  }, [cart]);
  return (
    <div data-order-panel>
      <div className="space-y-4" inert={busy}>
        {order ? (
          <CurrentLines order={order} removed={removed} isLocked={lock !== null} onRemove={onRemove} />
        ) : lock ? null : (
          <DestinationFields tables={menu.tables} value={destination} onChange={onDestination} />
        )}
        {clear}
        {lock ? (
          <LockedOrder menu={menu} order={order} destination={destination} lines={priced.lines} />
        ) : priced.lines.length > 0 ? (
          <ul ref={lines} className="divide-y divide-hairline border-y border-hairline">
            {priced.lines.map((line) => (
              <Line key={line.key} line={line} canAdd={!line.problem && roomFor(cart, line.itemId) > 0} onQuantity={(quantity) => onCart(setQuantity(cart, line.key, quantity))} onNote={(note) => onCart(setNote(cart, line.key, note))} />
            ))}
          </ul>
        ) : (
          <p className="border-y border-hairline py-5 text-night-soft">{order ? 'Tap dishes to add them to this order.' : 'Tap dishes to start the order.'}</p>
        )}
      </div>
      <div data-order-foot className={sheetFooter}>
        <div role="status">{lock ?? news ? <p className={`${lockBox} mb-3 text-[0.95rem] leading-snug`}>{lock ?? news}</p> : null}</div>
        {totalPaise === null ? null : (
          <p className="mb-3 flex items-baseline justify-between gap-3">
            <span className="font-semibold">Total</span>
            <span className="tabular font-display text-[1.9rem] leading-none">{rupees(totalPaise)}</span>
          </p>
        )}
        {children}
      </div>
    </div>
  );
}
