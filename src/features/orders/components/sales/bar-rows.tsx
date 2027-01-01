import Link from 'next/link';
import type { ReactNode } from 'react';
import { rupees } from '../guest/cart';

/** One line of a list that is also a chart: every figure is written out, and the bar only shows its size beside the others (DESIGN.md). */
export interface BarRow {
  readonly key: string;
  readonly name: string;
  readonly paise: number;
  /** How many, in words. */
  readonly note: string;
  readonly href?: string;
  /** Under the row: a dish's sizes, or what else happened that day. */
  readonly more?: ReactNode;
}

const most = (rows: readonly BarRow[]): number => Math.max(0, ...rows.map((row) => row.paise));

/** Ink, except the one row the sentence above the list names. A sale always shows, however small. */
function Bar({ paise, of, top }: { readonly paise: number; readonly of: number; readonly top: boolean }) {
  return (
    <span aria-hidden="true" className="block h-1.5">
      {paise > 0 ? <span className={`block h-full min-w-0.5 forced-color-adjust-none ${top ? 'bg-chilli' : 'bg-night'}`} style={{ width: `${(paise / of) * 100}%` }} /> : null}
    </span>
  );
}

/** For names that can be long: the name and its money, then the bar and how many. `of` keeps the bars of a list in two parts on one scale. */
export function NamedBars({ rows, topKey, of = most(rows) }: { readonly rows: readonly BarRow[]; readonly topKey?: string; readonly of?: number }) {
  // Every bar in the list gets the same room.
  const noteWidth = `${Math.max(0, ...rows.map((row) => row.note.length)) * 0.85}ch`;
  return (
    <ol className="divide-y divide-hairline">
      {rows.map(({ key, name, paise, note, more }) => (
        <li key={key} className="py-3">
          <div className="flex items-baseline justify-between gap-4">
            <span className="min-w-0 font-semibold break-words">{name}</span>
            <span className="tabular shrink-0 font-semibold">{rupees(paise)}</span>
          </div>
          <div className="mt-1 flex items-center gap-4">
            <span className="flex-1">
              <Bar paise={paise} of={of} top={key === topKey} />
            </span>
            <span className="tabular shrink-0 text-right text-sm text-night-soft" style={{ minWidth: noteWidth }}>
              {note}
            </span>
          </div>
          {more}
        </li>
      ))}
    </ol>
  );
}

/** The list's own four columns, so every bar starts and every figure ends at one place; fixed ones where a browser can't share them. */
const shared = 'col-span-full grid grid-cols-[5rem_minmax(0,1fr)_5.5rem_4.5rem] items-center gap-x-3 supports-[grid-template-columns:subgrid]:grid-cols-subgrid';

/** For short names, like hours and days: one line each. */
export function LineBars({ rows, topKey }: { readonly rows: readonly BarRow[]; readonly topKey?: string }) {
  const of = most(rows);
  return (
    <ol className="grid grid-cols-[auto_minmax(0,1fr)_auto_auto] gap-x-3 divide-y divide-hairline">
      {rows.map(({ key, name, paise, note, href, more }) => {
        const line = (
          <>
            <span className="tabular whitespace-nowrap">{name}</span>
            <Bar paise={paise} of={of} top={key === topKey} />
            <span className="tabular text-right font-semibold whitespace-nowrap">{rupees(paise)}</span>
            <span className="tabular text-right text-sm whitespace-nowrap text-night-soft">{note}</span>
            {more ? <span className="col-span-full text-sm text-night-soft">{more}</span> : null}
          </>
        );
        return (
          <li key={key} className={shared}>
            {href ? (
              <Link href={href} className={`${shared} min-h-12 content-center py-2 hover:bg-telly-soft`}>
                {line}
              </Link>
            ) : (
              <div className={`${shared} min-h-9 py-1.5`}>{line}</div>
            )}
          </li>
        );
      })}
    </ol>
  );
}
