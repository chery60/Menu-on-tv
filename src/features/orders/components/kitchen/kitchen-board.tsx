'use client';

import { AlertTriangle, LoaderCircle, Printer, Undo2, Volume2, VolumeX } from 'lucide-react';
import Link from 'next/link';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { BoardTicket, BoardTotal, KitchenBoard } from '../../contract';
import type { KitchenMove } from '../../schema';
import { EMPTY_LAYOUT, settle } from './board-view';
import { PrinterSetup } from '../printing/printer-setup';
import { KitchenDialog, ProblemDialog, ShelfDialog, type Act, type Shelf } from './dialogs';
import './kitchen.css';
import { Ticket, type Place } from './ticket';
import type { Kitchen } from './use-kitchen';
import { useTicketPrinter } from './use-ticket-printer';

/** The list waits this long after a finger lifts before it moves. */
const HOLD_MS = 700;
/** A tap this soon on a ticket that just moved was aimed at what was there before, so it is dropped. */
const SHIFT_GUARD_MS = 350;
/** A second tap this soon on the same ticket is a bounce, not a decision. */
const BOUNCE_MS = 600;
const CLOCK_TICK_MS = 5_000;
/** A cooking column needs this much width, in rem. */
const COLUMN_REM = 21;

/** True from a finger landing until a moment after it lifts. */
function useHeld(): boolean {
  const [held, setHeld] = useState(false);
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const press = (): void => {
      clearTimeout(timer);
      setHeld(true);
    };
    const release = (): void => {
      clearTimeout(timer);
      timer = setTimeout(() => setHeld(false), HOLD_MS);
    };
    window.addEventListener('pointerdown', press, true);
    window.addEventListener('pointerup', release, true);
    window.addEventListener('pointercancel', release, true);
    return () => {
      clearTimeout(timer);
      window.removeEventListener('pointerdown', press, true);
      window.removeEventListener('pointerup', release, true);
      window.removeEventListener('pointercancel', release, true);
    };
  }, []);
  return held;
}

/** This device's clock, corrected to the server's. */
function useNow(offset: number): number {
  const [time, setTime] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setTime(Date.now()), CLOCK_TICK_MS);
    return () => clearInterval(timer);
  }, []);
  return time + offset;
}

function useColumns(): { readonly ref: (element: HTMLElement | null) => (() => void) | undefined; readonly count: number } {
  const [count, setCount] = useState(1);
  const ref = useCallback((element: HTMLElement | null) => {
    if (!element) return undefined;
    const observer = new ResizeObserver(([entry]) => {
      const rem = Number.parseFloat(getComputedStyle(document.documentElement).fontSize);
      setCount(Math.max(1, Math.floor(entry.contentRect.width / (COLUMN_REM * rem))));
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  return { ref, count };
}

function Totals({ board, onStart }: { readonly board: KitchenBoard; readonly onStart: (total: BoardTotal, portions: number) => void }) {
  const lines = board.tickets.flatMap((ticket) => ticket.lines);
  return (
    <section className="kds-totals" aria-label="Still to make">
      {board.totals.length > 0 ? <h2>To make</h2> : null}
      <ul>
        {board.totals.map((total) => {
          const portions = lines.filter((line) => total.waitingLineIds.includes(line.id)).reduce((sum, line) => sum + line.quantity, 0);
          return (
            <li key={total.key}>
              <span className="kds-total-count">{total.quantity}</span>
              <span className="kds-total-name">
                {total.name}
                {total.size ? <span className="kds-size">{total.size}</span> : null}
              </span>
              {total.waitingLineIds.length > 1 ? (
                <button type="button" className="kds-button is-plain" onClick={() => onStart(total, portions)} aria-label={`Start ${portions} ${total.name} together`}>
                  Start {portions} together
                </button>
              ) : null}
            </li>
          );
        })}
      </ul>
    </section>
  );
}

/** What the display has to say sits over the totals, so no message ever pushes a ticket out of place. */
function Message({ kitchen }: { readonly kitchen: Kitchen }) {
  if (kitchen.reconnecting) {
    return (
      <p className="kds-message is-alert" role="alert">
        <LoaderCircle className="kds-spin" aria-hidden="true" />
        Reconnecting. New orders won’t show until the internet is back.
      </p>
    );
  }
  if (kitchen.problem) {
    return (
      <p className="kds-message is-alert" role="alert">
        <AlertTriangle aria-hidden="true" />
        {kitchen.problem}
      </p>
    );
  }
  if (!kitchen.soundOn) {
    return (
      <button type="button" className="kds-message is-sound" onClick={kitchen.turnSoundOn}>
        <VolumeX aria-hidden="true" />
        Sound is off. Tap anywhere to hear new orders.
      </button>
    );
  }
  return null;
}

/** The kitchen display: what to make next on the left, what is on now beside it, and how many of each along the foot. */
export function KitchenBoardView({ kitchen, board, fromOrders = false }: { readonly kitchen: Kitchen; readonly board: KitchenBoard; /** Opened by the owner on their own device, so there is somewhere to go back to. */ readonly fromOrders?: boolean }) {
  const { leaving, act, undo, lastTap } = kitchen;
  const held = useHeld();
  const now = useNow(kitchen.clockOffset);
  const { ref: cookingRef, count: columnCount } = useColumns();
  const [open, setOpen] = useState<{ readonly kind: 'problem'; readonly ticketId: string } | { readonly kind: 'shelf'; readonly shelf: Shelf } | { readonly kind: 'printer' } | null>(null);
  const { stuck, tryAgain, putAside } = useTicketPrinter(board);
  const [placed, setPlaced] = useState({ board: null as KitchenBoard | null, leaving, columnCount, layout: EMPTY_LAYOUT });
  // Tickets move only between touches: while a finger is down, the places stay and only what's on each ticket changes.
  if (!held && (placed.board !== board || placed.leaving !== leaving || placed.columnCount !== columnCount)) {
    setPlaced({ board, leaving, columnCount, layout: settle(placed.layout, board, columnCount, leaving.map((entry) => entry.ticket)) });
  }
  const { layout } = placed;

  const guardRef = useRef<{ readonly ids: readonly string[]; readonly until: number }>({ ids: [], until: 0 });
  const lastRef = useRef({ key: '', at: 0 });
  const { moved } = layout;
  useLayoutEffect(() => {
    if (moved.length > 0) guardRef.current = { ids: moved, until: performance.now() + SHIFT_GUARD_MS };
  }, [moved]);

  const allowed = useCallback((key: string): boolean => {
    const at = performance.now();
    const { ids, until } = guardRef.current;
    if ((at < until && ids.includes(key)) || (lastRef.current.key === key && at - lastRef.current.at < BOUNCE_MS)) return false;
    lastRef.current = { key, at };
    return true;
  }, []);
  const tryAct: Act = (key, move, text) => {
    if (!allowed(key)) return false;
    act(move, text);
    return true;
  };

  const byId = useMemo(() => new Map(board.tickets.map((ticket) => [ticket.id, ticket])), [board]);
  const nameStation = board.stations.length > 1;
  const onMove = (ticket: BoardTicket, move: KitchenMove, text: string): void => void tryAct(ticket.id, move, text);
  const onMore = (ticket: BoardTicket): void => {
    if (allowed(ticket.id)) setOpen({ kind: 'problem', ticketId: ticket.id });
  };

  const show = (id: string, place: Place) => {
    const gone = leaving.find((entry) => entry.ticket.id === id && !byId.has(id));
    const ticket = byId.get(id) ?? (gone?.undone ? gone.before : gone?.ticket) ?? layout.tickets[id];
    if (!ticket) return null;
    const settled = gone && !gone.undone ? 'finished' : place !== 'cooking' && ticket.cooking ? 'started' : byId.has(id) || gone ? undefined : 'finished';
    return (
      <Ticket
        key={id}
        ticket={ticket}
        board={board}
        now={now}
        place={place}
        settled={settled}
        nameStation={nameStation}
        onMove={onMove}
        onUndo={gone ? () => allowed(id) && undo(gone.moves) : undefined}
        onMore={onMore}
      />
    );
  };

  const [next, ...then] = layout.waiting;
  const cookingCount = board.tickets.filter((ticket) => ticket.cooking).length;
  const made = [...board.ready, ...board.recent];
  const quiet = layout.waiting.length === 0 && layout.columns.every((column) => column.length === 0);
  const problem = open?.kind === 'problem' ? byId.get(open.ticketId) : undefined;
  const shelves: readonly { readonly shelf: Shelf; readonly label: string; readonly count: number }[] = [
    { shelf: 'ready', label: 'Ready', count: board.ready.length },
    { shelf: 'unpaid', label: 'To pay', count: board.awaitingPayment.length },
    { shelf: 'finished', label: 'Finished', count: 0 },
  ];

  return (
    <main className="kds">
      <div>
        <header className="kds-bar">
          <div className="kds-title">
            <h1>{board.display}</h1>
            <p>
              {kitchen.soundOn ? <Volume2 aria-label="Sound on" /> : <VolumeX aria-label="Sound off" />}
              {new Intl.DateTimeFormat('en-IN', { hour: 'numeric', minute: '2-digit' }).format(now)}
            </p>
          </div>
          <div className="kds-undo" aria-live="polite">
            {lastTap ? (
              <>
                <p>{lastTap.text}</p>
                {lastTap.moves.length > 0 ? (
                  <button type="button" className="kds-button is-light" onClick={() => allowed('undo') && undo(lastTap.moves)}>
                    <Undo2 aria-hidden="true" />
                    Undo
                  </button>
                ) : null}
              </>
            ) : null}
          </div>
          <nav className="kds-shelves" aria-label="Orders off the board">
            {shelves
              .filter(({ shelf, count }) => shelf !== 'unpaid' || count > 0)
              .map(({ shelf, label, count }) => (
                <button key={shelf} type="button" className={`kds-shelf ${count > 0 ? 'has-some' : ''}`} onClick={() => setOpen({ kind: 'shelf', shelf })}>
                  {label}
                  {count > 0 ? <strong>{count}</strong> : null}
                </button>
              ))}
            <button type="button" className="kds-shelf" onClick={() => setOpen({ kind: 'printer' })}>
              <Printer aria-hidden="true" />
              Printer
            </button>
          </nav>
        </header>
        {stuck ? (
          <div className="kds-stuck" role="alert">
            <p>
              <strong>
                Not printed: {stuck.orders.length === 1 ? 'order' : 'orders'} {stuck.orders.join(', ')}.
              </strong>{' '}
              {stuck.why}
            </p>
            <button type="button" className="kds-button is-plain" onClick={putAside}>
              Leave it
            </button>
            <button type="button" className="kds-button is-start" onClick={tryAgain}>
              Try again
            </button>
          </div>
        ) : null}
      </div>

      {quiet ? (
        <div className="kds-quiet">
          <p>No orders to make.</p>
          <p>{fromOrders && made.length > 0 && made.every((order) => order.test) ? 'Your test order is done. Guests’ orders arrive the same way, with a chime. Keep this page open and on screen.' : 'New orders show here with a chime. Keep this page open and on screen.'}</p>
          {fromOrders ? (
            <Link href="/studio/orders" replace className="kds-button is-light">
              Go back to Orders
            </Link>
          ) : null}
        </div>
      ) : (
        <div className="kds-rail">
          <section className="kds-next" aria-label="Make next">
            {next ? show(next, 'next') : <p className="kds-none">Nothing left to start.</p>}
            {then.length > 0 ? (
              <>
                <h2>
                  Then <span>{then.length}</span>
                </h2>
                {then.map((id) => show(id, 'then'))}
              </>
            ) : null}
          </section>
          <section className="kds-cooking" aria-label="Cooking now">
            <h2>
              Cooking now <span>{cookingCount}</span>
            </h2>
            <div className="kds-columns" ref={cookingRef}>
              {layout.columns.map((column, index) => (
                <div key={index}>{column.map((id) => show(id, 'cooking'))}</div>
              ))}
            </div>
            {layout.columns.every((column) => column.length === 0) ? <p className="kds-none">Tap Start on a ticket and it moves here.</p> : null}
          </section>
        </div>
      )}

      <footer className="kds-foot">
        <Totals board={board} onStart={(total, portions) => tryAct(total.key, { type: 'start', lineIds: [...total.waitingLineIds] }, `${portions} ${total.name} started.`)} />
        <Message kitchen={kitchen} />
      </footer>

      {problem ? <ProblemDialog key={problem.id} ticket={problem} onAct={tryAct} onClose={() => setOpen(null)} /> : null}
      {open?.kind === 'printer' ? (
        <KitchenDialog title="Printer" onClose={() => setOpen(null)}>
          <PrinterSetup kitchen buttons={{ primary: 'kds-button is-start', quiet: 'kds-button is-plain', on: 'is-on', note: 'kds-ask' }} />
        </KitchenDialog>
      ) : null}
      {open?.kind === 'shelf' ? (
        <ShelfDialog
          key={open.shelf}
          shelf={open.shelf}
          orders={open.shelf === 'ready' ? board.ready : open.shelf === 'unpaid' ? board.awaitingPayment : board.recent}
          now={now}
          onAct={tryAct}
          onClose={() => setOpen(null)}
        />
      ) : null}
    </main>
  );
}
