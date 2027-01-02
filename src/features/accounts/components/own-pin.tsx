'use client';

import { useState } from 'react';
import type { ActionState } from '@/app/studio/action-state';
import { card, heading, quiet } from '@/components/owner/ui';
import { Sheet } from '@/features/menu/components/sheet';
import { PickPin } from './pick-pin';

type PickMyPin = (pin: string) => Promise<ActionState>;

/** One's own PIN, typed twice, in a sheet. Only from one's own sign-in (MT-118). */
export function OwnPinSheet({ title, pick, onPicked, onClose }: { readonly title: string; readonly pick: PickMyPin; readonly onPicked: () => void; readonly onClose: () => void }) {
  return (
    <Sheet title={title} onClose={onClose}>
      <div className="-mx-5 -mt-4 -mb-6 bg-night px-5 pt-5 pb-6 text-page">
        <PickPin
          onPick={async (pin) => {
            const saved = await pick(pin).catch(() => null);
            if (saved?.status !== 'ok') return saved?.message ?? 'That didn’t work. Check the internet, then try again.';
            onPicked();
            return null;
          }}
        />
      </div>
    </Sheet>
  );
}

/** For everyone who can't open People, on the Restaurant page. */
export function OwnPin({ pick }: { readonly pick: PickMyPin }) {
  const [isOpen, setIsOpen] = useState(false);
  const [isPicked, setIsPicked] = useState(false);
  return (
    <section aria-labelledby="own-pin-title" className={card}>
      <h2 id="own-pin-title" className={heading}>
        Your PIN.
      </h2>
      <p className="mt-2 max-w-[44rem] text-night-soft">For the shared counter: you tap your name there and type it. Change it if someone else may know it.</p>
      <button type="button" className={`${quiet} mt-4 h-12`} onClick={() => setIsOpen(true)}>
        Pick a new PIN
      </button>
      <p role="status" className="font-semibold">
        {isPicked ? <span className="mt-3 block">Your new PIN works now. The old one doesn’t.</span> : null}
      </p>
      {isOpen ? (
        <OwnPinSheet
          title="Pick a new PIN"
          pick={pick}
          onClose={() => setIsOpen(false)}
          onPicked={() => {
            setIsOpen(false);
            setIsPicked(true);
          }}
        />
      ) : null}
    </section>
  );
}
