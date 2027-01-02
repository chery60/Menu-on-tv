import { Busy, card, heading, primary, quiet } from '@/components/owner/ui';
import { rupees } from '@/features/orders/components/guest/cart';
import type { CashMove } from '../contract';
import type { CashWay } from './cash-sheet';
import type { MoveWords } from './words';

interface OpenShiftProps {
  readonly title: string;
  /** "Open since 9:10 am. Ravi started it with ₹500." */
  readonly says: string;
  readonly moves: readonly CashMove[];
  readonly moveWords: readonly MoveWords[];
  readonly onCash: (way: CashWay) => void;
  /** Why it can't end yet, in a sentence or two. */
  readonly waits: string | null;
  readonly onEnd: () => void;
  /** Starting a new one is what the page is for: this one steps back. */
  readonly isSecond?: boolean;
  readonly pending?: boolean;
}

/** The drawer while a shift is open (MT-118). It never says how much cash was taken: whoever counts shouldn't know. */
export function OpenShift({ title, says, moves, moveWords, onCash, waits, onEnd, isSecond = false, pending = false }: OpenShiftProps) {
  return (
    <section aria-labelledby="open-title" className={`${card} max-w-xl`}>
      <h2 id="open-title" data-drawer-title tabIndex={-1} className={`${heading} outline-none!`}>
        {title}
      </h2>
      <p className="mt-1 break-words text-night-soft">{says}</p>
      <div className="mt-4 grid grid-cols-2 gap-px border border-night bg-night">
        {(['in', 'out'] as const).map((way) => (
          <button key={way} type="button" onClick={() => onCash(way)} className="min-h-14 bg-page px-2 font-semibold hover:bg-telly-soft">
            {way === 'in' ? 'Put cash in' : 'Take cash out'}
          </button>
        ))}
      </div>
      {moves.length > 0 ? (
        <ul className="mt-3 divide-y divide-hairline">
          {moves.map(({ id, kind, paise, reason }) => (
            <li key={id} className="flex justify-between gap-4 py-2.5">
              <span className="min-w-0">
                <span className="block break-words">{reason}</span>
                <span className="block text-sm break-words text-night-soft">{moveWords.find((words) => words.id === id)?.says}</span>
              </span>
              <span className="tabular shrink-0 font-semibold">{rupees(kind === 'in' ? paise : -paise)}</span>
            </li>
          ))}
        </ul>
      ) : null}
      {waits ? (
        <p role="status" className="mt-5 border-l-4 border-night bg-mist p-3 font-semibold">
          {waits}
        </p>
      ) : (
        <button type="button" onClick={onEnd} disabled={pending} className={`${isSecond ? quiet : primary} mt-5 h-14! w-full text-lg!`}>
          <Busy pending={pending}>End the shift</Busy>
        </button>
      )}
      {waits || isSecond ? null : <p className="mt-3 text-sm text-night-soft">Taking over from someone who didn’t count? Count for them, then start yours.</p>}
    </section>
  );
}
