'use client';

import { useState } from 'react';
import { Busy, Feedback, hint, primary, quiet } from '@/components/owner/ui';
import type { DeviceKind, OrderingActions } from '../../setup-contract';
import { UnsentWarning, useForget, useUnsent } from '../offline/sign-out';
import { deviceUrl, openHere } from './this-device';
import { useRun } from './use-run';

/** Guests hold a kiosk, so neither of its buttons stands out: staying signed in must be a choice. */
const equal = `${quiet} h-12!`;

interface UseThisDeviceProps {
  readonly restaurantId: string;
  readonly kind?: DeviceKind;
  readonly name?: string;
  readonly stationIds?: readonly string[] | null;
  /** Make another one, even if this browser already has a display of its own. */
  readonly another?: boolean;
  /** Sent first, while the owner is still signed in, so the display opens with something to try. */
  readonly sendTest?: OrderingActions['sendTestOrderAction'];
  readonly action: OrderingActions['useThisDeviceAction'];
}

/**
 * Turns this device into a kitchen display or a kiosk. Signing out reaches every tab of the browser, so the owner
 * chooses it by name each time: a ticked box or a rule of ours would throw them out of the tab they work in.
 */
export function UseThisDevice({ restaurantId, kind = 'kitchen', name = 'Kitchen display', stationIds = null, another = false, sendTest, action }: UseThisDeviceProps) {
  const { pending, state, run } = useRun();
  const [leaving, setLeaving] = useState(false);
  const [asking, setAsking] = useState(false);
  const unsent = useUnsent();
  const forget = useForget();
  const kiosk = kind === 'kiosk';
  const open = (signOut: boolean): void => {
    setLeaving(signOut);
    run(
      async () => {
        // An open display is what was asked for, so a test order that can't be sent doesn't stop it.
        await sendTest?.().catch(() => undefined);
        if (signOut) forget();
        return deviceUrl(restaurantId, action, { kind, name, stationIds, signOut }, another);
      },
      ({ url }) => openHere(url, !signOut),
    );
  };
  const disabled = pending || !name.trim();
  return (
    <div>
      <p className={hint}>
        {kiosk ? 'Just trying it? Stay signed in. Leaving it with guests? Sign out, or they could open your account.' : 'Your own device? Stay signed in. Shared with the kitchen? Sign out, or they could open your account.'} Signing out covers every tab in this browser.
      </p>
      <div className="mt-3 flex flex-col gap-2 sm:flex-row sm:flex-wrap">
        <button type="button" className={kiosk ? equal : primary} onClick={() => open(false)} disabled={disabled}>
          <Busy pending={pending && !leaving}>Open it and stay signed in</Busy>
        </button>
        <button type="button" className={equal} onClick={() => (unsent > 0 ? setAsking(true) : open(true))} disabled={disabled}>
          <Busy pending={pending && leaving}>Open it and sign me out</Busy>
        </button>
      </div>
      <Feedback state={state} />
      {asking ? (
        <UnsentWarning count={unsent} onStay={() => setAsking(false)}>
          <button
            type="button"
            className={equal}
            onClick={() => {
              setAsking(false);
              open(true);
            }}
          >
            Open it and sign me out
          </button>
        </UnsentWarning>
      ) : null}
    </div>
  );
}
