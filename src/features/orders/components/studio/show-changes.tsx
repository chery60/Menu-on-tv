'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useLayoutEffect, useRef, useState, useTransition } from 'react';
import { Busy, Feedback, primary } from '@/components/owner/ui';
import { rupees } from '../guest/cart';
import { focusOn, isLost } from '../offline/use-goes-on';
import { reachable } from './use-fresh';

/** A tap this soon after the news was on its way before it. */
export const LATE_TAP_MS = 500;

export interface Changes {
  /** `behind`: refused, so the page may not be what we have. `shown`: it is now. */
  readonly stage: 'none' | 'behind' | 'failed' | 'shown';
  readonly isLoading: boolean;
  readonly refused: () => void;
  readonly clear: () => void;
  readonly show: () => void;
}

/** After a refusal: the page as it is now, when someone asks for it. By itself it never refreshes under what is typed. */
export function useChanges(): Changes {
  const router = useRouter();
  const [stage, setStage] = useState<Changes['stage']>('none');
  const [isLoading, start] = useTransition();
  return {
    stage,
    isLoading,
    refused: () => setStage('behind'),
    clear: () => setStage('none'),
    show: () =>
      start(async () => {
        const can = await reachable();
        // In one go with the new page, so an old total is never called new.
        start(() => {
          if (can) router.refresh();
          setStage(can ? 'shown' : 'failed');
        });
      }),
  };
}

/** What a refusal says to look at, which is on the page by then. Why it was refused stays true. */
const TO_CHECK = /(?:^(?:This order|The total) is now \S+ )?Check (?:the new total|it), then [^.]+\.$/;

/** What is true once the page is up to date. */
export const totalNews = (message: string, beforePaise: number, nowPaise: number): string =>
  `${message.replace(TO_CHECK, '')} ${nowPaise === beforePaise ? `The total is still ${rupees(nowPaise)}.` : `This is the new total, ${rupees(nowPaise)}. It was ${rupees(beforePaise)}.`}`.replace(/\s+/g, ' ').trim();

/** Why it was refused and the way to see what changed, above the button for the old amount. `news`: what to say instead once that is on the page. */
export function ShowChanges({ changes: { stage, isLoading, show }, message, news }: { readonly changes: Changes; readonly message: string; readonly news: string | null }) {
  const said = useRef<HTMLParagraphElement>(null);
  const isShown = news !== null;
  const button = useRef<HTMLButtonElement>(null);
  const place = useRef<DOMRect | null>(null);
  useLayoutEffect(() => {
    if (button.current) place.current = button.current.getBoundingClientRect();
  });
  // With an order fewer on the page, the button that takes the money is where this one was. A second tap here isn't for it.
  useLayoutEffect(() => {
    if (!isShown) return;
    const drop = (event: MouseEvent): void => {
      const at = place.current;
      if (!at || event.clientX <= at.left || event.clientX >= at.right || event.clientY <= at.top || event.clientY >= at.bottom) return;
      event.preventDefault();
      event.stopPropagation();
    };
    window.addEventListener('click', drop, true);
    const over = setTimeout(() => window.removeEventListener('click', drop, true), LATE_TAP_MS);
    return () => {
      clearTimeout(over);
      window.removeEventListener('click', drop, true);
    };
  }, [isShown]);
  // The button that was tapped is gone, or was off while we waited: carry on from what came of it.
  useEffect(() => {
    if (!isLost()) return;
    if (isShown) focusOn(said.current);
    else button.current?.focus({ preventScroll: true });
  }, [isShown]);
  return (
    <div className="mb-4">
      <div role="status">
        {isShown ? (
          <p ref={said} className="border-l-4 border-masala bg-masala-soft px-4 py-3 font-semibold outline-none">
            {news}
          </p>
        ) : isLoading ? (
          <span className="sr-only">Getting what changed.</span>
        ) : null}
      </div>
      {isShown ? null : (
        <>
          <Feedback state={{ status: 'error', message }} />
          <button ref={button} type="button" className={`${primary} mt-3 w-full aria-disabled:cursor-wait aria-disabled:opacity-70`} aria-disabled={isLoading} onClick={() => (isLoading ? undefined : show())}>
            <Busy pending={isLoading}>{isLoading ? 'Getting what changed' : 'Show what changed'}</Busy>
          </button>
          {stage === 'failed' && !isLoading ? <Feedback state={{ status: 'error', message: 'We can’t get it now. Check the internet, then try again.' }} /> : null}
        </>
      )}
    </div>
  );
}
