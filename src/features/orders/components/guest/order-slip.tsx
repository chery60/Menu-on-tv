'use client';

import { LoaderCircle } from 'lucide-react';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { ORDER_LIMITS } from '../../schema';
import { roomFor, rupees, type PricedLine } from './cart';
import { Hindi, Stepper } from './parts';
import type { Ordering } from './use-ordering';

function NoteEditor({ line, ordering }: { readonly line: PricedLine; readonly ordering: Ordering }) {
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState(line.note);
  const save = (): void => {
    setEditing(false);
    if (text.trim() !== line.note) ordering.setNote(line.key, text);
  };
  if (!editing) {
    return (
      <button type="button" className="od-text-button" onClick={() => setEditing(true)} aria-label={`${line.note ? 'Change note' : 'Add a note'} for ${line.name}`}>
        {line.note ? 'Change note' : 'Add a note'}
      </button>
    );
  }
  return (
    <form
      className="od-note-form"
      onSubmit={(event) => {
        event.preventDefault();
        save();
      }}
    >
      <input type="text" value={text} onChange={(event) => setText(event.target.value)} onBlur={save} maxLength={ORDER_LIMITS.note} placeholder="Less spicy" aria-label={`Note for ${line.name}`} autoComplete="off" enterKeyHint="done" autoFocus />
    </form>
  );
}

const PROBLEM_WORDS = { 'sold-out': 'just sold out.', gone: 'isn’t on the menu now.' } as const;

function SlipLine({ line, ordering }: { readonly line: PricedLine; readonly ordering: Ordering }) {
  const refused = ordering.problem?.kind === 'dish' && ordering.problem.itemId === line.itemId ? ordering.problem.message : null;
  const problem = line.problem ? `${line.name} ${PROBLEM_WORDS[line.problem]}` : refused;
  return (
    <li className={`od-slip-line ${problem ? 'has-problem' : ''}`}>
      <p className="od-slip-row">
        <span className="od-slip-name">
          {line.name}
          {line.size ? <span className="od-size">{line.size}</span> : null}
        </span>
        <span className="od-leader" aria-hidden="true" />
        <span className="od-price">{problem ? '' : rupees(line.totalPaise)}</span>
      </p>
      {line.deals.length > 0 ? (
        <p className="od-slip-deal">
          {line.deals.join(', ')}, instead of {rupees(line.paise * line.quantity)}
        </p>
      ) : null}
      {line.dish ? <Hindi text={line.dish.nameHi} /> : null}
      {line.note ? <p className="od-slip-note">{line.note}</p> : null}
      {problem ? (
        <p className="od-problem" role="alert">
          <span>{problem}</span>
          <button type="button" className="od-quiet" onClick={() => ordering.setQuantity(line.key, 0)} aria-label={`Remove ${line.name}`}>
            Remove
          </button>
        </p>
      ) : (
        <div className="od-slip-tools">
          <Stepper
            name={line.name}
            quantity={line.quantity}
            canAdd={roomFor(ordering.cart, line.itemId) > 0}
            onLess={() => ordering.setQuantity(line.key, line.quantity - 1)}
            onMore={() => ordering.setQuantity(line.key, line.quantity + 1)}
          />
          <NoteEditor key={line.key} line={line} ordering={ordering} />
        </div>
      )}
    </li>
  );
}

/** The order as a paper slip: what, how many, and what it costs. `where` is how it will be served. */
export function SlipLines({ ordering, where }: { readonly ordering: Ordering; readonly where?: ReactNode }) {
  const { priced, service } = ordering;
  return (
    <div className="od-slip" inert={ordering.sending}>
      {where}
      {priced.lines.length === 0 ? (
        <p className="od-slip-empty">Nothing here yet. Add a dish from the menu.</p>
      ) : (
        <ul>
          {priced.lines.map((line) => (
            <SlipLine key={line.key} line={line} ordering={ordering} />
          ))}
        </ul>
      )}
      {priced.lines.length > 0 && service === 'takeaway' ? (
        <label className="od-field">
          <span>
            Name for pickup <small>(optional)</small>
          </span>
          <input type="text" value={ordering.pickupName} onChange={(event) => ordering.setPickupName(event.target.value)} maxLength={ORDER_LIMITS.pickupName} autoComplete="off" autoCapitalize="words" enterKeyHint="done" />
        </label>
      ) : null}
    </div>
  );
}

/** The total, whatever stands in the way, and the one button. */
export function PlaceOrder({ ordering }: { readonly ordering: Ordering }) {
  const { menu, priced, problem, sending, totalPaise } = ordering;
  const notice = useRef<HTMLParagraphElement>(null);
  const message = problem && problem.kind !== 'dish' ? problem.message : null;
  useEffect(() => {
    if (message) notice.current?.scrollIntoView({ block: 'nearest' });
  }, [message]);

  if (!menu.ordering.open) {
    return (
      <p className="od-note" role="status">
        {menu.ordering.message}
      </p>
    );
  }
  const blocked = priced.blocked || problem?.kind === 'dish';
  return (
    <div className="od-place">
      {message ? (
        <p ref={notice} className="od-problem" role="alert">
          {message}
        </p>
      ) : null}
      {menu.ordering.ahead && !blocked ? <p className="od-place-hint">About {menu.ordering.ahead} orders are ahead of yours.</p> : null}
      {menu.payFirst && !blocked ? <p className="od-place-hint">Pay at the counter after you order. The kitchen starts once it’s paid.</p> : null}
      <p className="od-total">
        <span>Total</span>
        <span className="od-price">{rupees(totalPaise)}</span>
      </p>
      {blocked ? (
        <button type="button" className="od-primary" onClick={ordering.removeProblems}>
          Remove what we can’t make
        </button>
      ) : (
        <button type="button" className="od-primary" onClick={ordering.place} disabled={priced.lines.length === 0} aria-busy={sending}>
          {sending ? <LoaderCircle className="od-spin" aria-hidden="true" /> : null}
          {sending ? 'Sending to the kitchen' : problem?.kind === 'total' ? `Place order for ${rupees(totalPaise)}` : 'Place order'}
        </button>
      )}
      <p className="od-place-tax">Prices include tax.</p>
    </div>
  );
}
