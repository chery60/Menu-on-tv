'use client';

import { card, heading, textLink } from '@/components/owner/ui';
import { Toggle } from '@/features/orders/components/studio/controls';
import type { OrderingActions } from '@/features/orders/setup-contract';
import type { PickupActions, PickupDesk } from '../contract';

/** Which TVs show ready numbers, and whether guests are told how long it takes (MT-40). Owners only. */

interface ReadyNumbersSwitchProps {
  readonly screenId: string;
  readonly on: boolean;
  readonly name?: string;
  readonly action: PickupActions['setReadyNumbersAction'];
}

export function ReadyNumbersSwitch({ screenId, on, name = 'Show ready numbers', action }: ReadyNumbersSwitchProps) {
  return <Toggle name={name} line="Takeaway orders to collect, along the bottom. The menu gets a little less room." on={on} action={(next) => action(screenId, next)} />;
}

interface PickupSettingsProps {
  readonly screens: PickupDesk['screens'];
  readonly tellWait: boolean;
  readonly setReadyNumbers: PickupActions['setReadyNumbersAction'];
  readonly updateOrdering: OrderingActions['updateOrderingAction'];
}

export function PickupSettings({ screens, tellWait, setReadyNumbers, updateOrdering }: PickupSettingsProps) {
  return (
    <section aria-labelledby="pickup-title" className={card}>
      <h2 id="pickup-title" className={heading}>
        Ready numbers and waiting times.
      </h2>
      {screens.length === 0 ? (
        <p className="mt-2 max-w-[44rem] text-night-soft">
          Your TV can show which orders are ready to collect.{' '}
          <a href="/studio/tvs" className={textLink}>
            Connect a TV
          </a>{' '}
          first.
        </p>
      ) : null}
      <ul className="mt-2 divide-y divide-hairline border-b border-hairline">
        {screens.map(({ id, name, readyNumbers }) => (
          <ReadyNumbersSwitch key={id} screenId={id} on={readyNumbers} name={`Show ready numbers on ${name}`} action={setReadyNumbers} />
        ))}
        <Toggle name="Tell guests how long it takes" line="On their phone, and on these TVs when it’s busy. From how long your orders took in the last two hours." on={tellWait} action={(next) => updateOrdering({ tellWait: next })} />
      </ul>
    </section>
  );
}
