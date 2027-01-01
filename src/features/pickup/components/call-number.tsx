'use client';

import { Delete } from 'lucide-react';
import { useRef, useState } from 'react';
import type { ActionState } from '@/app/studio/action-state';
import { Busy, Feedback, label, primary, quiet } from '@/components/owner/ui';
import { Sheet } from '@/features/menu/components/sheet';
import { rupees } from '@/features/orders/components/guest/cart';
import { agoText } from '@/features/orders/components/kitchen/board-view';
import { usePaidHere } from '@/features/orders/components/offline/use-paid-here';
import { useFresh } from '@/features/orders/components/studio/use-fresh';
import { useRun } from '@/features/orders/components/studio/use-run';
import type { OrderingActions } from '@/features/orders/setup-contract';
import type { PickupActions, PickupDesk } from '../contract';

/** Putting a number on the TVs by hand, and taking down what is up (MT-40). */

const DIGITS = 4;
const KEYS = ['1', '2', '3', '4', '5', '6', '7', '8', '9'] as const;
const key = 'grid h-14 place-items-center border border-night/30 bg-page text-2xl font-semibold tabular select-none hover:border-night active:bg-night active:text-mist disabled:opacity-40';
const NO_INTERNET: ActionState = { status: 'error', message: 'The TV can’t get this until the internet is back.' };

type Showing = PickupDesk['showing'][number];
const isSame = (a: Showing, b: Showing): boolean => a.number === b.number && a.orderId === b.orderId;

interface CallNumberProps {
  readonly showing: PickupDesk['showing'];
  /** What is still to pay for our own orders, by order. */
  readonly owed: Readonly<Record<string, number>>;
  /** The server's clock when it read all this. */
  readonly now: number;
  /** Whether any TV shows ready numbers. Without one there is no button, but a sheet already open stays, with what was typed. */
  readonly hasTv: boolean;
  /** Whether the person reading can turn ready numbers on, so is never told to ask an owner. */
  readonly canTurnOn: boolean;
  /** Whether a TV that shows ready numbers is on. If not, someone has to call the number out. */
  readonly isTvOn: boolean;
  /** The page's one action: no New order, and nothing to turn on. */
  readonly isMain?: boolean;
  readonly actions: Pick<PickupActions, 'callNumberAction' | 'collectNumberAction'> & Pick<OrderingActions, 'moveOrderAction'>;
}

export function CallNumber({ isMain = false, ...sheet }: CallNumberProps) {
  const [isOpen, setIsOpen] = useState(false);
  if (!sheet.hasTv && !isOpen) return null;
  return (
    <>
      <button type="button" className={isMain ? primary : `${quiet} h-12`} onClick={() => setIsOpen(true)}>
        Call a number
      </button>
      {isOpen ? <CallSheet {...sheet} onClose={() => setIsOpen(false)} /> : null}
    </>
  );
}

/** Says so when nothing reached us: it isn't kept for later, since the guest will have gone. */
const reached = (action: () => Promise<ActionState>) => (): Promise<ActionState> => action().catch(() => NO_INTERNET);

function CallSheet({ showing, owed, now, hasTv, canTurnOn, isTvOn, actions, onClose }: Omit<CallNumberProps, 'isMain'> & { readonly onClose: () => void }) {
  const [typed, setTyped] = useState('');
  const input = useRef<HTMLInputElement>(null);
  const call = useRun();
  /** The number last put up, until something else happens. */
  const [called, setCalled] = useState('');
  const said = !called || !hasTv ? '' : isTvOn ? `${called} shows on the TV in a few seconds.` : `${called} shows if the TV comes on within 15 minutes.`;
  useFresh(call.pending, undefined, true);
  const type = (text: string): void => {
    setCalled('');
    setTyped(text.replace(/\D/g, '').replace(/^0+/, '').slice(0, DIGITS));
  };
  const show = (): void =>
    call.run(reached(() => actions.callNumberAction(Number(typed))), () => {
      setCalled(typed);
      setTyped('');
      input.current?.focus();
    });
  return (
    <Sheet title="Call a number" onClose={onClose}>
      <div role="status">
        {isTvOn ? null : (
          <p className="mb-5 border border-night/30 bg-telly-soft px-4 py-3">
            {hasTv ? 'No TV with ready numbers is on right now. Turn it on, or call the number out.' : `Ready numbers were turned off for the TV. Call the number out, or ${canTurnOn ? 'turn them on again under TVs' : 'ask an owner to turn them on'}.`}
          </p>
        )}
      </div>
      <div className="grid gap-6 sm:grid-cols-2">
        <form
          onSubmit={(event) => {
            event.preventDefault();
            if (!call.pending && typed && hasTv) show();
          }}
        >
          <label htmlFor="call-number" className={label}>
            Number
          </label>
          {/* Our own keys: the phone's keyboard would cover what is on the TV. */}
          <input
            ref={input}
            id="call-number"
            data-autofocus
            value={typed}
            onChange={(event) => type(event.target.value)}
            inputMode="none"
            autoComplete="off"
            className="tabular mt-1 block h-16 w-full border border-night/30 bg-page text-center font-display text-4xl focus:border-night focus:outline-2 focus:outline-chilli"
          />
          <div className="mt-2 grid grid-cols-3 gap-2">
            {KEYS.map((digit) => (
              <button key={digit} type="button" className={key} onClick={() => type(typed + digit)}>
                {digit}
              </button>
            ))}
            <span />
            <button type="button" className={key} onClick={() => type(`${typed}0`)}>
              0
            </button>
            <button type="button" className={key} aria-label="Delete the last digit" disabled={!typed} onClick={() => type(typed.slice(0, -1))}>
              <Delete className="size-6" aria-hidden="true" />
            </button>
          </div>
          <button type="submit" className={`${primary} mt-2 w-full`} disabled={call.pending || !typed || !hasTv}>
            <Busy pending={call.pending}>Show on TV</Busy>
          </button>
          {/* Its room is kept, so the list under it doesn't move as someone taps. */}
          <div className="min-h-9">
            <Feedback state={call.pending ? { status: 'idle' } : call.state.status === 'error' && !said ? call.state : { status: 'ok', message: said }} />
          </div>
        </form>
        {hasTv ? <OnTv isTvOn={isTvOn} showing={showing} owed={owed} now={now} actions={actions} onChange={() => setCalled('')} /> : null}
      </div>
    </Sheet>
  );
}

/** `onChange`: what was said about a number may not hold any more. */
function OnTv({ showing, owed, now, isTvOn, actions, onChange }: Omit<CallNumberProps, 'isMain' | 'hasTv' | 'canTurnOn'> & { readonly onChange: () => void }) {
  const { pending, state, run } = useRun();
  const [last, setLast] = useState<(Showing & { /** As it was then: a collected order isn't in `owed` any more. */ readonly unpaid: number }) | null>(null);
  const here = useRef<HTMLHeadingElement>(null);
  // Paid on this device and still on its way to us.
  const slips = usePaidHere(now, true);
  const unpaid = ({ orderId }: Showing): number => (orderId && !slips.has(orderId) ? (owed[orderId] ?? 0) : 0);
  const collect = (entry: Showing): void =>
    run(reached(() => (entry.orderId ? actions.moveOrderAction({ type: 'complete', orderId: entry.orderId }) : actions.collectNumberAction(entry.number))), () => {
      onChange();
      setLast({ ...entry, unpaid: unpaid(entry) });
      // Its row is gone, and the button in it.
      here.current?.focus();
    });
  const bringBack = ({ number, orderId }: Showing): void => run(reached(() => (orderId ? actions.moveOrderAction({ type: 'reopen', orderId }) : actions.callNumberAction(number))), () => {
    setLast(null);
    here.current?.focus();
  });
  return (
    <section aria-labelledby="on-tv">
      <h3 ref={here} id="on-tv" tabIndex={-1} className="font-semibold outline-none">
        {isTvOn ? 'On the TV now' : 'Waiting for the TV'} <span className="tabular text-night-dim">{showing.length || ''}</span>
      </h3>
      <div role="status">
        {last && !showing.some((entry) => isSame(entry, last)) ? (
          <p className="mt-2 flex items-center justify-between gap-3 bg-telly-soft py-1 pr-1 pl-3 text-sm">
            <span>
              {last.number} is off the TV.{last.unpaid > 0 ? <strong className="block">{rupees(last.unpaid)} not paid.</strong> : null}
            </span>
            <button type="button" className={quiet} disabled={pending} onClick={() => bringBack(last)}>
              Undo
            </button>
          </p>
        ) : null}
      </div>
      <Feedback state={state.status === 'error' ? state : { status: 'idle' }} />
      {showing.length === 0 ? (
        <p className="mt-2 text-night-soft">No numbers right now. One goes when it’s collected, or after 15 minutes.</p>
      ) : (
        <ul className="mt-2 divide-y divide-hairline border-y border-hairline">
          {showing.map((entry) => (
            <li key={`${entry.orderId}-${entry.number}`} className="flex items-center justify-between gap-3 py-2">
              <p className="min-w-0">
                <span className="tabular block font-display text-2xl leading-tight">{entry.number}</span>
                <span className="block text-sm text-night-soft">
                  {entry.orderId ? 'Order, ' : 'Called '}
                  {agoText(new Date(entry.readyAt).toISOString(), now)}
                  {unpaid(entry) > 0 ? <strong className="text-night">, {rupees(unpaid(entry))} not paid</strong> : null}
                </span>
              </p>
              <button type="button" className={`${quiet} shrink-0`} disabled={pending} onClick={() => collect(entry)} aria-label={`Collected, ${entry.number}`}>
                Collected
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
