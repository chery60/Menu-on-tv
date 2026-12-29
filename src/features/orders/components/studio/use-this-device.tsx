'use client';

import { useState } from 'react';
import { Busy, Feedback, hint, primary } from '@/components/owner/ui';
import type { DeviceKind, OrderingActions } from '../../setup-contract';
import { Check } from './controls';
import { deviceUrl, openHere } from './this-device';
import { useRun } from './use-run';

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
 * Turns this device into a kitchen display or a kiosk. It asks who else uses the device first: a kitchen tablet left
 * signed in is the owner's account in everyone's hands. A kiosk is always signed out by the server.
 */
export function UseThisDevice({ restaurantId, kind = 'kitchen', name = 'Kitchen display', stationIds = null, another = false, sendTest, action }: UseThisDeviceProps) {
  const [shared, setShared] = useState(true);
  const { pending, state, run } = useRun();
  const kiosk = kind === 'kiosk';
  const open = (): void =>
    run(
      async () => {
        // An open display is what was asked for, so a test order that can't be sent doesn't stop it.
        await sendTest?.().catch(() => undefined);
        return deviceUrl(restaurantId, action, { kind, name, stationIds, signOut: kiosk || shared }, another);
      },
      ({ url }) => openHere(url, !kiosk && !shared),
    );
  return (
    <div>
      {kiosk ? <p className="mb-3 font-semibold">This tablet will be signed out of your account.</p> : <Check name="Other people use this device. Sign me out here." checked={shared} onChange={setShared} />}
      {!kiosk && !shared ? <p className={`${hint} mb-2`}>You stay signed in, so keep this device to yourself.</p> : null}
      <button type="button" className={`${primary} w-full sm:w-auto`} onClick={open} disabled={pending || !name.trim()}>
        <Busy pending={pending}>Use this device</Busy>
      </button>
      <Feedback state={state} />
    </div>
  );
}
