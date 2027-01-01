'use client';

import { useEffect, useRef, type ReactNode } from 'react';
import { BrandLogo, BrandMark } from '@/components/brand/brand-mark';
import { WhoSells } from '@/features/accounts/components/who-sells';
import { CounterKeeper, useCounterMenu, useInternet } from '../../offline';
import { useCutWords } from './cut-words';
import { OrderHere } from './order-here';
import { Mark } from './owner-bar';
import { Start, Title } from './start';
import { focusOn, isLost } from './use-goes-on';
import { usePlace } from './use-place';

function Internet() {
  const online = useInternet();
  const { what } = useCutWords();
  return (
    <p role="status" className="ml-auto flex items-center gap-2 text-sm leading-tight font-bold sm:text-[0.95rem]">
      <Mark tone={online === null ? 'night' : online ? 'chutney' : 'chilli'} />
      {online === null ? 'Checking the internet' : online ? 'Internet is on' : what}
    </p>
  );
}

function Here(): ReactNode {
  const menu = useCounterMenu();
  const { isHere, place } = usePlace();
  const view = isHere ? (place?.at ?? 'start') : null;
  const last = useRef<string | null>(null);
  // Another view starts at its heading. What was just kept and a payment take the keyboard themselves.
  useEffect(() => {
    if (last.current && view !== 'kept' && view !== 'pay' && isLost()) focusOn(document.querySelector<HTMLElement>('main h1'));
    last.current = view;
  }, [view]);
  // The page is kept as it was built, so what this device holds shows only once it runs.
  if (!isHere) return <Title>Sell without internet.</Title>;
  if (place?.at === 'order') return menu ? <OrderHere menu={menu} /> : <Start place={null} />;
  return <Start place={place} />;
}

/** The owner app when there is no internet: orders, payments and paper from this device alone (MT-115, ADR-014). */
export function OfflineCounter() {
  return (
    <div className="site min-h-dvh">
      <CounterKeeper />
      <header className="sticky top-0 z-30 border-b border-hairline bg-mist/90 backdrop-blur">
        <div className="mx-auto flex h-14 max-w-[1100px] items-stretch border-x border-hairline sm:h-16">
          <div className="flex min-w-0 flex-1 items-center gap-3 pr-3 pl-4 sm:px-6">
            {/* Beside Switch there is no room for our name as well on a phone, and what is wrong matters more. */}
            <BrandMark className="size-7 shrink-0 sm:hidden" />
            <BrandLogo className="max-sm:hidden" />
            <Internet />
          </div>
          <WhoSells />
        </div>
      </header>
      <main className="mx-auto max-w-[1100px] px-4 pt-6 pb-16 sm:px-6 sm:pt-10">
        <Here />
      </main>
    </div>
  );
}
