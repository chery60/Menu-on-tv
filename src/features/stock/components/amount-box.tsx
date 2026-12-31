'use client';

import type { Ref } from 'react';
import { fieldBox } from '@/components/owner/ui';
import { amountText } from '../amounts';
import type { StockUnit } from '../contract';

/** What was typed, and which half of the switch it means: 1.2 on kg, or 400 on g. */
export interface AmountDraft {
  readonly typed: string;
  readonly small: boolean;
}

export const EMPTY: AmountDraft = { typed: '', small: false };

const NAMES: Readonly<Record<StockUnit, readonly [string, string] | null>> = { kg: ['kg', 'g'], litre: ['litre', 'ml'], piece: null };

/** The amount as people say it, "1.2 kg", which is what the server reads. Empty when nothing was typed. */
export function draftText({ typed, small }: AmountDraft, unit: StockUnit): string {
  const number = typed.trim();
  if (!number) return '';
  const names = NAMES[unit];
  // Someone who typed the unit as well means the one they typed.
  if (/[^\d.,\s]/.test(number)) return number;
  return names ? `${number} ${names[small ? 1 : 0]}` : number;
}

/** An amount already kept, back in the box it would be typed in. */
export function toDraft(amount: number, unit: StockUnit): AmountDraft {
  const [number = '', name = ''] = amountText(amount, unit).split(' ');
  return { typed: number.replaceAll(',', ''), small: name === NAMES[unit]?.[1] };
}

/**
 * A weight, with only a number to type: the unit is a two-way switch beside it (MT-116).
 * Used wherever stock asks how much, so it always reads and works the same.
 */
export function AmountBox({ id, unit, value, onChange, label, big = false, wide = big, invalid = false, autoFocus, describedBy, ref }: { readonly id: string; readonly unit: StockUnit; readonly value: AmountDraft; readonly onChange: (next: AmountDraft) => void; /** For screen readers, when the words beside the box aren't its label. */ readonly label?: string; readonly big?: boolean; /** As wide as there is room for. */ readonly wide?: boolean; readonly invalid?: boolean; readonly autoFocus?: boolean; readonly describedBy?: string; readonly ref?: Ref<HTMLInputElement> }) {
  const names = NAMES[unit];
  const height = big ? 'h-16' : 'h-12';
  return (
    <div className="flex">
      <input
        ref={ref}
        id={id}
        type="text"
        inputMode={names ? 'decimal' : 'numeric'}
        enterKeyHint="next"
        autoComplete="off"
        aria-label={label}
        aria-invalid={invalid || undefined}
        aria-describedby={describedBy}
        autoFocus={autoFocus}
        maxLength={12}
        value={value.typed}
        onChange={(event) => onChange({ ...value, typed: event.currentTarget.value })}
        className={`${fieldBox} min-w-0 tabular-nums focus:z-10 ${wide ? 'w-full flex-1' : 'w-20 sm:w-24'} ${big ? 'h-16! font-display text-[1.75rem]!' : ''} ${invalid ? 'border-masala!' : ''}`}
      />
      {names ? (
        <div role="radiogroup" aria-label={label ? `${label}, unit` : 'Unit'} className={`-ml-px flex shrink-0 border border-night/30 ${height}`}>
          {names.map((name, index) => {
            const chosen = value.small === (index === 1);
            return (
              <label
                key={name}
                className={`relative flex cursor-pointer items-center justify-center font-semibold has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-chilli ${big ? 'min-w-14 px-3' : 'min-w-11 px-2 text-sm'} ${chosen ? 'bg-night text-mist' : 'bg-page text-night hover:bg-telly-soft'}`}
              >
                <input type="radio" name={`${id}-unit`} checked={chosen} onChange={() => onChange({ ...value, small: index === 1 })} className="absolute inset-0 cursor-pointer appearance-none opacity-0" />
                {name}
              </label>
            );
          })}
        </div>
      ) : (
        <span aria-hidden="true" className={`-ml-px flex shrink-0 items-center border border-night/30 bg-page px-3 text-night-soft ${height} ${big ? '' : 'text-sm'}`}>
          pieces
        </span>
      )}
    </div>
  );
}
