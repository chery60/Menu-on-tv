'use client';

import { TriangleAlert } from 'lucide-react';
import Link from 'next/link';
import { Busy, Feedback, primary, quiet, textLink } from '@/components/owner/ui';
import type { OrderingActions, OrderingSetup } from '../../setup-contract';
import { deviceUrl, openHere } from './this-device';
import { useRun } from './use-run';

interface StatusProps {
  readonly restaurantId: string;
  readonly isOwner: boolean;
  readonly mode: OrderingSetup['mode'];
  readonly kitchenOn: boolean;
  /** False before the first kitchen display is set up, while the checklist is asking for one. */
  readonly hasDisplay: boolean;
  readonly dealOnTv: string | null;
  readonly actions: Pick<OrderingActions, 'setOrderingModeAction' | 'useThisDeviceAction'>;
}

/** Whether guests can order right now, and the one thing to do if they can't. */
export function OrderingStatus({ restaurantId, isOwner, mode, kitchenOn, hasDisplay, dealOnTv, actions }: StatusProps) {
  const pause = useRun();
  const here = useRun();
  const paused = mode === 'paused';
  const live = !paused && kitchenOn;
  return (
    <div className="space-y-3">
      {!kitchenOn && !paused && hasDisplay ? (
        <div role="alert" className="border-2 border-masala bg-masala-soft p-4 sm:p-5">
          <p className="flex items-start gap-3 text-lg leading-snug font-bold">
            <TriangleAlert className="mt-0.5 size-6 shrink-0" aria-hidden="true" />
            No kitchen display is on, so guests can’t order.
          </p>
          <p className="mt-1 sm:pl-9">Open the kitchen display again and keep it on screen. Guests can order again within seconds.</p>
          {isOwner ? (
            <button
              type="button"
              className={`${primary} mt-3 w-full sm:ml-9 sm:w-auto`}
              disabled={here.pending}
              onClick={() => here.run(() => deviceUrl(restaurantId, actions.useThisDeviceAction, { kind: 'kitchen', name: 'Kitchen display', stationIds: null }), ({ url }) => openHere(url))}
            >
              <Busy pending={here.pending}>Use this device</Busy>
            </button>
          ) : null}
          <Feedback state={here.state} />
        </div>
      ) : null}
      <div className="flex flex-wrap items-center justify-between gap-3 border-y border-hairline py-3">
        <p className="flex items-center gap-2 font-semibold">
          <span aria-hidden="true" className={`size-2.5 shrink-0 rounded-full ${live ? 'bg-chutney' : 'border-2 border-night'}`} />
          {paused ? 'Ordering is paused. Guests are sent to the counter.' : live ? 'Guests can order now.' : 'Ordering is on, waiting for a kitchen display.'}
        </p>
        <button type="button" className={paused ? primary : quiet} disabled={pause.pending} onClick={() => pause.run(() => actions.setOrderingModeAction(paused ? 'on' : 'paused'))}>
          <Busy pending={pause.pending}>{paused ? 'Take orders again' : 'Pause ordering'}</Busy>
        </button>
      </div>
      <Feedback state={pause.state.status === 'error' ? pause.state : { status: 'idle' }} />
      {dealOnTv ? (
        <p className="border-l-4 border-night bg-telly-soft p-4">
          Your TV is showing <strong>{dealOnTv}</strong>, but orders charge the menu price. Give guests the deal price at the counter
          {isOwner ? (
            <>
              , or{' '}
              <Link href="/studio/promos" className={textLink}>
                change it in Promos
              </Link>
            </>
          ) : null}
          .
        </p>
      ) : null}
    </div>
  );
}
