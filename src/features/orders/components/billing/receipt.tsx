import { METHOD_NAMES, type Bill } from '../../bill';
import type { BillPage } from '../../billing-contract';
import { rupees } from '../guest/cart';
import './bill.css';

interface ReceiptProps extends Pick<Bill, 'restaurant' | 'table' | 'orderNumbers' | 'totalPaise'> {
  readonly lines: readonly Bill['lines'][number][];
  /** Null before payment: it has no number and says it isn't a bill. */
  readonly number: number | null;
  readonly at: string;
  readonly timeZone: string;
  readonly subtotalPaise?: number;
  readonly discount?: Bill['discount'];
  readonly payments?: BillPage['payments'];
}

/** A bill as it prints. It carries no tax details (D7), so it is never called a tax invoice. */
export function Receipt({ restaurant, table, orderNumbers, lines, number, at, timeZone, totalPaise, subtotalPaise = totalPaise, discount = null, payments = [] }: ReceiptProps) {
  const when = (time: string): string => new Intl.DateTimeFormat('en-IN', { timeZone, day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' }).format(new Date(time));
  return (
    <article className="bill" aria-label={number === null ? 'Amount to pay' : `Bill ${number}`}>
      <h2>{restaurant.name}</h2>
      {restaurant.address ? <p className="bill-address">{restaurant.address}</p> : null}
      {restaurant.phone ? <p>{restaurant.phone}</p> : null}
      <div className="bill-part">
        <p className="bill-row">
          <strong>{number === null ? 'Amount to pay' : `Bill ${number}`}</strong>
          <span>{table ?? 'Takeaway'}</span>
        </p>
        <p className="bill-small">{when(at)}</p>
        <p className="bill-small">
          {orderNumbers.length === 1 ? 'Order' : 'Orders'} {orderNumbers.join(', ')}
        </p>
      </div>
      <ul className="bill-part">
        {lines.map((line, index) => (
          <li key={index}>
            <p className="bill-row">
              <span>
                {line.quantity} × {line.name}
                {line.size ? ` (${line.size})` : ''}
              </span>
              <span>{rupees(line.paise * line.quantity)}</span>
            </p>
            {line.deal ? (
              <p className="bill-small">
                {line.deal.name}, instead of {rupees(line.deal.menuPaise * line.quantity)}
              </p>
            ) : null}
          </li>
        ))}
      </ul>
      <div className="bill-part">
        {discount ? (
          <>
            <p className="bill-row">
              <span>Dishes</span>
              <span>{rupees(subtotalPaise)}</span>
            </p>
            <p className="bill-row">
              <span>
                Discount{discount.percent === null ? '' : ` ${discount.percent}%`}, {discount.reason}
              </span>
              <span>−{rupees(discount.paise)}</span>
            </p>
          </>
        ) : null}
        <p className="bill-row bill-total">
          <span>Total</span>
          <span>{rupees(totalPaise)}</span>
        </p>
        {payments.map((payment, index) => (
          <p key={index} className="bill-row">
            <span>
              {payment.kind === 'refund' ? 'Given back, ' : 'Paid, '}
              {METHOD_NAMES[payment.method]}
            </span>
            <span>
              {payment.kind === 'refund' ? '−' : ''}
              {rupees(payment.paise)}
            </span>
          </p>
        ))}
      </div>
      {number === null ? <p className="bill-part">This isn’t a bill. You get one when you pay.</p> : restaurant.footer ? <p className="bill-part">{restaurant.footer}</p> : null}
    </article>
  );
}
