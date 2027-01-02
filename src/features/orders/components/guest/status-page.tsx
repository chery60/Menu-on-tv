'use client';

import { ArrowRight } from 'lucide-react';
import Link from 'next/link';
import { useCallback, useEffect, useState, type CSSProperties } from 'react';
import type { GuestOrder, GuestOrderLine } from '../../contract';
import { isOver } from '../../schema';
import { rupees } from './cart';
import { ring } from './chime';
import { cancelOrder } from './order-api';
import { orderWords, payLine, ranOutLine, waitLine } from './order-copy';
import { Panel } from './panel';
import { Hindi } from './parts';
import { PAY_BY_UPI, PayByUpi } from './pay-by-upi';
import { findOrder, forgetOrder } from './phone-storage';
import { ReadyAlerts, stopNotify } from './ready-alerts';
import { LoadingMenu, Message } from './states';
import { useLiveOrder } from './use-live-order';

const RINGS = 3;
const VIBRATE_MS = [300, 150, 300, 150, 600];
/** The wait is in whole minutes, so it is never far behind. */
const TICK_MS = 5_000;
const PAPER = '#f2f0ea';
const LEAF = '#0f7a40';

/** The guest's page for one order, from the queue to Ready. */
export function StatusPage({ secret }: { readonly secret: string }) {
  const [soundOn, setSoundOn] = useState(false);
  // Silent unless the guest turned sound on.
  const onReady = useCallback(() => {
    ring(RINGS);
    navigator.vibrate?.(VIBRATE_MS);
    window.scrollTo(0, 0);
  }, []);
  const { order, broughtBack, gone, reconnecting, behindMs, show } = useLiveOrder(secret, onReady);

  const words = order ? orderWords(order, broughtBack) : null;
  const ready = words?.tone === 'ready';
  const title = words?.title;
  useEffect(() => {
    if (title) document.title = title;
  }, [title]);
  useEffect(() => {
    // The browser's own bar fills with the page.
    const bar = document.querySelector('meta[name="theme-color"]');
    bar?.setAttribute('content', ready ? LEAF : PAPER);
    return () => bar?.setAttribute('content', PAPER);
  }, [ready]);
  useEffect(() => {
    if (gone) forgetOrder(secret);
  }, [gone, secret]);

  const finished = gone || (order !== null && isOver(order.state));
  useEffect(() => {
    if (finished) stopNotify(secret).catch(() => undefined);
  }, [finished, secret]);

  if (gone) return <Message title="This order link no longer works." line="Ask the staff if you need help." />;
  if (!order || !words) return reconnecting ? <Message title="Your order didn’t load." line="Check your connection. We’ll keep trying." /> : <LoadingMenu />;

  // The card they scanned still orders for the table they left.
  const menuLink = order.moved ? undefined : findOrder(secret)?.link;
  const ranOut = ranOutLine(order);
  return (
    <main className="od-status" data-tone={words.tone}>
      <div className="od-status-fill" aria-hidden="true" />
      <header className="od-status-head">
        <span>{order.restaurant}</span>
        <span>{order.service === 'takeaway' ? 'Take away' : (order.table ?? 'Eat here')}</span>
      </header>
      <div className="od-status-top">
        <p className="od-status-order">Order</p>
        <p className="od-number" style={{ '--digits': String(order.number).length } as CSSProperties}>
          {order.number}
        </p>
        <div role="status" className="od-status-words">
          <h1 className="od-h1">{words.headline}</h1>
          <p>{words.line}</p>
        </div>
        {order.readyAround === undefined ? null : <Wait order={order} broughtBack={broughtBack} behindMs={behindMs} />}
        {order.pickupName ? <p className="od-status-for">For {order.pickupName}</p> : null}
        {reconnecting ? (
          <p className="od-reconnecting" role="status">
            Reconnecting. This may be a little behind.
          </p>
        ) : null}
        {ranOut ? (
          <p className="od-callout" role="status">
            {ranOut}
          </p>
        ) : null}
        <div role="status">{order.moved && order.table ? <p className="od-moved">You’re at {order.table} now. To order more, scan the code on that table.</p> : null}</div>
        {order.refundDue ? (
          <p className="od-callout" role="status">
            You’re due some money back. Show this page at the counter.
          </p>
        ) : null}
        {order.awaitingPayment && order.upi ? <PayByUpi upi={order.upi} totalPaise={order.totalPaise} /> : null}
        {/* The slip is under the fold on most phones. */}
        {!order.awaitingPayment && order.upi ? (
          <a href={`#${PAY_BY_UPI}`} className="od-text-button od-upi-way">
            See how to pay {rupees(order.totalPaise)}
          </a>
        ) : null}
        {words.tone === 'waiting' || words.tone === 'cooking' || words.tone === 'pay' ? <ReadyAlerts secret={secret} pushKey={order.pushKey} soundOn={soundOn} isQuiet={order.upi !== undefined} onSound={setSoundOn} /> : null}
      </div>
      <OrderSlip order={order} />
      <footer className="od-status-foot">
        {order.canCancel ? <CancelOrder secret={secret} onCancelled={show} /> : null}
        {menuLink ? (
          <Link href={`/t/${menuLink}`} className="od-quiet" prefetch={false}>
            {isOver(order.state) ? 'Back to the menu' : 'Order something else'}
            <ArrowRight aria-hidden="true" />
          </Link>
        ) : null}
        {isOver(order.state) ? null : <p>Lost this page? Show order {order.number} at the counter.</p>}
      </footer>
    </main>
  );
}

/** Outside the live words above it: a screen reader isn't told each minute. */
function Wait({ order, broughtBack, behindMs }: { readonly order: GuestOrder; readonly broughtBack: boolean; readonly behindMs: number }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const tick = (): void => setNow(Date.now());
    const timer = setInterval(tick, TICK_MS);
    document.addEventListener('visibilitychange', tick);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', tick);
    };
  }, []);
  const wait = waitLine(order, now + behindMs, broughtBack);
  return wait ? <p className={wait.isLong ? 'od-wait' : 'od-wait od-wait-time'}>{wait.text}</p> : null;
}

const LINE_WORDS: Readonly<Record<GuestOrderLine['state'], string>> = { waiting: 'Waiting', cooking: 'Being made', done: 'Done', unavailable: 'Ran out' };

/** The order as a paper slip; the rule under each dish fills as the kitchen works on it. */
export function OrderSlip({ order }: { readonly order: GuestOrder }) {
  const showProgress = !isOver(order.state) && !order.awaitingPayment;
  const pay = payLine(order);
  return (
    <section className="od-slip od-slip-paper" aria-label="What you ordered">
      <ul>
        {order.lines.map((line, index) => (
          <li key={index} className="od-slip-line" data-state={showProgress || line.state === 'unavailable' ? line.state : undefined}>
            <p className="od-slip-row">
              <span className="od-slip-name">
                <span className="od-slip-count">{line.quantity} ×</span> {line.name}
                {line.size ? <span className="od-size">{line.size}</span> : null}
              </span>
              <span className="od-leader" aria-hidden="true" />
              <span className="od-price">{rupees(line.paise * line.quantity)}</span>
            </p>
            <Hindi text={line.nameHi} />
            {line.deal ? <p className="od-slip-deal">{line.deal}</p> : null}
            {line.note ? <p className="od-slip-note">{line.note}</p> : null}
            {showProgress || line.state === 'unavailable' ? <p className="od-slip-state">{LINE_WORDS[line.state]}</p> : null}
          </li>
        ))}
      </ul>
      <p className="od-total">
        <span>Total{order.paid ? ', paid' : ''}</span>
        <span className="od-price">{rupees(order.totalPaise)}</span>
      </p>
      {pay ? <p className="od-slip-pay">{pay}</p> : null}
      <p className="od-place-tax">Prices include tax.</p>
      {order.upi && !order.awaitingPayment ? <PayByUpi upi={order.upi} totalPaise={order.totalPaise} /> : null}
    </section>
  );
}

function CancelOrder({ secret, onCancelled }: { readonly secret: string; readonly onCancelled: (order: GuestOrder) => void }) {
  const [asking, setAsking] = useState(false);
  const [sending, setSending] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  const cancel = async (): Promise<void> => {
    setSending(true);
    const reply = await cancelOrder(secret);
    setSending(false);
    if ('order' in reply) {
      setAsking(false);
      onCancelled(reply.order);
    } else {
      setMessage(reply.message);
    }
  };

  return (
    <>
      <button
        type="button"
        className="od-quiet"
        onClick={() => {
          setMessage(null);
          setAsking(true);
        }}
      >
        Cancel order
      </button>
      {asking ? (
        <Panel
          title="Cancel this order?"
          onClose={() => setAsking(false)}
          foot={
            <div className="od-panel-actions">
              <button type="button" className="od-quiet" onClick={() => setAsking(false)}>
                Keep it
              </button>
              <button type="button" className="od-primary" onClick={() => void cancel()} disabled={sending}>
                Cancel order
              </button>
            </div>
          }
        >
          <p>The kitchen hasn’t started yet, so you can still cancel.</p>
          {message ? (
            <p className="od-problem" role="alert">
              {message}
            </p>
          ) : null}
        </Panel>
      ) : null}
    </>
  );
}
