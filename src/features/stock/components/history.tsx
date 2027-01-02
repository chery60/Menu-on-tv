import { card, heading } from '@/components/owner/ui';
import { listDate } from '@/features/orders/components/sales/words';
import type { StockMovement, StockUnit } from '../contract';
import { movementText } from './words';

const timeText = (at: string, timeZone: string): string => new Intl.DateTimeFormat('en-IN', { timeZone, hour: 'numeric', minute: '2-digit' }).format(new Date(at));

/** The last 30 days, a day at a time: what came in, what went, and who said so. */
export function History({ movements, unit, today, timeZone }: { readonly movements: readonly StockMovement[]; readonly unit: StockUnit; readonly today: string; readonly timeZone: string }) {
  const days = [...new Set(movements.map(({ day }) => day))];
  return (
    <section aria-labelledby="history-title" className={card}>
      <h2 id="history-title" className={heading}>
        The last 30 days.
      </h2>
      {days.length === 0 ? <p className="mt-2 text-night-soft">Nothing yet. What you buy, waste, count and sell shows here.</p> : null}
      {days.map((day) => (
        <div key={day} className="mt-5 border-t border-hairline pt-3">
          <h3 className="font-semibold">{day === today ? 'Today' : listDate(day)}</h3>
          <ul className="mt-1">
            {movements
              .filter((movement) => movement.day === day)
              .map((movement) => {
                const { what, amount } = movementText(movement, unit);
                return (
                  <li key={movement.kind === 'used' ? 'used' : movement.id} className="flex items-baseline justify-between gap-4 py-1.5">
                    <span className="min-w-0 break-words">
                      {what}
                      {movement.kind === 'used' ? null : (
                        <span className="text-sm text-night-dim">
                          {' '}
                          {timeText(movement.at, timeZone)}, {movement.who}
                        </span>
                      )}
                    </span>
                    <span className="shrink-0 font-semibold tabular-nums">{amount}</span>
                  </li>
                );
              })}
          </ul>
        </div>
      ))}
    </section>
  );
}
