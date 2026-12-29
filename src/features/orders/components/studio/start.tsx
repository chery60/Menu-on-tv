'use client';

import { Check, Minus, Plus } from 'lucide-react';
import Link from 'next/link';
import { useState, useSyncExternalStore, type ReactNode } from 'react';
import { Busy, card, Feedback, field, heading, hint, kicker, primary, quiet, textLink } from '@/components/owner/ui';
import { ORDERING_LIMITS, type OrderingActions, type OrderingSetup } from '../../setup-contract';
import { PairAnother } from './devices';
import { deviceUrl, openHere } from './this-device';
import { useRun } from './use-run';

const USUAL_TABLES = 8;
const stepButton = 'grid h-14 w-14 shrink-0 place-items-center rounded-control border border-night hover:bg-night hover:text-mist disabled:opacity-40';

/** Before anything is set up: one question, one button. */
export function TurnOnOrdering({ hasMenu, turnOn }: { readonly hasMenu: boolean; readonly turnOn: OrderingActions['turnOnOrderingAction'] }) {
  const [tables, setTables] = useState(String(USUAL_TABLES));
  const { pending, state, run } = useRun();
  const count = Number(tables);
  const step = (by: number): void => setTables(String(Math.min(ORDERING_LIMITS.tables, Math.max(0, (Number.isFinite(count) ? count : 0) + by))));

  if (!hasMenu) {
    return (
      <section className={card}>
        <h2 className={heading}>Add your menu first.</h2>
        <p className="mt-2 max-w-[44rem] text-night-soft">Guests order from the same menu your TV shows. Add a few dishes with prices, then come back here.</p>
        <Link href="/studio/menu" className={`${primary} mt-5`}>
          Add your menu
        </Link>
      </section>
    );
  }
  return (
    <section className={`${card} max-w-2xl`}>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          run(() => turnOn(count));
        }}
      >
        <label htmlFor="table-count" className={heading}>
          How many tables do you have?
        </label>
        <div className="mt-4 flex max-w-xs items-center gap-2">
          <button type="button" className={stepButton} onClick={() => step(-1)} disabled={count <= 0} aria-label="One table fewer">
            <Minus aria-hidden="true" />
          </button>
          <input id="table-count" value={tables} onChange={(event) => setTables(event.target.value.replace(/\D/g, '').slice(0, 3))} required inputMode="numeric" autoComplete="off" className={`${field} mt-0! h-14! min-w-0 text-center text-2xl font-bold`} />
          <button type="button" className={stepButton} onClick={() => step(1)} disabled={count >= ORDERING_LIMITS.tables} aria-label="One table more">
            <Plus aria-hidden="true" />
          </button>
        </div>
        <p className={`${hint} mt-3!`}>{count === 0 ? 'No tables: guests order takeaway from one QR code at the counter.' : 'Each table gets its own QR code, and there’s one for the counter. You can change all of it later.'}</p>
        <button type="submit" className={`${primary} mt-5 w-full sm:w-auto`} disabled={pending || tables === ''}>
          <Busy pending={pending}>Turn on ordering</Busy>
        </button>
        <Feedback state={state} />
      </form>
    </section>
  );
}

const printedKey = (restaurantId: string): string => `menuontv.cards-printed.${restaurantId}`;
const readPrinted = (restaurantId: string): boolean => {
  try {
    return window.localStorage.getItem(printedKey(restaurantId)) === 'yes';
  } catch {
    return false;
  }
};
const subscribe = (changed: () => void): (() => void) => {
  window.addEventListener('storage', changed);
  return () => window.removeEventListener('storage', changed);
};
/** Opening the cards counts as printing them; we can't see the printer. */
export const markPrinted = (restaurantId: string): void => {
  try {
    window.localStorage.setItem(printedKey(restaurantId), 'yes');
  } catch {
    // The step just stays on the list.
  }
};

function Step({ number, done, title, children }: { readonly number: number; readonly done: boolean; readonly title: string; readonly children?: ReactNode }) {
  return (
    <li className="flex gap-4 border-t border-hairline py-5 first:border-t-0">
      <span aria-hidden="true" className={`grid size-8 shrink-0 place-items-center font-brand-mono text-sm font-bold ${done ? 'bg-chutney-deep text-white' : 'border border-night'}`}>
        {done ? <Check className="size-4" /> : number}
      </span>
      <div className="min-w-0 flex-1">
        <h3 className={`text-lg leading-8 font-semibold ${done ? 'text-night-dim' : ''}`}>
          {title}
          {done ? <span className="sr-only"> (done)</span> : null}
        </h3>
        {done ? null : children}
      </div>
    </li>
  );
}

type ChecklistActions = Pick<OrderingActions, 'useThisDeviceAction' | 'pairDeviceAction' | 'sendTestOrderAction'>;

/** From "on" to a first order in the kitchen. The one-phone path is one tap: it opens the display with a test order on it. */
export function Checklist({ restaurantId, setup, pairAddress, actions }: { readonly restaurantId: string; readonly setup: Pick<OrderingSetup, 'devices' | 'testOrderDone' | 'kitchenOn'> & { readonly tableCount: number }; readonly pairAddress: string; readonly actions: ChecklistActions }) {
  const [another, setAnother] = useState(false);
  const here = useRun();
  const test = useRun();
  const printed = useSyncExternalStore(subscribe, () => readPrinted(restaurantId), () => true);
  const hasDisplay = setup.devices.some((device) => device.kind === 'kitchen');
  if (hasDisplay && setup.testOrderDone && printed) return null;

  const openDisplay = (): void =>
    here.run(
      () => deviceUrl(restaurantId, actions.useThisDeviceAction, { kind: 'kitchen', name: 'Kitchen display', stationIds: null }),
      async ({ url }) => {
        // The display opens with something to try. If the test can't be sent, an open display is still what was asked for.
        if (!setup.testOrderDone) await actions.sendTestOrderAction().catch(() => undefined);
        openHere(url);
      },
    );

  return (
    <section aria-labelledby="finish-title" className={`${card} border-chilli`}>
      <h2 id="finish-title" className={heading}>
        Three steps and guests can order.
      </h2>
      <ol className="mt-3">
        <Step number={1} done={hasDisplay} title="Open the kitchen display">
          <p className="text-night-soft">It shows the cook what to make next. Use any phone, tablet or screen in the kitchen. Guests can order while it’s open.</p>
          <div className="mt-3 flex flex-wrap gap-2">
            <button type="button" className={`${primary} w-full sm:w-auto`} onClick={openDisplay} disabled={here.pending}>
              <Busy pending={here.pending}>Use this device</Busy>
            </button>
            {another ? null : (
              <button type="button" className={`${quiet} h-12 w-full sm:w-auto`} onClick={() => setAnother(true)}>
                Use another screen
              </button>
            )}
          </div>
          <p className={hint}>This device opens with a test order on it, so you can try Start and Done.</p>
          <Feedback state={here.state} />
          {another ? <PairAnother kind="kitchen" stations={[]} name="Kitchen display" pairAddress={pairAddress} pair={actions.pairDeviceAction} /> : null}
        </Step>
        <Step number={2} done={setup.testOrderDone} title="Send a test order">
          <p className="text-night-soft">{hasDisplay ? 'It shows on the kitchen display. Tap Start there, then Done.' : 'Once a kitchen display is open.'}</p>
          {hasDisplay ? (
            <div className="mt-3 flex flex-wrap gap-2">
              <button type="button" className={`${primary} w-full sm:w-auto`} onClick={() => test.run(actions.sendTestOrderAction)} disabled={test.pending}>
                <Busy pending={test.pending}>Send a test order</Busy>
              </button>
              {setup.kitchenOn ? null : (
                <button type="button" className={`${quiet} h-12 w-full sm:w-auto`} onClick={openDisplay} disabled={here.pending}>
                  <Busy pending={here.pending}>Open the display here</Busy>
                </button>
              )}
            </div>
          ) : null}
          <Feedback state={test.state} />
          <Feedback state={hasDisplay ? here.state : { status: 'idle' }} />
        </Step>
        <Step number={3} done={printed} title="Print the cards">
          <p className="text-night-soft">{setup.tableCount > 0 ? 'One for each table and one for the counter. Guests scan them to order.' : 'One for the counter. Guests scan it to order.'}</p>
          <Link href="/studio/orders/print" onClick={() => markPrinted(restaurantId)} className={`${quiet} mt-3 h-12 w-full sm:w-auto`}>
            See the cards
          </Link>
        </Step>
      </ol>
    </section>
  );
}

/** Ordering was set up and then switched off. */
export function OrderingOff({ turnOn }: { readonly turnOn: OrderingActions['setOrderingModeAction'] }) {
  const { pending, state, run } = useRun();
  return (
    <section className={card}>
      <p className={kicker}>Off</p>
      <h2 className={`${heading} mt-1`}>Ordering is off.</h2>
      <p className="mt-2 max-w-[44rem] text-night-soft">Guests who scan a card see your menu, with no way to order. Your tables, cards and displays are kept.</p>
      <div className="mt-5 flex flex-wrap items-center gap-4">
        <button type="button" className={primary} onClick={() => run(() => turnOn('on'))} disabled={pending}>
          <Busy pending={pending}>Turn on ordering</Busy>
        </button>
        <Link href="/studio/orders/setup" className={textLink}>
          Change the setup
        </Link>
      </div>
      <Feedback state={state} />
    </section>
  );
}

