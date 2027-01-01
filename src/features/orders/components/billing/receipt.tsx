import { billRows, type BillSlip, type SlipRow } from '../../print/slip';
import { QrCode } from './qr-code';
import './bill.css';

function Row({ row }: { readonly row: Exclude<SlipRow, { readonly kind: 'rule' }> }) {
  if (row.kind === 'note') return <p className="bill-note">{row.text}</p>;
  if (row.kind === 'dish') {
    return (
      <p className="bill-dish">
        <span>{row.quantity}</span>
        <span>
          {row.name}
          {row.under ? <span className="bill-under">{row.under}</span> : null}
        </span>
      </p>
    );
  }
  const className = [row.kind === 'pair' ? 'bill-row' : 'bill-text', row.size === 'small' ? 'bill-small' : '', row.size === 'large' ? 'bill-total' : '', row.size === 'huge' ? 'bill-huge' : '', row.bold ? 'font-bold' : ''].filter(Boolean).join(' ');
  if (row.kind === 'text' && row.qr) {
    return (
      <div className="bill-scan">
        <p className={className}>{row.text}</p>
        <QrCode text={row.qr} label={`QR code. ${row.text}`} />
      </div>
    );
  }
  if (row.kind === 'text') return <p className={className}>{row.text}</p>;
  return (
    <p className={className}>
      <span>{row.left}</span>
      <span>{row.right}</span>
    </p>
  );
}

/** A slip on screen and in the browser's own print window: the rows a receipt printer gets (MT-114). */
export function Slip({ rows, name }: { readonly rows: readonly SlipRow[]; readonly name: string }) {
  const parts = rows.reduce<readonly (readonly Exclude<SlipRow, { readonly kind: 'rule' }>[])[]>((all, row) => (row.kind === 'rule' ? [...all, []] : [...all.slice(0, -1), [...(all.at(-1) ?? []), row]]), [[]]);
  return (
    <article className="bill" aria-label={name}>
      {parts.map((part, index) => (
        <div key={index} className={index === 0 ? undefined : 'bill-part'}>
          {part.map((row, at) => (index === 0 && at === 0 && row.kind === 'text' && row.size === 'large' ? <h2 key={at}>{row.text}</h2> : <Row key={at} row={row} />))}
        </div>
      ))}
    </article>
  );
}

const nameOf = ({ number, slip }: BillSlip): string => (number !== null ? `Bill ${number}` : slip ? `Paid, slip ${slip}` : 'Amount to pay');

/** A bill, or the amount to pay. */
export function Receipt(bill: BillSlip) {
  return <Slip rows={billRows(bill)} name={nameOf(bill)} />;
}
