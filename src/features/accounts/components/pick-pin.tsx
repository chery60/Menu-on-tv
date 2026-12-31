'use client';

import { useState } from 'react';
import { PinPad } from './pin-pad';

/** A PIN of their own, typed twice, on night ground (MT-118). `onPick` answers null when it was taken, or why it can't be this one. */
export function PickPin({ onPick }: { readonly onPick: (pin: string) => Promise<string | null> }) {
  const [first, setFirst] = useState<string | null>(null);
  const [says, setSays] = useState('');
  const [pending, setPending] = useState(false);
  const again = (why: string): void => {
    setFirst(null);
    setSays(why);
  };
  const typed = async (pin: string): Promise<void> => {
    setSays('');
    if (first === null) return setFirst(pin);
    if (first !== pin) return again('Those two weren’t the same. Pick one again.');
    setPending(true);
    const why = await onPick(pin).catch(() => 'We got no answer. Check the internet, then try again.');
    setPending(false);
    if (why) again(why);
  };
  return (
    <>
      <p role="status" className="mb-3 text-lg font-semibold">
        {first === null ? 'Pick your own PIN: four digits only you know.' : 'Type it once more.'}
      </p>
      <PinPad label={first === null ? 'Your own PIN' : 'Your own PIN, once more'} says={says} pending={pending} onPin={(pin) => void typed(pin)} />
    </>
  );
}
