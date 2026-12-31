'use client';

import { card, Feedback, quiet } from '@/components/owner/ui';
import { sortOutSale, trySaleAgain, useInternet, type KeptSale } from '../../offline';
import { AskFirst } from '../studio/controls';
import { useRun } from '../studio/use-run';
import { onDevice } from './on-device';
import { lookOf, readableOf } from './words';

const box = `${card} border-l-4! border-l-masala! p-4! sm:p-5!`;
const step = `${quiet} h-12! w-full`;

function SortOut({ id, isOwner, question }: { readonly id: string; readonly isOwner: boolean; readonly question: string }) {
  if (!isOwner) return <p className="mt-3 text-sm font-semibold">Ask an owner to sort this out.</p>;
  return (
    <div className="mt-2">
      <AskFirst label="It’s sorted out" className={`${quiet} h-12! w-full border-night/30!`} question={question} yes="It’s sorted out" action={() => onDevice(() => sortOutSale(id), 'That didn’t work. Reload the page and look again.')} />
    </div>
  );
}

/** A sale we couldn't record: what happened, what this device took, and the one step that helps (MT-115). */
export function LookCard({ kept, paid, time, isOwner }: { readonly kept: KeptSale; /** What was already taken for it. */ readonly paid: string | null; readonly time: string; readonly isOwner: boolean }) {
  const online = useInternet();
  const { pending, state, run } = useRun();
  const look = lookOf(kept, time, isOwner);
  if (!look) return null;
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
        {online === false ? (
          <p className="text-sm font-semibold">{look.step.label} once the internet is back.</p>
        ) : look.step.href ? (
          <a href={look.step.href} className={step}>
            {look.step.label}
          </a>
        ) : (
          <button type="button" className={step} disabled={pending} onClick={() => run(() => onDevice(() => trySaleAgain(kept.id).then(() => true), ''))}>
            {look.step.label}
          </button>
        )}
        <Feedback state={state} />
      </div>
      <SortOut id={kept.id} isOwner={isOwner} question={look.sortOut} />
    </li>
  );
}

/** Never hidden: it may be money someone took. */
export function UnreadableCard({ id, text, paid, isOwner }: { readonly id: string; readonly text: string; readonly paid: string | null; readonly isOwner: boolean }) {
  const found = readableOf(text);
  return (
    <li className={box}>
      <p className="text-lg leading-snug font-bold">We can’t read one sale kept here{found ? `: ${found}` : ''}.</p>
      <p className="mt-1">It isn’t sent. Reload this page with internet, as a newer version may read it. If it stays, find its paper slip and enter it in Orders.</p>
      {paid ? <p className="mt-2 font-semibold">{paid}</p> : null}
      <SortOut id={id} isOwner={isOwner} question="This sale won’t be in your orders or takings, and it goes from this device." />
    </li>
  );
}
