'use client';

import { useState, type ReactNode } from 'react';
import { card, Feedback, primary, quiet } from '@/components/owner/ui';
import { beingPaidHere, counterNow, isLoose, readDraft, seenUntold, tabsHere, useInternet, useSales, useSending, useSnapshot } from '../../offline';
import { plural } from '../guest/cart';
import { useRun } from '../studio/use-run';
import { useCutWords } from './cut-words';
import { KeptNotice } from './kept-notice';
import { LookCard, UnkeptCard, UnreadableCard } from './needs-look';
import { onDevice } from './on-device';
import { useArrivedSeen } from './owner-bar';
import { PayHere } from './pay-here';
import type { Place } from './place';
import { SavedHere } from './saved-here';
import { KitchenCard } from './tell-kitchen';
import { ToPay, useTabToPay } from './to-pay';
import { KITCHEN, LOOK, UNTOLD, useGoesOn, type Card } from './use-goes-on';
import { enter } from './use-place';
import { WhatWorks } from './what-works';
import { isOnOther, bannerOf, canCancel, isCounterHere, kitchenQueue, savedText, signInStep, timeOf, unkeptOf, untoldOf, untoldText } from './words';

const SIGN_IN = '/sign-in?next=%2Fstudio%2Forders';
/** Another tab was first. */
const GONE = 'It isn’t on this device any more.';
const wide = 'w-full sm:w-auto sm:min-w-64';

export const Title = ({ children }: { readonly children: ReactNode }) => <h1 className="font-display text-[2rem] leading-tight outline-none sm:text-[2.6rem]">{children}</h1>;

function Group({ id, title, count, note, children }: { readonly id?: string; readonly title: string; readonly count: number; readonly note: string; readonly children: ReactNode }) {
  return (
    <section>
      <h2 id={id} className="font-display text-[1.45rem] leading-tight outline-none">
        {title} {count > 0 ? <span className="tabular font-sans text-lg font-semibold text-night-dim">{count}</span> : null}
      </h2>
      <p className="mt-0.5 text-sm text-night-soft">{note}</p>
      <div className="mt-3">{children}</div>
    </section>
  );
}

function Untold({ id, numbers }: { readonly id: string; readonly numbers: readonly number[] }) {
  const { pending, state, run } = useRun();
  return (
    <div className={`${card} border-l-4! border-l-masala! p-4!`}>
      <p className="text-lg leading-snug font-bold">{untoldText(numbers)}</p>
      <p className="mt-1">It reached us too late to ring in the kitchen, and nobody said they told them.</p>
      <button type="button" className={`${quiet} mt-3 h-12! w-full sm:w-auto`} disabled={pending} onClick={() => run(() => onDevice(async () => (await seenUntold(id)) !== null, GONE))}>
        They did
      </button>
      <Feedback state={state} />
    </div>
  );
}

/** The page's start: what to sell next, who to tell, what to take money for and what went wrong. */
export function Start({ place }: { readonly place: Exclude<Place, { readonly at: 'order' }> | null }) {
  const online = useInternet();
  const words = useCutWords();
  const snapshot = useSnapshot();
  const sales = useSales();
  const sending = useSending();
  const arrivedSeen = useArrivedSeen(sending.arrived);
  const [dishes] = useState(() => readDraft()?.cart.reduce((sum, { quantity }) => sum + quantity, 0) ?? 0);
  const { all, waiting, needsLook, unreadable, paying: noted, recorded, elsewhere } = sales;
  const tabs = snapshot ? tabsHere(snapshot, all, [...noted, ...recorded]) : [];
  const paying = useTabToPay(place?.at === 'pay' ? place.id : null, tabs, all);

  const isCut = online === false;
  const isCounter = isCounterHere(snapshot);
  // A manager may too (MT-118).
  const isOwner = snapshot?.canSortOut ?? snapshot?.isOwner ?? false;
  const banner = bannerOf({ online, sending, sales, hasMenu: snapshot !== null, arrivedSeen, isCounter });
  const time = (at: string): string => timeOf(at, snapshot?.timeZone ?? 'Asia/Kolkata', counterNow());
  const since = snapshot ? time(snapshot.savedAt) : '';
  const unpaid = tabs.flatMap(({ orders }) => orders.map(({ orderId, secret }) => secret ?? orderId));
  const isKept = place?.at === 'kept';
  const kept = isKept ? (all.find(({ sale }) => sale.ref === place.ref) ?? null) : null;
  const keptTab = tabs.find(({ orders }) => orders.some(({ secret }) => secret !== undefined && secret === kept?.id));
  const queue = kitchenQueue(all).filter(({ id }) => id !== kept?.id);
  const unkept = unkeptOf(noted, sending);
  // One refused from its note was never saved.
  const saved = all.filter(({ sale }) => !isLoose(sale.ref));
  const looks = needsLook.length + unreadable.length + unkept.length;
  const mustSignIn = banner?.kind === 'sign-in' || !snapshot;

  const untold = untoldOf(all);
  const cardOf =
    (list: string) =>
    ({ id, sale }: (typeof all)[number]): Card => ({ id, ref: isLoose(sale.ref) ? 'The payment' : sale.ref, list });
  const { status, onClickCapture } = useGoesOn(snapshot ? [...needsLook.map(cardOf(LOOK)), ...unreadable.map(({ id }) => ({ id, ref: 'It', list: LOOK })), ...kitchenQueue(all).map(cardOf(KITCHEN)), ...untold.map(({ id }) => ({ id, ref: '', list: UNTOLD }))] : [], sales);

  const lookGroup =
    looks > 0 && snapshot ? (
      <Group key="look" id={LOOK} title="Needs a look" count={looks} note="Not confirmed in your orders or takings yet.">
        <ul className="space-y-3">
          {needsLook.map((entry) => (
            <LookCard key={entry.id} kept={entry} sales={sales} time={time(entry.sale.at)} isOwner={isOwner} />
          ))}
          {unreadable.map((entry) => (
            <UnreadableCard key={entry.id} {...entry} sales={sales} isOwner={isOwner} />
          ))}
          {unkept.map((entry) => (
            <UnkeptCard key={entry.id} payment={entry} snapshot={snapshot} all={all} />
          ))}
        </ul>
      </Group>
    ) : null;
  const kitchenGroup =
    queue.length > 0 ? (
      <Group key="kitchen" id={KITCHEN} title="Tell the kitchen" count={queue.length} note={online ? 'It rings there once it’s sent.' : words.kitchen}>
        <ul className="space-y-3">
          {queue.map((entry) => (
            <KitchenCard key={entry.id} kept={entry} canCancel={canCancel(entry, unpaid)} />
          ))}
        </ul>
      </Group>
    ) : null;
  const hasWork = lookGroup !== null || kitchenGroup !== null;

  return (
    <div className="space-y-7" onClickCapture={onClickCapture}>
      <p ref={status} role="status" className="sr-only" />
      {isKept ? <KeptNotice reference={place.ref} changePaise={place.changePaise} kept={kept} canCancel={kept !== null && canCancel(kept, unpaid)} payId={kept && !isOnOther(kept) ? (keptTab?.id ?? null) : null} /> : null}
      <div>
        {isKept ? null : <Title>{online ? 'Sales on this device.' : words.sell}</Title>}
        {isCut && words.fine ? <p className="mt-2">{words.fine}</p> : null}
        {!online && waiting.length > 0 ? <p className="mt-2 font-semibold">{savedText(waiting.length, words.waitsFor)} Don’t clear this browser’s data.</p> : null}
        {online && banner && !['cut', 'look', 'untold'].includes(banner.kind) && 'text' in banner ? <p className="mt-2 font-semibold">{banner.text}</p> : null}
        {online && !banner && snapshot && !isKept && noted.length === 0 ? <p className="mt-2 text-night-soft">Nothing is waiting on this device. If the internet goes, you can keep selling from here.</p> : null}
        {!snapshot ? (
          <p className="mt-3 border-l-4 border-masala bg-masala-soft p-4 text-lg font-semibold">
            This device hasn’t got the menu. Open Orders here once with internet. Until then, write sales on paper.
            {elsewhere > 0 ? ' The sales saved here stay, and are sent once you sign in.' : ''}
          </p>
        ) : null}
      </div>

      {place?.at === 'pay' && !paying && snapshot ? <p className="border-l-4 border-masala bg-masala-soft p-4 font-semibold">That order isn’t to pay here. It is paid already, or it came in after {since}.</p> : null}

      {online || (snapshot && (!isKept || dishes > 0)) ? (
        <div className="flex flex-wrap gap-2">
          {online ? (
            <a href={mustSignIn ? SIGN_IN : '/studio/orders'} className={`${isKept && snapshot ? `${quiet} h-12!` : primary} ${wide}`}>
              {mustSignIn ? signInStep(isCounter) : 'Go to Orders'}
            </a>
          ) : null}
          {snapshot && (!isKept || dishes > 0) ? (
            <button type="button" className={`${online || isKept ? `${quiet} h-12!` : primary} ${wide}`} onClick={() => enter({ at: 'order' })}>
              {dishes > 0 ? `Go on with the order, ${plural(dishes, 'dish', 'dishes')}` : 'New order'}
            </button>
          ) : null}
        </div>
      ) : null}

      {untold.map((entry) => (
        <Untold key={entry.id} {...entry} />
      ))}

      {snapshot ? (
        <div className={hasWork ? 'grid grid-cols-[minmax(0,1fr)] items-start gap-7 lg:grid-cols-2' : ''}>
          {/* In a cut the kitchen waits for someone; with internet it hears by itself, and what we refused comes first. */}
          {hasWork ? <div className="space-y-7">{isCut ? [kitchenGroup, lookGroup] : [lookGroup, kitchenGroup]}</div> : null}
          <div className="space-y-7">
            <Group title="Still to pay" count={tabs.length} note={`Orders up to ${since}, and what was sold here since.`}>
              <ToPay tabs={tabs} beingPaid={beingPaidHere(snapshot, all, noted)} all={all} isNarrow={hasWork} />
            </Group>
            <div className="divide-y divide-hairline border-y border-hairline">
              {saved.length > 0 ? <SavedHere sales={saved} time={time} unpaid={unpaid} /> : null}
              <WhatWorks words={words} isOpen={isCut && all.length === 0} canDiscount={snapshot.canDiscount} since={since} />
            </div>
          </div>
        </div>
      ) : null}
      {paying && place?.at === 'pay' ? <PayHere key={place.id} tab={paying} /> : null}
    </div>
  );
}
