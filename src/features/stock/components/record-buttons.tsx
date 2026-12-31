'use client';

import { RECORD_KINDS, type RecordKind } from '../contract';
import { RECORDS } from './words';

/** Bought, Wasted, Count. None is more likely than another, so none is chilli. */
export function RecordButtons({ onPick }: { readonly onPick: (kind: RecordKind) => void }) {
  return (
    <div className="grid grid-cols-3 border border-night bg-page">
      {RECORD_KINDS.map((kind) => (
        <button key={kind} type="button" className="min-h-12 font-semibold not-first:border-l not-first:border-night hover:bg-night hover:text-mist" onClick={() => onPick(kind)}>
          {RECORDS[kind].button}
        </button>
      ))}
    </div>
  );
}
