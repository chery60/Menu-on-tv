'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useId, useRef, useState } from 'react';
import { Busy, Feedback, field, label, primary, quiet, textLink } from '@/components/owner/ui';
import { closeSheet, Sheet } from '@/features/menu/components/sheet';
import { BILL_LIMITS, discountPaise, METHOD_NAMES, PAY_METHODS, type Discount, type PayMethod } from '../../bill';
import type { BillingActions, PaymentState } from '../../billing-contract';
import type { OrderRow } from '../../setup-contract';
import { usePrinter } from '../../print/printer';
import { rupees } from '../guest/cart';
import { newOrderSecret } from '../guest/order-api';
import { Check } from '../studio/controls';
import { useSlip } from './print';
import { useRun } from '../studio/use-run';

type Way = PayMethod | 'mix';
type Amounts = Readonly<Record<PayMethod, string>>;
const NOTHING: Amounts = { cash: '', upi: '', card: '' };

/** Typed rupees as paise. Null when it isn't an amount. */
export function paiseFrom(typed: string): number | null {
  const text = typed.trim().replace(/[₹,\s]/g, '');
  return /^\d{1,7}(\.\d{1,2})?$/.test(text) ? Math.round(Number(text) * 100) : null;
}

const chip = (on: boolean): string => `h-12 flex-1 border px-2 font-semibold ${on ? 'border-night bg-night text-mist' : 'border-night/30 hover:border-night'}`;

function Money({ id, name, value, onChange, help }: { readonly id: string; readonly name: string; readonly value: string; readonly onChange: (value: string) => void; readonly help?: string }) {
  return (
    <div className="min-w-0 flex-1">
      <label htmlFor={id} className={label}>
        {name}
      </label>
      <input id={id} type="text" inputMode="decimal" autoComplete="off" value={value} maxLength={10} onChange={(event) => onChange(event.target.value)} aria-invalid={value.trim() !== '' && paiseFrom(value) === null} className={`${field} tabular`} />
      {help ? <p className="mt-1 text-sm text-night-soft">{help}</p> : null}
    </div>
  );
}

interface DiscountDraft {
  readonly kind: Discount['kind'];
  readonly value: string;
  readonly reason: string;
}

/** The typed discount, or what is missing. */
export function readDiscount(draft: DiscountDraft | null, subtotalPaise: number): { readonly discount: Discount | null; readonly problem: string | null } {
  if (!draft) return { discount: null, problem: null };
  const reason = draft.reason.trim();
  const value = draft.kind === 'percent' ? Number(draft.value) : (paiseFrom(draft.value) ?? 0);
  if (!(value > 0)) return { discount: null, problem: 'Type the discount.' };
  if (draft.kind === 'percent' ? value > 100 : value > subtotalPaise) return { discount: null, problem: 'The discount is more than the total.' };
  if (!reason) return { discount: null, problem: 'Say what the discount is for.' };
  return { discount: { kind: draft.kind, value, reason }, problem: null };
}

function DiscountFields({ draft, onChange }: { readonly draft: DiscountDraft | null; readonly onChange: (draft: DiscountDraft | null) => void }) {
  const id = useId();
  if (!draft) {
    return (
      <button type="button" className={`${textLink} min-h-11`} onClick={() => onChange({ kind: 'percent', value: '', reason: '' })}>
        Give a discount
      </button>
    );
  }
  const kind = (value: Discount['kind'], text: string) => (
    <button type="button" aria-pressed={draft.kind === value} onClick={() => onChange({ ...draft, kind: value })} className={chip(draft.kind === value)}>
      {text}
    </button>
  );
  return (
    <fieldset className="space-y-3 border-l-4 border-hairline pl-4">
      <legend className="sr-only">Discount</legend>
      <div className="flex items-end gap-3">
        <div className="flex w-28 shrink-0" role="group" aria-label="Discount in">
          {kind('percent', '%')}
          {kind('amount', '₹')}
        </div>
        <Money id={`${id}-value`} name={draft.kind === 'percent' ? 'Percent off' : 'Rupees off'} value={draft.value} onChange={(value) => onChange({ ...draft, value })} />
      </div>
      <div>
        <label htmlFor={`${id}-reason`} className={label}>
          What it’s for
        </label>
        <input id={`${id}-reason`} type="text" autoComplete="off" value={draft.reason} maxLength={BILL_LIMITS.reason} onChange={(event) => onChange({ ...draft, reason: event.target.value })} placeholder="Regular guest" aria-describedby={`${id}-reason-help`} className={field} />
        <p id={`${id}-reason-help`} className="mt-1 text-sm text-night-soft">
          It stays on the bill, so don’t write a guest’s name.
        </p>
      </div>
      <button type="button" className={`${textLink} min-h-11`} onClick={() => onChange(null)}>
        No discount
      </button>
    </fieldset>
  );
}

/** What each way of paying brings in, or what is missing. */
export function readPayments(way: Way | null, amounts: Amounts, duePaise: number): { readonly payments: readonly { readonly method: PayMethod; readonly paise: number }[]; readonly problem: string | null } {
  if (duePaise === 0) return { payments: [], problem: null };
  if (!way) return { payments: [], problem: 'Pick how they paid.' };
  if (way !== 'mix') return { payments: [{ method: way, paise: duePaise }], problem: null };
  const typed = PAY_METHODS.map((method) => ({ method, paise: amounts[method].trim() === '' ? 0 : paiseFrom(amounts[method]) }));
  if (typed.some((entry) => entry.paise === null)) return { payments: [], problem: 'Check the amounts.' };
  const payments = typed.map(({ method, paise }) => ({ method, paise: paise ?? 0 })).filter((entry) => entry.paise > 0);
  const left = duePaise - payments.reduce((sum, entry) => sum + entry.paise, 0);
  return { payments, problem: left === 0 ? null : left > 0 ? `${rupees(left)} left to take.` : `That’s ${rupees(-left)} too much.` };
}

/** Why the cash typed can't be right. The box is there for the change, so an empty one is fine. */
export function cashProblem(given: string, duePaise: number): string | null {
  if (given.trim() === '' || duePaise === 0) return null;
  const paise = paiseFrom(given);
  if (paise === null) return 'Check the amount they gave.';
  return paise < duePaise ? `${rupees(duePaise - paise)} short. If the rest is paid another way, pick A mix.` : null;
}

/** What a guest is likely to hand over: the next round amounts above what is due. */
export function cashOffers(duePaise: number): readonly number[] {
  const up = [1_000, 5_000, 10_000, 50_000].map((note) => Math.ceil(duePaise / note) * note);
  return [...new Set(up)].filter((paise) => paise > duePaise);
}

function PaymentFields({ way, onWay, amounts, onAmounts, given, onGiven, duePaise }: { readonly way: Way | null; readonly onWay: (way: Way) => void; readonly amounts: Amounts; readonly onAmounts: (amounts: Amounts) => void; readonly given: string; readonly onGiven: (given: string) => void; readonly duePaise: number }) {
  const id = useId();
  const change = (paiseFrom(given) ?? 0) - duePaise;
  return (
    <div className="space-y-3">
      <div role="group" aria-label="How they paid" className="flex">
        {PAY_METHODS.map((method) => (
          <button key={method} type="button" aria-pressed={way === method} onClick={() => onWay(method)} className={chip(way === method)}>
            {METHOD_NAMES[method]}
          </button>
        ))}
        <button type="button" aria-pressed={way === 'mix'} onClick={() => onWay('mix')} className={chip(way === 'mix')}>
          A mix
        </button>
      </div>
      {way === 'cash' ? (
        <>
          <Money id={`${id}-given`} name="Cash they gave, to work out the change" value={given} onChange={onGiven} help={paiseFrom(given) !== null && change >= 0 ? `Change to give: ${rupees(change)}` : undefined} />
          <div role="group" aria-label="Cash they gave" className="flex gap-2">
            {cashOffers(duePaise).map((paise) => (
              <button key={paise} type="button" className={`${quiet} tabular min-w-0 flex-1 px-1`} onClick={() => onGiven(String(paise / 100))}>
                {rupees(paise)}
              </button>
            ))}
          </div>
        </>
      ) : null}
      {way === 'mix' ? (
        <div className="flex gap-3">
          {PAY_METHODS.map((method) => (
            <Money key={method} id={`${id}-${method}`} name={METHOD_NAMES[method]} value={amounts[method]} onChange={(value) => onAmounts({ ...amounts, [method]: value })} />
          ))}
        </div>
      ) : null}
    </div>
  );
}

function Paid({ bill, changePaise, loadSlip, onLeave }: { readonly bill: NonNullable<PaymentState['bill']>; readonly changePaise: number; readonly loadSlip: BillingActions['billSlipAction']; readonly onLeave: () => void }) {
  const id = useId();
  const done = useRef<HTMLButtonElement>(null);
  const printer = usePrinter();
  const { pending, state, print } = useSlip();
  const load = async () => {
    const { slip } = await loadSlip(bill.billId);
    if (!slip) throw new Error('No such bill');
    return slip;
  };
  // The button that was tapped is gone: carry on from here, and have this read out.
  useEffect(() => done.current?.focus(), []);
  return (
    <div>
      <div id={id}>
      <p className="font-display text-[1.9rem] leading-tight">Paid, {rupees(bill.totalPaise)}.</p>
      <p className="mt-1 text-night-soft">Bill {bill.number}</p>
      {changePaise > 0 ? <p className="mt-3 text-lg font-bold">Give {rupees(changePaise)} change.</p> : null}
      </div>
      <div className="mt-5 grid gap-2">
        <button ref={done} type="button" aria-describedby={id} className={primary} onClick={() => closeSheet(done.current)}>
          Done
        </button>
        {printer ? (
          <button type="button" className={`${quiet} h-12`} disabled={pending} onClick={() => void print(load)}>
            <Busy pending={pending}>Print the bill</Busy>
          </button>
        ) : null}
        <Link href={`/studio/bills/${bill.billId}`} onClick={onLeave} className={`${quiet} h-12`}>
          {printer ? 'Open the bill' : 'Open or print the bill'}
        </Link>
        <Link href="/studio/orders/new" onClick={onLeave} className={`${quiet} h-12`}>
          New order
        </Link>
      </div>
      <Feedback state={state} />
    </div>
  );
}

interface TakePaymentProps {
  readonly title: string;
  /** What is still unpaid here, kept current by the page. */
  readonly orders: readonly OrderRow[];
  readonly canDiscount: boolean;
  readonly take: BillingActions['takePaymentAction'];
  readonly loadSlip: BillingActions['billSlipAction'];
  readonly onClose: () => void;
  /** Paid, and going to another page: this one stays behind it, so it lets go of the payment. */
  readonly onLeave: () => void;
}

/** Takes the money for one order, or for a table's unpaid orders together, and makes the bill (MT-103, MT-113). */
export function TakePayment({ title, orders, canDiscount, take, loadSlip, onClose, onLeave }: TakePaymentProps) {
  const router = useRouter();
  const [left, setLeft] = useState<readonly string[]>([]);
  const [draft, setDraft] = useState<DiscountDraft | null>(null);
  const [way, setWay] = useState<Way | null>(null);
  const [amounts, setAmounts] = useState(NOTHING);
  const [given, setGiven] = useState('');
  // The same payment sent again after a lost reply has the same key, so it is taken once. Anything different is another
  // payment, and is refused if the first one went through: a bill never says something staff didn't just enter.
  const attempt = useRef({ contents: '', key: '' });
  const [paid, setPaid] = useState<{ readonly bill: NonNullable<PaymentState['bill']>; readonly changePaise: number } | null>(null);
  const { pending, state, run } = useRun();

  const chosen = orders.filter((order) => !left.includes(order.orderId));
  const subtotalPaise = chosen.reduce((sum, order) => sum + order.totalPaise, 0);
  const { discount, problem: discountProblem } = readDiscount(draft, subtotalPaise);
  const duePaise = subtotalPaise - discountPaise(discount, subtotalPaise);
  const { payments, problem: paymentProblem } = readPayments(way, amounts, duePaise);
  const problem = chosen.length === 0 ? 'Tick an order.' : (discountProblem ?? paymentProblem ?? (way === 'cash' ? cashProblem(given, duePaise) : null));

  const send = (): void => {
    const request = {
      orderIds: chosen.map((order) => order.orderId),
      leftOutIds: orders.filter((order) => left.includes(order.orderId)).map((order) => order.orderId),
      seenTotalPaise: subtotalPaise,
      discount,
      payments: [...payments],
    };
    const contents = JSON.stringify(request);
    if (attempt.current.contents !== contents) attempt.current = { contents, key: newOrderSecret() };
    const { key } = attempt.current;
    run(
      async () => {
        const result = await take({ key, ...request });
        // Refused because something changed: show what there is to pay now.
        if (result.status === 'error') router.refresh();
        return result;
      },
      ({ bill }) => {
        if (bill) setPaid({ bill, changePaise: way === 'cash' ? Math.max(0, (paiseFrom(given) ?? 0) - bill.totalPaise) : 0 });
        router.refresh();
      },
    );
  };

  return (
    <Sheet title={title} held={pending} onClose={onClose}>
      {paid ? (
        <Paid {...paid} loadSlip={loadSlip} onLeave={onLeave} />
      ) : orders.length === 0 ? (
        <>
          <p className="text-night-soft">Nothing is left to pay here.</p>
          <Feedback state={state.status === 'error' ? state : { status: 'idle' }} />
        </>
      ) : (
        <form
          className="space-y-5"
          onSubmit={(event) => {
            event.preventDefault();
            if (!pending && !problem) send();
          }}
        >
          <ul className="divide-y divide-hairline border-y border-hairline">
            {orders.map((order) => (
              <li key={order.orderId} className="py-1">
                {orders.length > 1 ? (
                  <Check name={`Order ${order.number}`} detail={<span className="tabular text-night">{rupees(order.totalPaise)}</span>} checked={!left.includes(order.orderId)} onChange={(on) => setLeft(on ? left.filter((id) => id !== order.orderId) : [...left, order.orderId])} />
                ) : (
                  <p className="flex min-h-12 items-center justify-between gap-3 font-semibold">
                    Order {order.number} <span className="tabular">{rupees(order.totalPaise)}</span>
                  </p>
                )}
                <p className="pb-2 text-sm break-words text-night-soft">
                  {order.dishes
                    .filter((dish) => !dish.unavailable)
                    .map((dish) => dish.text)
                    .join(', ')}
                </p>
              </li>
            ))}
          </ul>
          {canDiscount ? <DiscountFields draft={draft} onChange={setDraft} /> : null}
          <div>
            {discount ? (
              <p className="tabular flex justify-between gap-3 text-night-soft">
                Discount <span>−{rupees(subtotalPaise - duePaise)}</span>
              </p>
            ) : null}
            <p className="flex items-baseline justify-between gap-3">
              <span className="font-semibold">To pay</span>
              <span className="tabular font-display text-[2.2rem] leading-none">{rupees(duePaise)}</span>
            </p>
          </div>
          {duePaise > 0 ? <PaymentFields way={way} onWay={setWay} amounts={amounts} onAmounts={setAmounts} given={given} onGiven={setGiven} duePaise={duePaise} /> : null}
          <div>
            <button type="submit" className={`${primary} w-full disabled:cursor-not-allowed`} disabled={pending || problem !== null}>
              <Busy pending={pending}>{duePaise === 0 ? 'Make the bill' : `Record ${rupees(duePaise)}`}</Busy>
            </button>
            {problem ? (
              <p role="status" className="mt-2 text-sm font-semibold">
                {problem}
              </p>
            ) : null}
            <Feedback state={state.status === 'error' ? state : { status: 'idle' }} />
          </div>
          {/* That page doesn't know the discount, so it would ask for too much. */}
          {chosen.length > 0 && draft === null ? (
            <Link href={`/studio/bills/amount?orders=${chosen.map((order) => order.orderId).join(',')}`} className={`${textLink} inline-flex min-h-11 items-center`}>
              Show or print the amount first
            </Link>
          ) : null}
        </form>
      )}
    </Sheet>
  );
}
