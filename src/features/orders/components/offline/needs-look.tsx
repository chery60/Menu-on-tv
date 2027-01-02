'use client';

import { card, Feedback, quiet } from '@/components/owner/ui';
import { sortOutSale, trySaleAgain, useInternet, type KeptSale, type Sales, type useSnapshot } from '../../offline';
import { AskFirst } from '../studio/controls';
import { useRun } from '../studio/use-run';
import { useCutWords } from './cut-words';
import { onDevice } from './on-device';
import { isOrderGone, lookOf, paidFor, readableOf, unkeptText, waitsText } from './words';

const box = `${card} border-l-4! border-l-masala! p-4! sm:p-5!`;
const step = `${quiet} h-12! w-full`;

function SortOut({ id, isOwner, question }: { readonly id: string; readonly isOwner: boolean; readonly question: string }) {
  if (!isOwner) return <p className="mt-3 text-sm font-semibold">Ask an owner or a manager to sort this out.</p>;
  return (
    <div className="mt-2">
      <AskFirst label="It’s sorted out" className={`${quiet} h-12! w-full border-night/30!`} question={question} yes="It’s sorted out" action={() => onDevice(() => sortOutSale(id), 'That didn’t work. Check the internet, reload the page and look again.')} />
    </div>
  );
}

/** A sale we couldn't record: what happened, what this device took, and the one step that helps (MT-115). */
export function LookCard({ kept, sales, time, isOwner }: { readonly kept: KeptSale; readonly sales: Sales; readonly time: string; readonly isOwner: boolean }) {
  const online = useInternet();
  const { isBack } = useCutWords();
  const { pending, state, run } = useRun();
  const look = lookOf(kept, time, isOwner, isOrderGone(kept, sales));
  if (!look) return null;
  const { step: next } = look;
  const paid = paidFor(kept.id, sales);
  return (
    <li className={box}>
      <p className="text-lg leading-snug font-bold">{look.title}</p>
      <p className="mt-1">{look.took}</p>
      {look.dishes?.length ? (
        <ul className="mt-1 list-disc pl-5">
          {look.dishes.map((dish, index) => (
            <li key={index} className="break-words">
              {dish}
            </li>
          ))}
        </ul>
      ) : null}
      {paid ? <p className="mt-2 font-semibold">{paid}</p> : null}
      <p className="mt-2 text-night-soft">{look.next}</p>
      <div className="mt-4">
        {!next ? null : online === false ? (
          <p className="text-sm font-semibold">{next.label} once {isBack}.</p>
        ) : next.href ? (
          <a href={next.href} className={step}>
            {next.label}
          </a>
        ) : (
          <button type="button" className={step} disabled={pending} onClick={() => run(() => onDevice(() => trySaleAgain(kept.id).then(() => true), ''))}>
            {next.label}
          </button>
        )}
        <Feedback state={state} />
      </div>
      <SortOut id={kept.id} isOwner={isOwner} question={`${look.sortOut}${waitsText(kept.id, sales)}`} />
    </li>
  );
}

/** It has no button: we are asked by ourselves, and then it goes or says why not. */
export function UnkeptCard({ payment, snapshot, all }: { readonly payment: Sales['paying'][number]; readonly snapshot: NonNullable<ReturnType<typeof useSnapshot>>; readonly all: Sales['all'] }) {
  const online = useInternet();
  const { isBack } = useCutWords();
  return (
    <li className={box}>
      <p className="text-lg leading-snug font-bold">{unkeptText(payment, snapshot, all)}</p>
      <p className="mt-1">This browser’s storage is full or blocked. Write it on paper now, and don’t ask the guest to pay again. {online ? 'We’ll keep checking by ourselves.' : `We’ll check by ourselves once ${isBack}.`}</p>
    </li>
  );
}

/** Never hidden: it may be money someone took. */
export function UnreadableCard({ id, text, sales, isOwner }: { readonly id: string; readonly text: string; readonly sales: Sales; readonly isOwner: boolean }) {
  const paid = paidFor(id, sales);
  const found = readableOf(text);
  return (
    <li className={box}>
      <p className="text-lg leading-snug font-bold">We can’t read one sale kept here{found ? `: ${found}` : ''}.</p>
      <p className="mt-1">It isn’t sent. Reload this page with internet, as a newer version may read it. If it stays, find its paper slip and enter it in Orders.</p>
      {paid ? <p className="mt-2 font-semibold">{paid}</p> : null}
      <SortOut id={id} isOwner={isOwner} question={`This sale won’t be in your orders or takings, and it goes from this device.${waitsText(id, sales)}`} />
    </li>
  );
}
