'use client';

import { ArrowRight } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { startTransition, useEffect, useRef, useState } from 'react';
import { IDLE } from '@/app/studio/action-state';
import { card, label, textLink } from '@/components/owner/ui';
import { rupees } from '@/features/orders/components/guest/cart';
import { newOrderSecret } from '@/features/orders/components/guest/order-api';
import { useCutWords } from '@/features/orders/components/offline/cut-words';
import { useRun } from '@/features/orders/components/studio/use-run';
import { useInternet, useSales } from '@/features/orders/offline';
import type { Drawer, ShiftActions, ShiftActionState, ShiftResult } from '../contract';
import { onDeviceNow } from '../on-device';
import { CashSheet, type CashWay } from './cash-sheet';
import { CountCash } from './count-cash';
import { OpenShift } from './open-shift';
import { ShiftResultView } from './shift-result';
import { differenceText } from './shift-sum';
import { StartShift } from './start-shift';
import type { DrawerWords } from './words';

type Save = 'start' | 'cash' | 'count' | 'end';
/** Which count is being made. It is over as soon as the drawer has moved on. */
interface Counting {
  readonly shiftId: string;
  readonly after: 0 | 1 | 2;
  readonly why: string;
}

const countOf = (drawer: Drawer): 0 | 1 | 2 => (drawer.status === 'counted' ? drawer.count : 0);

function waitsText(cut: string | null, waiting: number): string | null {
  if (cut) return `${cut}. You can end the shift once it’s back.`;
  if (waiting === 0) return null;
  return waiting === 1 ? '1 sale on this device isn’t sent yet. You can end the shift once it is.' : `${waiting} sales on this device aren’t sent yet. You can end the shift once they are.`;
}

function LastShift({ last, says }: { readonly last: ShiftResult; readonly says: string }) {
  return (
    <section aria-labelledby="last-title" className={card}>
      <p className={label}>The last shift</p>
      <h2 id="last-title" className="tabular mt-2 font-display text-[2rem] leading-none">
        {differenceText(last, rupees)}
      </h2>
      <p className="mt-3">
        {says}. {last.staysPaise === null ? 'Nobody said what stayed in the drawer.' : `${rupees(last.staysPaise)} stayed in the drawer.`}
      </p>
      <Link href={`/studio/bills/shifts/${last.shiftId}`} className={`${textLink} mt-1 inline-flex min-h-11 items-center gap-2`}>
        See how it adds up
        <ArrowRight className="size-4" aria-hidden="true" />
      </Link>
    </section>
  );
}

/**
 * The drawer: start a shift, put cash in and out, count, and say what stays (MT-118). It stays in place while the drawer
 * goes from one to the next, so what someone has to be told isn't lost when the page is read again.
 */
export function DrawerDesk({ drawer, words, actions }: { readonly drawer: Drawer; readonly words: DrawerWords; readonly actions: ShiftActions }) {
  const router = useRouter();
  const { pending, state, run } = useRun();
  const [asked, setAsked] = useState<Save | null>(null);
  const [told, setTold] = useState<string | null>(null);
  const [cash, setCash] = useState<CashWay | null>(null);
  const [counting, setCounting] = useState<Counting | null>(null);
  // The same key until we have an answer, also when the amount was changed since: the server then says the first one was saved.
  const key = useRef('');
  const place = useRef<HTMLDivElement>(null);
  const sales = useSales();
  const isCut = useInternet() === false;
  const { what } = useCutWords();

  const isCounting = counting !== null && drawer.status !== 'none' && counting.shiftId === drawer.shiftId && counting.after === countOf(drawer);
  const stage = `${drawer.status} ${drawer.status === 'none' ? (drawer.last?.shiftId ?? '') : drawer.shiftId} ${countOf(drawer)} ${isCounting}`;
  const shown = useRef({ stage, told });
  useEffect(() => {
    if (shown.current.stage === stage && shown.current.told === told) return;
    shown.current = { stage, told };
    // The count's box takes the focus itself.
    if (!isCounting) (place.current?.querySelector<HTMLElement>('[data-told]') ?? place.current?.querySelector<HTMLElement>('[data-drawer-title]'))?.focus();
  }, [stage, told, isCounting]);

  function save(what: Save, send: (key: string) => Promise<ShiftActionState>, done?: string): void {
    setAsked(what);
    setTold(null);
    key.current ||= newOrderSecret();
    run(async () => {
      const answer = await send(key.current);
      if (answer.status === 'ok' || answer.isStale) key.current = '';
      if (!answer.isStale) return answer;
      startTransition(() => {
        setTold(answer.message ?? null);
        setCash(null);
        setCounting(null);
        router.refresh();
      });
      return IDLE;
    }, () =>
      startTransition(() => {
        setTold(done ?? null);
        setCash(null);
      }),
    );
  }
  const stateOf = (what: Save) => (asked === what ? state : IDLE);
  const openCash = (way: CashWay): void => {
    setAsked(null);
    setTold(null);
    setCash(way);
  };
  const count = (next: Omit<Counting, 'shiftId'>, shiftId: string): void => {
    setAsked(null);
    setTold(null);
    setCounting({ ...next, shiftId });
  };

  return (
    <div ref={place}>
      {told ? (
        <p role="status" data-told tabIndex={-1} className="mb-6 max-w-xl border-l-4 border-night bg-page p-3 font-semibold outline-none!">
          {told}
        </p>
      ) : null}
      {stageView()}
      {cash && drawer.status === 'open' ? (
        <CashSheet way={cash} pending={pending} state={stateOf('cash')} onClose={() => setCash(null)} onSave={(move) => save('cash', (key) => actions.moveCashAction({ key, shiftId: drawer.shiftId, kind: cash, ...move }), `${rupees(move.paise)} ${cash === 'in' ? 'put in' : 'taken out'}. ${move.reason}.`)} />
      ) : null}
    </div>
  );

  function stageView() {
    if (drawer.status !== 'none' && isCounting) {
      const { shiftId, startedAt, startPaise } = drawer;
      return (
        <CountCash
          startPaise={startPaise}
          isAgain={counting.after > 0}
          pending={pending}
          state={stateOf('count')}
          onBack={() => setCounting(null)}
          onCount={(countedPaise) => save('count', (key) => actions.countShiftAction({ key, shiftId, countedPaise, onDevice: onDeviceNow(sales, startedAt), ...(counting.after > 0 ? { again: { why: counting.why } } : {}) }))}
        />
      );
    }
    const start = (says?: string, over?: string) => (
      <StartShift
        leftPaise={drawer.status === 'open' ? null : drawer.leftPaise}
        cashSince={drawer.status === 'open' || drawer.cashSince}
        says={says}
        pending={pending && asked === 'start'}
        state={stateOf('start')}
        onStart={(cashPaise) => save('start', (key) => actions.startShiftAction({ key, cashPaise, over }))}
      />
    );
    if (drawer.status === 'none') {
      return (
        <div className="grid items-start gap-6 lg:grid-cols-2">
          {start()}
          {drawer.last ? <LastShift last={drawer.last} says={words.says} /> : null}
        </div>
      );
    }
    if (drawer.status === 'counted') {
      const { shiftId, count: last, startPaise, countedPaise, canCountAgain, result } = drawer;
      return (
        <div className="grid gap-6">
          {words.isFromBefore ? start(`${words.shift} was counted, but nobody said what stays in the drawer. Count what’s there now, and start yours.`) : null}
          <ShiftResultView
            // A second count is another question: what was typed for the first one doesn't stay under it.
            key={last}
            result={result}
            startPaise={startPaise}
            countedPaise={countedPaise}
            says={words.says}
            pending={pending}
            state={stateOf('end')}
            onCountAgain={canCountAgain ? (why) => count({ after: last, why }, shiftId) : null}
            onEnd={({ paise, why }) => save('end', (key) => actions.endShiftAction({ key, shiftId, count: last, staysPaise: paise, why }), `The shift is done. ${rupees(paise)} stays in the drawer.`)}
          />
        </div>
      );
    }
    const { shiftId, moves } = drawer;
    return (
      <div className="grid items-start gap-6 lg:grid-cols-2">
        {words.isFromBefore ? start(`${words.shift} wasn’t counted. You can still start yours: count what’s there now.`, shiftId) : null}
        <OpenShift
          title={words.isFromBefore ? `Still on ${words.shift.replace(/^[TY]/, (letter) => letter.toLowerCase())}?` : 'The shift is open.'}
          says={words.says}
          moves={moves}
          moveWords={words.moves}
          onCash={openCash}
          waits={waitsText(isCut ? what : null, onDeviceNow(sales, drawer.startedAt).waiting)}
          isSecond={words.isFromBefore}
          onEnd={() => count({ after: 0, why: '' }, shiftId)}
        />
      </div>
    );
  }
}
