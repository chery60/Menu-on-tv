'use client';

import { TriangleAlert } from 'lucide-react';
import Link from 'next/link';
import { Busy, Feedback, primary, quiet, textLink } from '@/components/owner/ui';
import type { OrderingActions, OrderingSetup } from '../../setup-contract';
import { useRun } from './use-run';
import { UseThisDevice } from './use-this-device';

interface StatusProps {
  readonly restaurantId: string;
  readonly isOwner: boolean;
  readonly mode: OrderingSetup['mode'];
  readonly kitchenOn: boolean;
  /** False before the first kitchen display is set up, while the checklist is asking for one. */
  readonly hasDisplay: boolean;
  readonly dealOnTv: string | null;
  /** Orders nobody has started, and how many may wait before guests are held. */
  readonly waiting: number;
  readonly maxWaiting: number;
  readonly actions: Pick<OrderingActions, 'setOrderingModeAction' | 'useThisDeviceAction'>;
}

/** Whether guests can order right now, and the one thing to do if they can't. */
export function OrderingStatus({ restaurantId, isOwner, mode, kitchenOn, hasDisplay, dealOnTv, waiting, maxWaiting, actions }: StatusProps) {
  const pause = useRun();
  const paused = mode === 'paused';
  const live = !paused && kitchenOn;
  const full = live && waiting >= maxWaiting;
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
            <div className="mt-2 sm:pl-9">
              <UseThisDevice restaurantId={restaurantId} action={actions.useThisDeviceAction} />
            </div>
          ) : null}
        </div>
      ) : null}
      {full ? (
        <div role="alert" className="border-2 border-masala bg-masala-soft p-4 sm:p-5">
          <p className="flex items-start gap-3 text-lg leading-snug font-bold">
            <TriangleAlert className="mt-0.5 size-6 shrink-0" aria-hidden="true" />
            The kitchen is full, so guests are asked to hold on.
          </p>
          <p className="mt-1 sm:pl-9">
            {waiting} orders are waiting. Guests can order again by themselves once the kitchen starts some.
            {isOwner ? ' You can change the limit in the setup.' : ''}
          </p>
        </div>
      ) : null}
      <div className="flex flex-wrap items-center justify-between gap-3 border-y border-hairline py-3">
        <p className="flex items-center gap-2 font-semibold">
          <span aria-hidden="true" className={`size-2.5 shrink-0 rounded-full ${live && !full ? 'bg-chutney' : 'border-2 border-night'}`} />
          {paused ? 'Ordering is paused. Guests are sent to the counter.' : full ? 'Guests are waiting for room.' : live ? `Guests can order now.${waiting * 2 >= maxWaiting ? ` ${waiting} of ${maxWaiting} orders are waiting for the kitchen.` : ''}` : 'Ordering is on, waiting for a kitchen display.'}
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
