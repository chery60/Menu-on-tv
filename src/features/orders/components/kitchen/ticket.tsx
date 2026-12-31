import { AlertTriangle, ArrowUp, Check, Clock, Undo2 } from 'lucide-react';
import type { BoardLine, BoardTicket, KitchenBoard } from '../../contract';
import { sameDishTogether } from '../../same-dish';
import type { KitchenMove } from '../../schema';
import { orderName } from '../order-name';
import { heldUntil, minutesLate, agoText, openLines, reasonText, where } from './board-view';

export type Place = 'next' | 'then' | 'cooking';

/** More dishes than this and the next ticket drops to the size of the others, so it still fits. */
const BIG_LINES = 3;

interface TicketProps {
  readonly ticket: BoardTicket;
  readonly board: KitchenBoard;
  readonly now: number;
  readonly place: Place;
  /** Just started or just finished: shown as done with, where it was, while it leaves. */
  readonly settled?: 'started' | 'finished';
  /** Several stations on this display, so each ticket says whose it is. */
  readonly nameStation: boolean;
  readonly onMove: (ticket: BoardTicket, move: KitchenMove, text: string) => void;
  readonly onUndo?: () => void;
  readonly onMore: (ticket: BoardTicket) => void;
}

/** FSSAI's marks: a green circle, or a brown triangle, always on white. */
export function KitchenDiet({ diet }: { readonly diet: 'veg' | 'nonveg' }) {
  return (
    <span className={`kds-diet kds-diet-${diet}`} role="img" aria-label={diet === 'veg' ? 'Veg' : 'Non-veg'}>
      <span />
    </span>
  );
}

type DishRow = BoardLine & { readonly lineIds: readonly string[] };

/** What one tap on a dish does next. */
function nextStep(line: DishRow, number: number): { readonly word: string; readonly move: KitchenMove; readonly text: string } {
  const lineIds = [...line.lineIds];
  if (line.state === 'waiting') return { word: 'Start', move: { type: 'start', lineIds }, text: `Order ${number}: ${line.name} started.` };
  if (line.state === 'cooking') return { word: 'Done', move: { type: 'done', lineIds }, text: `Order ${number}: ${line.name} done.` };
  return { word: 'Undo', move: { type: 'undo', lineIds }, text: `Order ${number}: ${line.name} is back.` };
}

function Dish({ line, ticket, alone, settled, onMove }: { readonly line: DishRow; readonly ticket: BoardTicket; readonly alone: boolean } & Pick<TicketProps, 'settled' | 'onMove'>) {
  const off = line.state === 'unavailable';
  const step = nextStep(line, ticket.number);
  // One dish on the ticket: the ticket's own button does it.
  const plain = alone || off || settled !== undefined;
  return (
    <li className={`kds-dish is-${line.state}`}>
      <span className="kds-quantity">{line.quantity}</span>
      <span className="kds-dish-text">
        <span className="kds-dish-name">
          <KitchenDiet diet={line.diet} />
          <span>
            {line.name}
            {line.size ? <span className="kds-size">{line.size}</span> : null}
          </span>
        </span>
        {line.nameHi ? (
          <span className="kds-hindi" lang="hi">
            {line.nameHi}
          </span>
        ) : null}
        {off ? <span className="kds-tag">Ran out</span> : null}
      </span>
      {plain ? (
        line.state === 'done' ? <Check className="kds-tick" aria-label="Done" /> : null
      ) : (
        <button type="button" className={`kds-step is-${line.state}`} onClick={() => onMove(ticket, step.move, step.text)} aria-label={`${step.word}: ${line.name}, order ${ticket.number}`}>
          {line.state === 'done' ? <Check aria-hidden="true" /> : null}
          {step.word}
        </button>
      )}
      {line.note ? (
        <p className="kds-note">
          <AlertTriangle aria-hidden="true" />
          <span>
            <span className="sr-only">Note: </span>
            {line.note}
          </span>
        </p>
      ) : null}
    </li>
  );
}

/** One order's dishes at one station: a paper ticket on the rail. */
export function Ticket({ ticket, board, now, place, settled, nameStation, onMove, onUndo, onMore }: TicketProps) {
  const late = settled ? 0 : minutesLate(ticket, now);
  const held = heldUntil(ticket, now) !== null;
  const reason = place === 'cooking' ? null : reasonText(ticket, board, now);
  const lineIds = openLines(ticket).map((line) => line.id);
  const dishes = sameDishTogether(ticket.lines);
  const alone = dishes.length === 1;
  const big = place === 'next' && dishes.length <= BIG_LINES;
  const className = ['kds-ticket', `is-${place}`, big ? 'is-big' : '', held ? 'is-held' : '', late > 0 ? 'is-late' : '', settled ? 'is-settled' : ''].filter(Boolean).join(' ');
  return (
    <article className={className} aria-label={`${orderName(ticket)}, ${where(ticket)}`}>
      {place === 'next' ? <p className="kds-band">{settled ? 'Started' : held ? 'Next, but wait' : 'Make this next'}</p> : null}
      <header className="kds-ticket-head">
        <span className="kds-number">
          {ticket.number}
          {ticket.ref ? <span className="kds-ref">{ticket.ref}</span> : null}
        </span>
        <span className="kds-where">
          <strong>{where(ticket)}</strong>
          {ticket.firstTable ? <span className="kds-was">Was {ticket.firstTable}</span> : null}
          {ticket.pickupName ? <span>{ticket.pickupName}</span> : null}
        </span>
        <span className="kds-age">
          {late > 0 ? (
            <strong className="kds-late">
              <Clock aria-hidden="true" />
              Late {late} min
            </strong>
          ) : null}
          <span>{agoText(ticket.queuedAt, now)}</span>
        </span>
      </header>
      {reason || nameStation || ticket.covering || ticket.test ? (
        <p className="kds-tags">
          {reason ? (
            <span className="kds-reason">
              {held ? <Clock aria-hidden="true" /> : <ArrowUp aria-hidden="true" />}
              {reason}
            </span>
          ) : null}
          {ticket.covering ? <span className="kds-tag is-solid">For {ticket.station}, its display is off</span> : nameStation ? <span className="kds-tag">{ticket.station}</span> : null}
          {ticket.test ? <span className="kds-tag">Test order</span> : null}
        </p>
      ) : null}
      <ul className="kds-dishes">
        {dishes.map((line) => (
          <Dish key={line.id} line={line} ticket={ticket} alone={alone} settled={settled} onMove={onMove} />
        ))}
      </ul>
      {ticket.waitingOn.length > 0 && !settled ? <p className="kds-also">The rest is at {ticket.waitingOn.join(' and ')}</p> : null}
      <footer className="kds-ticket-foot">
        {settled === 'finished' ? (
          <button type="button" className="kds-button is-plain" onClick={onUndo}>
            <Undo2 aria-hidden="true" />
            Done. Undo
          </button>
        ) : settled === 'started' ? (
          <span className="kds-button is-plain">
            <Check aria-hidden="true" />
            Started
          </span>
        ) : place === 'cooking' ? (
          <button type="button" className="kds-button is-done" onClick={() => onMove(ticket, { type: 'done', lineIds }, `Order ${ticket.number} done.`)} aria-label={`Done: order ${ticket.number}`}>
            <Check aria-hidden="true" />
            {alone ? 'Done' : 'All done'}
          </button>
        ) : (
          <button type="button" className={`kds-button ${place === 'next' && !held ? 'is-start' : 'is-plain'}`} onClick={() => onMove(ticket, { type: 'start', lineIds }, `Order ${ticket.number} started.`)} aria-label={`Start order ${ticket.number}`}>
            {held ? 'Start anyway' : 'Start'}
          </button>
        )}
        {settled ? null : (
          <button type="button" className="kds-button is-more" onClick={() => onMore(ticket)} aria-label={`Problem with order ${ticket.number}`}>
            Problem
          </button>
        )}
      </footer>
    </article>
  );
}
