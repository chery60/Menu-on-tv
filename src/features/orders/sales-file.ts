import 'server-only';
import type { Restaurant } from '@/features/accounts/schema';
import { timeReader } from '@/lib/local-date';
import { PAY_METHODS, type PayMethod } from './bill';
import { dishText } from './components/order-name';
import { withSlip, type MovedPayment, type SoldBill } from './orders-repository';
import { getOrdersRepository } from './orders-store';
import { readAsked, type SalesAsked } from './sales-report';

/** The sales of a period as a CSV for a spreadsheet (MT-117): a row for each bill and each refund, so its money columns add up to the page. */

/** The ordering day, so rows add up to the page, then the date and time the money really moved: a bill paid at 1 am is in the day before. */
const COLUMNS = ['Day', 'Paid at', 'Bill number', 'Type', 'Table', 'Order numbers', 'Dishes', 'Dishes total', 'Discount', 'Billed', 'Cash', 'UPI', 'Card', 'Slip'] as const;

/** Excel reads UTF-8, so ₹ and Hindi, only when a file starts with this. */
const BYTE_ORDER_MARK = '\uFEFF';

/** What a spreadsheet may run: some skip spaces first, and some read the full-width signs as the plain ones. */
const LIKE_A_FORMULA = /^(?:\s*[=+\-@＝＋－＠]|[\t\r\n])/;

/** A cell as text, whatever a dish or a table is called. */
const text = (value: string): string => `"${(LIKE_A_FORMULA.test(value) ? `'${value}` : value).replaceAll('"', '""')}"`;
const rupees = (paise: number): string => String(paise / 100);

interface Row {
  readonly at: string;
  readonly cells: readonly string[];
}

export async function salesFile(restaurant: Restaurant, asked: SalesAsked, now: Date): Promise<{ readonly name: string; readonly content: string }> {
  const { timeZone } = restaurant.outlets[0];
  const { by, from, to } = readAsked(asked, now, timeZone);
  const orders = getOrdersRepository();
  const { bills, payments } = await orders.sales(restaurant.id, { from, to, paymentsFrom: from });
  const refunds = payments.filter((payment) => payment.kind === 'refund');
  const known = new Set(bills.map((bill) => bill.id));
  const earlier = await orders.billsById(restaurant.id, [...new Set(refunds.map((refund) => refund.billId))].filter((id) => !known.has(id)));
  // A refund can be for a bill from long before.
  const oldest = earlier.reduce((day, bill) => (bill.businessDay < day ? bill.businessDay : day), from);
  const slips = await orders.slips(restaurant.id, oldest, to);
  const billOf = new Map([...bills, ...earlier].map((bill) => [bill.id, withSlip(bill, slips)]));
  const paidFor = Map.groupBy(payments.filter((payment) => payment.kind === 'payment'), (payment) => payment.billId);
  const timeOf = timeReader(timeZone);

  const start = (day: string, at: string, { number, table, orderNumbers }: SoldBill, type: string): readonly string[] => [day, timeOf(new Date(at)), String(number), type, text(table ?? ''), text(orderNumbers.join('; '))];
  const billRow = (bill: SoldBill): Row => ({
    at: bill.createdAt,
    cells: [...start(bill.businessDay, bill.createdAt, bill, 'Bill'), text(bill.lines.map(dishText).join('; ')), rupees(bill.subtotalPaise), rupees(bill.discount?.paise ?? 0), rupees(bill.totalPaise), ...byMethod(paidFor.get(bill.id) ?? [], 1), text(bill.slip ?? '')],
  });
  const refundRow = (refund: MovedPayment): Row => {
    const bill = billOf.get(refund.billId);
    if (!bill) throw new Error('A refund has no bill.');
    return { at: refund.at, cells: [...start(refund.businessDay, refund.at, bill, 'Refund'), '', '', '', '', ...byMethod([refund], -1), text(bill.slip ?? '')] };
  };

  const rows = [...bills.map((bill) => billRow(billOf.get(bill.id) ?? bill)), ...refunds.map(refundRow)].sort((a, b) => a.at.localeCompare(b.at));
  return { name: `sales-${by}-${from}.csv`, content: `${BYTE_ORDER_MARK}${[COLUMNS, ...rows.map((row) => row.cells)].map((cells) => `${cells.join(',')}\r\n`).join('')}` };
}

const byMethod = (payments: readonly MovedPayment[], sign: 1 | -1): readonly string[] => PAY_METHODS.map((method: PayMethod) => rupees(payments.filter((payment) => payment.method === method).reduce((sum, payment) => sum + payment.paise * sign, 0)));
