'use client';

import { Delete } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';

const PIN_LENGTH = 4;
const KEYS = ['1', '2', '3', '4', '5', '6', '7', '8', '9'] as const;
/** Grows with the screen's height, so the pad fits a small phone and a short tablet without scrolling. */
const key = 'grid h-[clamp(3.5rem,11.5dvh,5.5rem)] place-items-center bg-page font-display text-[1.9rem] leading-none text-night touch-manipulation select-none hover:bg-telly-soft active:bg-chilli focus-visible:z-10';

interface PinPadProps {
  /** Whose PIN, for a screen reader. */
  readonly label: string;
  /** What is said under the squares. The line is always there, so no key moves. */
  readonly says?: string;
  readonly pending?: boolean;
  /** The fourth digit sends it: there is no OK. */
  readonly onPin: (pin: string) => void;
}

/** Four digits on large keys, or a real keyboard. The digits are never shown or read out. */
export function PinPad({ label, says = '', pending = false, onPin }: PinPadProps) {
  const [typed, setTyped] = useState('');
  const pad = useRef<HTMLDivElement>(null);
  useEffect(() => pad.current?.focus(), []);

  const add = (digit: string): void => {
    if (pending || typed.length === PIN_LENGTH) return;
    const next = typed + digit;
    // The squares are empty again for the next try, or for typing a new PIN once more.
    setTyped(next.length === PIN_LENGTH ? '' : next);
    if (next.length === PIN_LENGTH) onPin(next);
  };
  const back = (): void => setTyped(typed.slice(0, -1));
  const filled = pending ? PIN_LENGTH : typed.length;

  return (
    <div
      ref={pad}
      // In a sheet, which would give the keyboard to its title.
      data-autofocus
      role="group"
      tabIndex={-1}
      aria-label={label}
      className="outline-none!"
      onKeyDown={(event) => {
        if (event.ctrlKey || event.metaKey || event.altKey) return;
        if (/^\d$/.test(event.key)) add(event.key);
        else if (event.key === 'Backspace') back();
      }}
    >
      <div aria-hidden="true" className="flex gap-3">
        {Array.from({ length: PIN_LENGTH }, (_, index) => (
          <span key={index} className={`size-10 border-2 ${index < filled ? 'border-page bg-page' : 'border-page/50'}`} />
        ))}
      </div>
      <p role="status" className="sr-only">
        {filled === 0 ? '' : `${filled} of ${PIN_LENGTH} digits.`}
      </p>
      <p role="status" className="flex min-h-12 items-center py-1.5 leading-tight font-semibold text-page">
        {says}
      </p>
      <div className="grid grid-cols-3 gap-px border border-page/40 bg-night/30">
        {KEYS.map((digit) => (
          <button key={digit} type="button" className={key} onClick={() => add(digit)}>
            {digit}
          </button>
        ))}
        <span className="bg-night" />
        <button type="button" className={key} onClick={() => add('0')}>
          0
        </button>
        <button type="button" disabled={typed === ''} className={`${key} bg-night! text-page! hover:bg-night-soft! disabled:text-page/40!`} onClick={back} aria-label="Delete the last digit">
          <Delete className="size-7" aria-hidden="true" />
        </button>
      </div>
    </div>
  );
}
