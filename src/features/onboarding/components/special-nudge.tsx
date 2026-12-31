'use client';

import { useEffect, useRef, useState } from 'react';
import { answerSpecialNudgeAction } from '@/app/studio/actions';
import { editMenuAction } from '@/app/studio/menu/actions';
import { Busy, card, Feedback, heading, primary, quiet, type Notice } from '@/components/owner/ui';
import { SpecialPicker } from '@/features/menu/components/special-card';
import type { Menu } from '@/features/menu/schema';

const OFFLINE: Notice = { status: 'error', message: 'You seem to be offline. Check the connection and try again.' };

/** Once, when the first TV is on air (MT-34): the good news, and the one thing worth doing next. Either answer ends it for good. */
export function SpecialNudge({ menu, today }: { readonly menu: Menu; readonly today: string }) {
  const [picking, setPicking] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const [notice, setNotice] = useState<Notice>({ status: 'idle' });

  // It arrives by itself, above the step where the TV was connected. Bring it into view, unless a field is in use.
  const title = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (document.activeElement !== document.body || window.scrollY === 0) return;
    title.current?.focus({ preventScroll: true });
    title.current?.scrollIntoView({ block: 'start' });
  }, []);

  const answer = async (): Promise<void> => {
    setLeaving(true);
    setNotice(await answerSpecialNudgeAction().catch(() => OFFLINE));
    setLeaving(false);
  };
  const pick = async (itemId: string): Promise<boolean> => {
    const saved = await editMenuAction({ type: 'set-special', itemId }).catch(() => null);
    if (!saved?.ok) {
      setNotice(saved ? { status: 'error', message: saved.message ?? 'That didn’t save. Try again.' } : OFFLINE);
      return false;
    }
    await answer();
    return true;
  };

  return (
    <section aria-labelledby="nudge-title" className={`${card} border-chutney-deep`}>
      <h2 id="nudge-title" ref={title} tabIndex={-1} className={`${heading} scroll-mt-24 outline-none`}>
        Your menu is on your TV.
      </h2>
      <p className="mt-3 font-semibold">Add today’s special?</p>
      <p className="mt-0.5 max-w-[44rem] text-night-soft">Pick one dish and it plays first on every TV until midnight.</p>
      <div className="mt-5 flex flex-wrap gap-3">
        <button type="button" className={`${primary} w-full sm:w-auto`} onClick={() => setPicking(true)} disabled={leaving}>
          Pick today’s special
        </button>
        <button type="button" className={`${quiet} h-12 w-full sm:w-auto`} onClick={() => void answer()} disabled={leaving}>
          <Busy pending={leaving}>Not now</Busy>
        </button>
      </div>
      <Feedback state={notice} />
      {picking ? <SpecialPicker menu={menu} today={today} currentId={null} onPick={pick} onClose={() => setPicking(false)} /> : null}
    </section>
  );
}
