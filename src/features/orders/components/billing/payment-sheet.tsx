'use client';

import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import type { ActionState } from '@/app/studio/action-state';
import { Busy, Feedback, field, label, primary, quiet, textLink } from '@/components/owner/ui';
import { Sheet } from '@/features/menu/components/sheet';
import { BILL_LIMITS, discountPaise, METHOD_NAMES, PAY_METHODS, type Discount, type PayMethod } from '../../bill';
import type { PayRequest } from '../../settle';
import type { OrderRow } from '../../setup-contract';
import { upiLink, type Upi } from '../../upi';
import { rupees } from '../guest/cart';
import { newOrderSecret } from '../guest/order-api';
import { orderName } from '../order-name';
import { Check } from '../studio/controls';
import { ShowChanges, totalNews, type Changes } from '../studio/show-changes';
import { useRun } from '../studio/use-run';
import { changeSince, useStillOwed, type Asked, type Change } from './still-owed';
import { CODE_PLACE, UpiToScan, useCodeInView } from './upi-to-scan';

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
      <input id={id} type="text" inputMode="decimal" autoComplete="off" value={value} maxLength={10} onChange={(event) => onChange(event.target.value)} aria-invalid={value.trim() !== '' && paiseFrom(value) === null} className={`${field} tabular scroll-mt-20 scroll-mb-56`} />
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
  return paise < duePaise ? `${rupees(duePaise - paise)} short. Pick “A mix” for the rest.` : null;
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

/** An order to pay for: a live one, or one on this device in a cut, which may have only a reference (MT-115). */
export interface Payable extends Pick<OrderRow, 'orderId' | 'table' | 'placedAt' | 'totalPaise' | 'dishes'> {
  readonly number: number | null;
  readonly ref?: string | null;
}

export interface PayTo {
  readonly upi: Upi;
  readonly timeZone: string;
}

interface PaymentSheetProps<Taken extends ActionState> {
  readonly title: string;
  /** What is still unpaid here, kept current by the page. */
  readonly orders: readonly Payable[];
  /** What to know about the ones that aren't to pay any more. */
  readonly note?: string;
  readonly canDiscount: boolean;
  /** The owner's UPI ID, for a code to scan. Without one, UPI is only recorded. */
  readonly payTo?: PayTo | null;
  /** Where the page can be behind what we have, so a payment is refused. */
  readonly changes?: Changes;
  /** The tab these orders are from, to keep a UPI code true while it is on the screen. */
  readonly tab?: Pick<Asked, 'knownIds' | 'tableId'>;
  /** What became of orders that were here and aren't to pay any more. */
  readonly gone?: string;
  readonly take: (request: PayRequest, changePaise: number) => Promise<Taken>;
  /** Shown instead of the form once it is taken. */
  readonly paid: (taken: Taken, changePaise: number) => ReactNode;
  /** The last row: a way to show the amount first. Null while there is a discount, as that page doesn't know it. While the payment is on its way (`isTaking`) nothing here may leave the page. */
  readonly foot: (orderIds: readonly string[] | null, isTaking: boolean) => ReactNode;
  readonly onClose: () => void;
}

/** What is behind the way back to the page: said before Done, and read out. */
export function PaidHeading({ title, detail, changePaise, children }: { readonly title: string; readonly detail: ReactNode; readonly changePaise: number; readonly children: (describedBy: string) => ReactNode }) {
  const id = useId();
  const root = useRef<HTMLDivElement>(null);
  // The button that was tapped is gone: carry on from here, and have this read out.
  useEffect(() => root.current?.querySelector('button')?.focus(), []);
  return (
    <div ref={root}>
      <div id={id}>
        <p className="font-display text-[1.9rem] leading-tight">{title}</p>
        <p className="mt-1 text-night-soft">{detail}</p>
        {changePaise > 0 ? <p className="mt-3 text-lg font-bold">Give {rupees(changePaise)} change.</p> : null}
      </div>
      <div className="mt-5 grid gap-2">{children(id)}</div>
    </div>
  );
}

/** Takes the money for one order, or for a table's unpaid orders together. Who records it, and what comes after, is the page's. */
export function PaymentSheet<Taken extends ActionState>({ title, orders: toPay, note: noteNow = '', canDiscount, payTo = null, changes, tab, gone = '', take, paid, foot, onClose }: PaymentSheetProps<Taken>) {
  const [left, setLeft] = useState<readonly string[]>([]);
  const [draft, setDraft] = useState<DiscountDraft | null>(null);
  const [way, setWay] = useState<Way | null>(null);
  const [amounts, setAmounts] = useState(NOTHING);
  const [given, setGiven] = useState('');
  // The same payment sent again after a lost reply has the same key, so it is taken once. Anything different is another
  // payment, and is refused if the first one went through: a bill never says something staff didn't just enter.
  const attempt = useRef({ contents: '', key: '' });
  const [taken, setTaken] = useState<{ readonly result: Taken; readonly changePaise: number } | null>(null);
  const { pending, state, run } = useRun();
  // What becomes of these orders meanwhile doesn't change what is being recorded.
  const code = useCodeInView();
  const recordButton = useRef<HTMLButtonElement>(null);
  /** Seen by looking, before anyone tapped Record. */
  const [found, setFound] = useState<Change | null>(null);
  const [sent, setSent] = useState<{ readonly orders: readonly Payable[]; readonly note: string } | null>(null);
  const { orders, note } = pending && sent ? sent : { orders: toPay, note: noteNow };

  const chosen = orders.filter((order) => !left.includes(order.orderId));
  const subtotalPaise = chosen.reduce((sum, order) => sum + order.totalPaise, 0);
  const { discount, problem: discountProblem } = readDiscount(draft, subtotalPaise);
  const duePaise = subtotalPaise - discountPaise(discount, subtotalPaise);
  const { payments, problem: paymentProblem } = readPayments(way, amounts, duePaise);
  const problem = chosen.length === 0 ? 'Tick an order.' : (discountProblem ?? paymentProblem ?? (way === 'cash' ? cashProblem(given, duePaise) : null));

  /** What was on the form when it went out, or when staff asked what changed. */
  const [before, setBefore] = useState({ left, draft, duePaise });
  const isAsBefore = before.left === left && before.draft === draft;
  const isShown = changes?.stage === 'shown';
  const isBehind = changes?.stage === 'behind' || changes?.stage === 'failed';
  // Always for what Record would record: never a mix half typed, a discount without its reason, or a total we just refused.
  const upiPaise = problem === null && !isBehind ? (payments.find(({ method }) => method === 'upi')?.paise ?? 0) : 0;
  const link = payTo && upiPaise > 0 ? upiLink({ ...payTo, orders: chosen, table: chosen[0]?.table ?? null, paise: upiPaise, mode: 'qr' }) : null;
  const isByUpi = payTo !== null && duePaise > 0 && (way === 'upi' || (way === 'mix' && amounts.upi.trim() !== '' && paiseFrom(amounts.upi) !== 0));
  const refusal = pending ? null : (found?.message ?? (state.status === 'error' ? (state.message ?? null) : null));
  const isNews = changes !== undefined && refusal !== null && isShown && isAsBefore;
  /** The way to see what changed: in the code's place, or by Record. */
  const isInPlace = isByUpi && way === 'upi' && isBehind && refusal !== null;
  const watched = link && changes && tab && !pending && !taken ? JSON.stringify([chosen.map(({ orderId, totalPaise, table }) => [orderId, totalPaise, table]), tab, duePaise]) : null;
  useStillOwed(watched, (unpaid) => {
    const change = tab ? changeSince({ ...tab, orders: chosen }, unpaid, (paise) => paise - discountPaise(discount, paise)) : null;
    if (!change) return;
    setBefore({ left, draft, duePaise });
    setFound(change);
    changes?.refused();
  });
  const ask = (): void => {
    if (!isAsBefore) setBefore({ left, draft, duePaise });
    changes?.show();
  };

  const pick = (next: Way): void => {
    setWay(next);
    if (next === 'upi') code.bring();
  };

  const whatChanged = changes && refusal ? <ShowChanges changes={{ ...changes, show: ask }} message={refusal} news={isShown ? totalNews(found ? gone || found.news : refusal, before.duePaise, duePaise) : null} /> : null;

  const send = (): void => {
    if (changes?.isLateTap()) return;
    setFound(null);
    setBefore({ left, draft, duePaise });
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
    const changePaise = way === 'cash' ? Math.max(0, (paiseFrom(given) ?? 0) - duePaise) : 0;
    setSent({ orders, note });
    run(
      () => take({ key, ...request }, changePaise),
      (result) => setTaken({ result, changePaise }),
    );
  };

  return (
    <Sheet title={title} held={pending} onClose={onClose}>
      {taken ? (
        paid(taken.result, taken.changePaise)
      ) : orders.length === 0 ? (
        <>
          {note ? <p className="mb-2 font-semibold">{note}</p> : null}
          <p className="mb-3 text-night-soft">Nothing is left to pay here.</p>
          {changes && isShown && refusal ? <ShowChanges changes={changes} message={refusal} news={(found && gone) || refusal} /> : <Feedback state={state.status === 'error' ? state : { status: 'idle' }} />}
        </>
      ) : (
        <form
          className="space-y-5"
          onSubmit={(event) => {
            event.preventDefault();
            if (!pending && !problem) send();
          }}
          // Enter in a field, or a phone keyboard's own key, would record it before the guest has seen the code.
          onKeyDown={(event) => {
            if (event.key !== 'Enter' || !link || !(event.target instanceof HTMLInputElement)) return;
            event.preventDefault();
            recordButton.current?.focus({ preventScroll: true });
            code.bring();
          }}
        >
          {/* It is being recorded as it was typed. */}
          <div inert={pending} className="space-y-5">
            {note ? <p className="font-semibold">{note}</p> : null}
            <ul className="divide-y divide-hairline border-y border-hairline">
              {orders.map((order) => (
                <li key={order.orderId} className="py-1">
                  {orders.length > 1 ? (
                    <Check name={orderName(order)} detail={<span className="tabular text-night">{rupees(order.totalPaise)}</span>} checked={!left.includes(order.orderId)} onChange={(on) => setLeft(on ? left.filter((id) => id !== order.orderId) : [...left, order.orderId])} />
                  ) : (
                    <p className="flex min-h-12 items-center justify-between gap-3 font-semibold">
                      {orderName(order)} <span className="tabular">{rupees(order.totalPaise)}</span>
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
            {duePaise > 0 ? <PaymentFields way={way} onWay={pick} amounts={amounts} onAmounts={setAmounts} given={given} onGiven={setGiven} duePaise={duePaise} /> : null}
            {isByUpi ? (
              <>
                {isNews || isInPlace ? <div className={isInPlace ? CODE_PLACE : ''}>{whatChanged}</div> : null}
                {isInPlace ? null : <UpiToScan link={link} paise={upiPaise} isPart={way === 'mix'} wasPaise={isNews && before.duePaise !== duePaise ? before.duePaise : null} view={code} />}
              </>
            ) : null}
          </div>
          {/* With a code above it, Record stays at the foot of the sheet, where it was. */}
          <div className={`space-y-5 ${isByUpi ? 'sticky bottom-0 [@media(max-height:32rem)]:static -mx-5 -mb-6 border-t border-hairline bg-page px-5 pt-3 pb-6' : ''}`}>
            <div>
              {(isBehind && !isInPlace) || (isNews && !isByUpi) ? whatChanged : null}
              {link && code.isHidden ? (
                <button type="button" className={`${quiet} mb-2 w-full`} onClick={code.bring}>
                  Show the QR code
                </button>
              ) : null}
              <button ref={recordButton} type="submit" className={`${isBehind ? `${quiet} h-12!` : primary} w-full disabled:cursor-not-allowed`} disabled={pending || problem !== null}>
                <Busy pending={pending}>{duePaise === 0 ? 'Make the bill' : `Record ${rupees(duePaise)}`}</Busy>
              </button>
              {problem ? (
                <p role="status" className="mt-2 text-sm font-semibold">
                  {problem}
                </p>
              ) : null}
              <Feedback state={refusal && !isBehind && !isShown ? state : { status: 'idle' }} />
            </div>
            {foot(chosen.length > 0 && draft === null ? chosen.map((order) => order.orderId) : null, pending)}
          </div>
        </form>
      )}
    </Sheet>
  );
}
