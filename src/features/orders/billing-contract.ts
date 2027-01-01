import type { ActionState } from '@/app/studio/action-state';
import type { Bill, BillDetails, BillPayment, PayMethod, Takings } from './bill';
import type { DoneBy } from './done-by';
import type { BillSlip } from './print/slip';
import type { PayRequest } from './settle';
import type { Upi } from './upi';

/** What the bill pages and the payment sheet read and call. Types only. */

export interface BillRow {
  readonly billId: string;
  readonly number: number;
  readonly table: string | null;
  readonly orderNumbers: readonly number[];
  readonly totalPaise: number;
  readonly createdAt: string;
  readonly methods: readonly PayMethod[];
  /** Given back that same day. */
  readonly refundedPaise: number;
  /** Taken without internet: its reference on paper, like KTP-2. */
  readonly slip?: string;
  /** When a payment taken without internet reached us. `createdAt` is when it was taken. */
  readonly receivedAt?: string;
  /** A dish on it was sold without internet with a name or price that wasn't the menu's when it reached us, or a deal that wasn't on when it was sold. */
  readonly pricesDiffer?: boolean;
}

export interface BillsPage {
  readonly day: string;
  readonly today: string;
  /** Only for someone who may see what a day came to (`bills.totals`). */
  readonly takings?: Takings;
  readonly bills: readonly BillRow[];
}

export interface BillPage {
  readonly bill: Bill;
  readonly payments: readonly Pick<BillPayment, 'kind' | 'method' | 'paise' | 'at'>[];
  readonly timeZone: string;
  /** Only for someone who may see it (`bills.who`). Beside the bill, never in it: what is printed is made from the bill. */
  readonly who?: BillWho;
}

/** Null: not recorded. */
export interface BillWho {
  /** One for each of `BillPage.payments`, in the same order. */
  readonly payments: readonly (DoneBy | null)[];
  /** Set when there is a discount. */
  readonly discount?: DoneBy | null;
  /** Set when someone had to say yes to it: its discount was given without internet by someone who may not, or it came from a counter that had been stopped. */
  readonly allowed?: DoneBy | null;
}

/** Before payment: no number, and not a bill. */
export interface AmountToPay extends Pick<Bill, 'restaurant' | 'table' | 'orderNumbers' | 'totalPaise'> {
  readonly lines: readonly Bill['lines'][number][];
  readonly at: string;
  readonly timeZone: string;
  /** What its QR code opens: the owner's UPI ID with this total (MT-93). Not set when there is no UPI ID or nothing to pay. */
  readonly payLink?: string;
}

export interface PaymentState extends ActionState {
  readonly bill?: { readonly billId: string; readonly number: number; readonly totalPaise: number };
}

export interface BillSlipState extends ActionState {
  readonly slip?: BillSlip;
}

export interface BillingActions {
  /** A discount needs `bills.discount`, or the owner's switch. */
  takePaymentAction(request: PayRequest): Promise<PaymentState>;
  /** A bill to print, of today for someone without `bills.past`. Asked for on its own, so a payment never waits for it. */
  billSlipAction(billId: string): Promise<BillSlipState>;
  /** Owners only. */
  saveBillDetailsAction(details: BillDetails): Promise<ActionState>;
  setStaffDiscountsAction(allowed: boolean): Promise<ActionState>;
  /** Owners only: whoever changes it gets the money. Null removes it, and guests pay at the counter again. */
  saveUpiAction(upi: Upi | null): Promise<ActionState>;
}
