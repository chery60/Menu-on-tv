import { METHOD_NAMES } from '../../bill';
import type { BillPage } from '../../billing-contract';
import type { DoneBy } from '../../done-by';
import type { OrderWho } from '../../setup-contract';
import { rupees } from '../guest/cart';

/** Who did it, in words, for owners and managers only (MT-118). */

export interface Done {
  /** "Took ₹305, cash" */
  readonly what: string;
  readonly by: string;
  /** "4:12 pm", where a time was kept. */
  readonly at?: string;
}

const nameIn = ({ name }: { readonly name: string | null }): string => name ?? 'someone who has left';

/** Said quietly after the name. Someone picked in a cut has a reason to be unconfirmed, so that is said instead. */
function doubtOf({ id, isPicked, sentBy, noted }: Extract<DoneBy, { kind: 'person' }>): string {
  if (!isPicked && !sentBy) return '';
  const why = isPicked ? ', picked without a PIN' : ', not confirmed';
  if (noted) return `${why}. We noted ${nameIn(noted)}.`;
  return !isPicked && sentBy && sentBy.id !== id ? `${why}, sent by ${nameIn(sentBy)}` : why;
}

/** "Ravi, 4:12 pm". After a whole sentence the time stands by itself. */
export const withTime = (by: string, at: string): string => `${by}${by.endsWith('.') ? '' : ','} ${at}`;

/** Null is from before names were recorded. Someone with no name from that day, and none now, has left. */
export function byText(by: DoneBy | null): string {
  if (by === null) return 'Not recorded';
  switch (by.kind) {
    case 'person':
      return `${by.name ?? 'Someone who has left'}${doubtOf(by)}`;
    case 'display':
      return `Kitchen display, ${by.name}`;
    case 'guest':
      return 'The guest';
    case 'clock':
      return 'Closed by the clock';
  }
}

/** The discount first, then the money in the order it moved. */
export function billDone({ bill, payments, timeZone, who }: BillPage): readonly Done[] {
  if (!who) return [];
  const time = new Intl.DateTimeFormat('en-IN', { timeZone, hour: 'numeric', minute: '2-digit' });
  return [
    ...(bill.discount && who.discount !== undefined ? [{ what: `Gave ${rupees(bill.discount.paise)} off`, by: byText(who.discount) }] : []),
    ...payments.map(({ kind, method, paise, at }, index) => ({ what: `${kind === 'refund' ? 'Gave back' : 'Took'} ${rupees(paise)}, ${METHOD_NAMES[method] === 'UPI' ? 'UPI' : METHOD_NAMES[method].toLowerCase()}`, by: byText(who.payments[index] ?? null), at: time.format(new Date(at)) })),
    // Made without internet, and held until someone who may said yes.
    ...(who.allowed === undefined ? [] : [{ what: `Allowed by ${byText(who.allowed)}`, by: 'It was made without internet and needed an owner’s or a manager’s yes' }]),
  ];
}

/** What isn't there didn't happen. */
export function orderDone({ placedBy, allowed, paidBy, dishesOff, cancelledBy, refundedBy }: OrderWho): readonly Done[] {
  const steps: readonly (readonly [string, DoneBy | null | undefined])[] = [
    ['Took the order', placedBy],
    // From a counter that had been stopped: someone who may said yes.
    ['Allowed it', allowed],
    ...dishesOff.map(({ text, by }) => [`Took off ${text}`, by] as const),
    ['Took the payment', paidBy],
    [cancelledBy?.kind === 'clock' ? 'Not finished in 6 hours' : 'Cancelled it', cancelledBy],
    ['Gave money back', refundedBy],
  ];
  return steps.flatMap(([what, by]) => (by === undefined ? [] : [{ what, by: byText(by) }]));
}
