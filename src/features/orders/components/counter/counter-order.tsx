'use client';

import { TriangleAlert } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useRef, useState } from 'react';
import { aboveTabBar, Busy, Feedback, primary, quiet } from '@/components/owner/ui';
import { closeSheet } from '@/features/menu/components/sheet';
import { IDLE } from '@/app/studio/action-state';
import { withoutLines } from '../../amend';
import type { CounterActions, CounterMenu, CounterOrder as OpenOrder, CounterSent, CounterState } from '../../counter-contract';
import { catchUp, counterNow, orderSale, orKeep, sendChange, sendDraft, useCounterMenu, useSnapshot } from '../../offline';
import { lineKey, plural, priceCart, rupees, toOrder } from '../guest/cart';
import { CarryOn, goTo, useAtWork, useCut } from '../offline/carry-on';
import { useCutWords } from '../offline/cut-words';
import type { Place } from '../offline/place';
import { dishText } from '../order-name';
import { saySaved } from '../studio/saved-order';
import { ShowChanges, totalNews, useChanges } from '../studio/show-changes';
import { useFresh } from '../studio/use-fresh';
import { useRun } from '../studio/use-run';
import { ClearOrder, OrderDesk } from './order-desk';
import { sayTyped, useTyped } from './typed-before';
import { draftOf, isTyped, missingFrom, useOrderDraft } from './use-order-draft';

/** Prices, sold out and the kitchen's state while an order is being taken. */
const MENU_REFRESH_MS = 20_000;

const WARNINGS: Readonly<Record<NonNullable<CounterMenu['warning']>, string>> = {
  'no-display': 'No kitchen display is on. The order is kept and shows when one is opened, so tell the kitchen yourself.',
  full: 'The kitchen is full and guests are asked to hold on. You can still send orders; tell the guest it may take a while.',
};

interface CounterOrderProps {
  readonly menu: CounterMenu;
  /** When `menu` was read, by our clock. */
  readonly asOf: string;
  readonly order: OpenOrder | null;
  readonly actions: CounterActions;
}

interface Sent extends CounterSent {
  /** An earlier change to it had already gone through, and staff changed something after it. */
  readonly older: boolean;
}

/** What is served, from this device when it heard of it later than the page: the page isn't refreshed under what is typed. `readHere`: when it did, or empty while it is the page's. */
function useLatest(menu: CounterMenu, asOf: string): { readonly menu: CounterMenu; readonly readHere: string } {
  const here = useCounterMenu();
  const savedAt = useSnapshot()?.savedAt ?? '';
  return here && savedAt > asOf ? { menu: { ...here, payFirst: menu.payFirst, warning: menu.warning }, readHere: savedAt } : { menu, readHere: '' };
}

/** Staff take an order at the counter, or add dishes to one (MT-111). */
export function CounterOrder({ menu: served, asOf, order, actions }: CounterOrderProps) {
  const router = useRouter();
  const { typed, change, setMaybeSent, startAgain } = useOrderDraft(order?.orderId ?? null);
  const { cart, destination, removed, lost, secret, maybeSent } = typed;
  const { menu, readHere } = useLatest(served, asOf);
  /** What to ask before the dishes go, or null. */
  const [clearing, setClearing] = useState<string | null>(null);
  const [sent, setSent] = useState<Sent | null>(null);
  const { pending, state, run } = useRun();
  /** What was answered about an order that is gone. */
  const [past, setPast] = useState(state);
  const panel = useRef<HTMLDivElement>(null);
  const earlier = useTyped();
  const { isCut, canCarryOn } = useCut();
  const { what } = useCutWords();
  const place: Place | null = order ? null : { at: 'order' };
  useAtWork(place);

  const priced = priceCart(cart, menu);
  // What the kitchen has started since can't come off any more. A change that may be made already goes again as it was.
  const takenOff = maybeSent ? removed : order ? removed.filter((id) => order.lines.some((line) => line.id === id && line.state === 'waiting')) : [];
  // A refresh that fails loads the page again, and what was typed for an order we have is only in memory.
  useFresh(pending || isTyped({ ...typed, removed: takenOff }) || earlier !== null, MENU_REFRESH_MS);
  const kept = order ? withoutLines(order.lines, takenOff).filter((line) => line.state !== 'unavailable') : [];
  const totalPaise = priced.totalPaise + kept.reduce((sum, line) => sum + line.paise * line.quantity, 0);
  // It goes again as it was, whatever has sold out or was started since.
  const missing = maybeSent ? null : !order ? missingFrom(typed, priced.blocked) : priced.blocked ? 'Remove the dishes you can’t sell now.' : cart.length + takenOff.length === 0 ? 'Add or take off a dish first.' : null;

  const refusal = state.status === 'error' && state !== past && !isCut && !pending ? (state.message ?? null) : null;
  const changes = useChanges();
  /** What was typed when it went out, or when staff asked what changed. */
  const [before, setBefore] = useState({ cart, removed, totalPaise, readHere });
  const isAsBefore = before.cart === cart && before.removed === removed;
  // The menu is all there is to a new order, and this device may have it newer already. A change needs the order too.
  const isShown = changes.stage === 'shown' || (changes.stage !== 'none' && order === null && readHere > before.readHere);
  const isBehind = changes.stage !== 'none' && !isShown;
  const isRefusalOpen = refusal !== null && (isBehind || (isShown && isAsBefore));
  const showChanges = (): void => {
    if (!isAsBefore) setBefore({ cart, removed, totalPaise, readHere });
    changes.show();
  };

  const reset = (): void => {
    closeSheet(panel.current);
    startAgain();
    changes.clear();
    setClearing(null);
    setPast(state);
  };
  const clear = (): void => {
    if (maybeSent) setClearing('The kitchen may already have this order. Look in Orders before you clear it.');
    else if (priced.dishes > 1) setClearing(`Take all ${priced.dishes} dishes off?`);
    else reset();
  };

  const send = (thenPay = false): void => {
    if (changes.isLateTap()) return;
    // A dish the kitchen has started since is let go of for good, so a second try asks for the same.
    const going = { ...typed, removed: takenOff };
    change({ removed: takenOff });
    setBefore({ cart, removed: maybeSent ? removed : takenOff, totalPaise, readHere });
    changes.clear();
    // As it would be kept on this device if the internet goes before the answer comes.
    const sale = order ? null : orderSale(cart, menu, { secret, service: destination.service, tableId: destination.tableId || null, pickupName: destination.name, now: counterNow() });
    const input = toOrder(cart, { secret, service: destination.service, tableId: destination.service === 'dine-in' ? destination.tableId : null, pickupName: destination.service === 'takeaway' ? destination.name.trim() : '', seenTotalPaise: totalPaise });
    const asked = JSON.stringify([input.lines, takenOff]);
    run(
      async (): Promise<CounterState> => {
        const act = () =>
          order
            ? sendChange(draftOf(going), order.orderId, asked, () => actions.changeOrderAction({ orderId: order.orderId, key: secret, add: input.lines, remove: [...takenOff], seenTotalPaise: totalPaise }))
            : sendDraft(draftOf(going), () => actions.placeCounterOrderAction(input));
        let result: CounterState;
        try {
          const done = sale ? await orKeep(act, sale) : { kept: false as const, result: await act() };
          if (done.kept) {
            goTo({ at: 'kept', ref: done.sale.sale.ref, changePaise: 0 });
            return { status: 'ok' };
          }
          result = done.result;
        } catch {
          setMaybeSent(true, order ? asked : undefined);
          return { status: 'error', message: `We didn’t get an answer. Check the internet, then ${order ? 'save' : 'send'} it again. If that doesn’t help, reload the page.` };
        }
        if (result.status !== 'error') return result;
        // Refused because something changed: this device asks for the menu as it is now, without touching the page.
        void catchUp();
        if (result.exists) {
          sayTyped({ orderId: result.exists.orderId, number: result.exists.number, message: result.message ?? '', cart });
          reset();
          window.scrollTo({ top: 0 });
          return IDLE;
        }
        // Signed out, busy or a fault says nothing about whether we have a new order. A change isn't told apart yet.
        setMaybeSent(!order && !result.notPlaced);
        if (order || result.notPlaced) changes.refused();
        return result;
      },
      ({ sent: done }) => {
        // Before leaving too: Next keeps this page as it was for when staff come back to it.
        const older = order !== null && done?.again === true && lost.some((first) => first !== asked);
        reset();
        // An earlier try went through instead of this one: stay, and say what is missing.
        if (order && !older) {
          if (earlier?.orderId === order.orderId) sayTyped(null);
          if (done) saySaved({ number: done.number, totalPaise: done.totalPaise });
          return router.push('/studio/orders');
        }
        if (thenPay && done) return router.push(`/studio/orders?pay=${done.orderId}`);
        // Nothing is typed now, and in a rush the timer never gets its turn.
        router.refresh();
        if (done) setSent({ ...done, older });
        window.scrollTo({ top: 0 });
      },
    );
  };

  return (
    <div className="space-y-5 pb-20 lg:pb-0">
      <div role="status">
        {sent ? (
          <div className="border-l-4 border-chutney bg-telly-soft p-4">
            <p className="text-lg font-bold">
              Order {sent.number} {sent.older ? 'was already changed' : menu.payFirst ? 'is waiting for its payment' : 'is with the kitchen'}, {rupees(sent.totalPaise)}.
            </p>
            {sent.older ? <p className="mt-1">Your first try had gone through after all. What you changed after it wasn’t saved. Check the dishes, then add what’s missing.</p> : null}
          </div>
        ) : null}
      </div>
      {earlier && (!order || order.orderId === earlier.orderId) ? (
        <div role="status" className="border-l-4 border-masala bg-masala-soft p-4">
          <p className="text-lg leading-snug font-bold">{order ? `Add what’s missing to order ${earlier.number}.` : earlier.message}</p>
          <p className="mt-2">What you typed:</p>
          <ul className="mt-1 list-disc space-y-1 pl-5 font-semibold">
            {earlier.cart.map((line) => (
              <li key={lineKey(line)} className="break-words">
                {dishText(line)}
                {line.note ? <span className="block font-normal">Note: {line.note}</span> : null}
              </li>
            ))}
          </ul>
          <div className="mt-4 flex flex-wrap gap-2">
            {order ? null : (
              <Link href={`/studio/orders/new?order=${earlier.orderId}`} className={primary}>
                Open order {earlier.number}
              </Link>
            )}
            <button type="button" className={`${quiet} h-12!`} onClick={() => sayTyped(null)}>
              Nothing is missing
            </button>
          </div>
        </div>
      ) : null}
      {menu.warning ? (
        <p className="flex items-start gap-3 border-l-4 border-masala bg-masala-soft p-4">
          <TriangleAlert className="mt-0.5 size-5 shrink-0" aria-hidden="true" />
          {WARNINGS[menu.warning]}
        </p>
      ) : null}
      <OrderDesk
        menu={menu}
        cart={cart}
        priced={priced}
        onCart={(next) => {
          setSent(null);
          setClearing(null);
          change({ cart: next });
        }}
        busy={pending}
        order={order}
        removed={takenOff}
        onRemove={(lineId, off) => change({ removed: off ? [...takenOff, lineId] : takenOff.filter((id) => id !== lineId) })}
        destination={destination}
        onDestination={(next) => change({ destination: next })}
        // An order that has the change by now would count it twice.
        totalPaise={maybeSent && (order || priced.blocked) ? null : totalPaise}
        isTotalTold={isRefusalOpen}
        lock={!maybeSent ? null : order ? 'This change may already be saved. Save it again first, then change more.' : isCut ? 'This order may already be with the kitchen, so it can’t be changed until we have an answer.' : 'This order may already be with the kitchen. Send it again first, then change it in Orders.'}
        title={order ? `Order ${order.number}` : 'New order'}
        bar={order ? `Order ${order.number}: ${cart.length + takenOff.length === 0 ? 'see it' : 'check and save'}` : maybeSent && !isCut ? 'Check it and send again' : cart.length > 0 ? `Check the order, ${plural(priced.dishes, 'dish', 'dishes')}` : null}
        barClass={aboveTabBar}
        panel={panel}
        clear={order || cart.length === 0 ? null : <ClearOrder asking={clearing} onAsk={clear} onClear={reset} onKeep={() => setClearing(null)} />}
      >
        {refusal && isRefusalOpen ? <ShowChanges changes={{ ...changes, show: showChanges }} message={refusal} news={!isShown ? null : priced.blocked ? refusal : totalNews(refusal, before.totalPaise, totalPaise)} /> : null}
        {/* The same height with and without internet, so nothing moves under someone typing. */}
        {isCut && canCarryOn && !order && !pending ? (
          <CarryOn place={place} className={`${primary} w-full`} />
        ) : (
          <button type="button" className={`${isBehind ? `${quiet} h-12!` : primary} w-full disabled:cursor-not-allowed`} disabled={pending || missing !== null || (isCut && !pending)} onClick={() => send()}>
            <Busy pending={pending}>{order ? (maybeSent ? 'Save again' : 'Save the order') : maybeSent ? 'Send again' : 'Send to kitchen'}</Busy>
          </button>
        )}
        {order ? null : isCut && !pending ? (
          <p className="mt-2 flex min-h-12 items-center text-sm font-semibold">{what}. {canCarryOn ? 'This order comes along.' : 'Keep this page open, and send it once it’s back.'}</p>
        ) : (
          <button type="button" className={`${quiet} mt-2 h-12 w-full disabled:cursor-not-allowed`} disabled={pending || missing !== null} onClick={() => send(true)}>
            {maybeSent ? 'Send again and take payment' : 'Send and take payment'}
          </button>
        )}
        {order ? maybeSent && !isCut ? null : (
          <p className="mt-2 min-h-10 text-sm text-night-soft">{isCut && !pending ? `${what}. Save this once it’s back. For food now, take a new order for the same table.` : missing}</p>
        ) : missing && cart.length > 0 ? (
          <p className="mt-2 text-sm text-night-soft">{missing}</p>
        ) : null}
        {menu.payFirst && !order ? <p className="mt-2 text-sm text-night-soft">Pay first is on, so the kitchen starts once it’s paid.</p> : null}
        <Feedback state={refusal && changes.stage === 'none' ? state : { status: 'idle' }} />
      </OrderDesk>
    </div>
  );
}
