'use client';

import { AskFirst } from '@/features/orders/components/studio/controls';
import { timeOf } from '@/features/orders/components/offline/words';
import type { ActionState } from '@/app/studio/action-state';
import type { CounterRow } from '@/features/counter/contract';

export interface CountersProps {
  readonly counters: readonly CounterRow[];
  readonly timeZone: string;
  /** The server's clock, so both sides write the same. */
  readonly now: string;
  readonly stop: (counterId: string) => Promise<ActionState>;
}

const STOP_SAYS =
  'Stop this counter? Once it’s online, nobody can get in there. Sales it hasn’t sent yet stay on it. To record them, an owner or a manager signs in on that tablet and checks each one. If it has no internet now, it can still take orders and payments until it’s back online. Those wait for the same check. For 7 days after that, so does every sale made on it without internet, your own too.';

/** The browsers that are a shared counter, so a lost one can be shut out (MT-118). They have no names: the two times tell them apart. */
export function Counters({ counters, timeZone, now, stop }: CountersProps) {
  if (counters.length === 0) return null;
  const time = (at: string): string => timeOf(at, timeZone, new Date(now));
  return (
    <div className="mt-6">
      <h3 className="font-semibold">{counters.length === 1 ? 'In use now' : `${counters.length} in use now`}</h3>
      <ul className="mt-2 divide-y divide-hairline border-y border-hairline">
        {counters.map(({ counterId, createdAt, usedAt, trouble }) => (
          <li key={counterId} className="flex flex-col items-start gap-2 py-3 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
            <div className="min-w-0">
              <p className="font-semibold">{usedAt ? `Last used at ${time(usedAt)}` : 'Not used yet'}</p>
              <p className="text-sm text-night-soft">Set up at {time(createdAt)}</p>
              {trouble ? (
                <p className="mt-0.5 flex items-start gap-2 text-sm font-semibold">
                  <span aria-hidden="true" className="mt-1.5 size-2 shrink-0 bg-masala" />
                  {trouble}
                </p>
              ) : null}
            </div>
            <AskFirst label="Stop this counter" question={STOP_SAYS} yes="Yes, stop it" action={() => stop(counterId)} />
          </li>
        ))}
      </ul>
    </div>
  );
}
