import { billRows, type BillSlip, type SlipRow } from '../../print/slip';
import './bill.css';

const classOf = (row: Exclude<SlipRow, { readonly kind: 'rule' }>): string => {
  const size = 'size' in row ? row.size : undefined;
  return [row.kind === 'pair' ? 'bill-row' : '', size === 'small' ? 'bill-small' : '', size === 'large' ? 'bill-total' : '', 'bold' in row && row.bold ? 'font-bold' : ''].filter(Boolean).join(' ');
};

/** A bill on screen and in the browser's own print window: the rows a receipt printer gets (MT-114). */
export function Receipt(bill: BillSlip) {
  const [name, ...rows] = billRows(bill);
  const parts = rows.reduce<readonly (readonly SlipRow[])[]>((all, row) => (row.kind === 'rule' ? [...all, []] : [...all.slice(0, -1), [...(all.at(-1) ?? []), row]]), [[]]);
  return (
    <article className="bill" aria-label={bill.number === null ? 'Amount to pay' : `Bill ${bill.number}`}>
      <h2>{name.kind === 'text' ? name.text : null}</h2>
      {parts.map((part, index) => (
        <div key={index} className={index === 0 ? undefined : 'bill-part'}>
          {part.map((row, at) =>
            row.kind === 'pair' ? (
              <p key={at} className={classOf(row)}>
                <span>{row.left}</span>
                <span>{row.right}</span>
              </p>
            ) : row.kind === 'text' ? (
              <p key={at} className={`bill-text ${classOf(row)}`}>
                {row.text}
              </p>
            ) : null,
          )}
        </div>
      ))}
    </article>
  );
}
