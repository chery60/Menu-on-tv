import { quiet } from '@/components/owner/ui';
import { readAmount } from '../amounts';
import type { StockUnit } from '../contract';
import { draftText, type AmountDraft } from './amount-box';
import { smallerGuess } from './recipe-draft';
import { amountText } from './words';

const said = (draft: AmountDraft, unit: StockUnit): string => {
  const read = readAmount(draftText(draft, unit), unit);
  return read.ok ? amountText(read.amount, unit) : '';
};

export const questionId = (id: string): string => `${id}-mean`;

/** 120 on litres for one glass of milk: one tap puts it right, and the big amount can stay, for a catering tray. */
export function DidYouMean({ id, unit, draft, sure, onChange, onSure }: { readonly id: string; readonly unit: StockUnit; readonly draft: AmountDraft; readonly sure: readonly string[]; readonly onChange: (next: AmountDraft) => void; readonly onSure: (text: string) => void }) {
  const guess = smallerGuess(draft, unit, sure);
  if (!guess) return null;
  const small = said(guess, unit);
  return (
    <div role="group" aria-label={`Did you mean ${small}?`} className="mt-2">
      <p className="font-semibold">Did you mean {small} in one?</p>
      <div className="mt-2 flex flex-wrap gap-2">
        <button type="button" id={questionId(id)} className={quiet} onClick={() => onChange(guess)}>
          Yes, {small}
        </button>
        <button type="button" className={quiet} onClick={() => onSure(draftText(draft, unit))}>
          No, {said(draft, unit)}
        </button>
      </div>
    </div>
  );
}
