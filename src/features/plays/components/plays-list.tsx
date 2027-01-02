'use client';

import { ChevronRight } from 'lucide-react';
import { useState } from 'react';
import { Sheet } from '@/features/menu/components/sheet';
import { dateText, hourSpan, hourText, shortDate } from '@/features/orders/components/sales/words';
import type { PlayedOnTv, PlayedRow, PlaysReport } from '../plays-contract';
import { countText, KIND_NOTES, playsText } from './words';

/** How a week of counts sits under a name at 360px: smaller as the numbers grow, and four days to a line from a lakh a day. */
function weekSize(most: number): { readonly columns: string; readonly text: string } {
  if (most >= 100_000) return { columns: 'grid-cols-4 gap-y-2', text: 'text-[0.8rem]' };
  if (most >= 10_000) return { columns: 'grid-cols-7', text: 'text-[0.72rem] tracking-tight' };
  return { columns: 'grid-cols-7', text: most >= 1_000 ? 'text-[0.8rem]' : 'text-[0.9rem]' };
}

const weekday = (day: string): string => shortDate(day).split(' ')[0];

function DayCount({ count }: { readonly count: number }) {
  return <span className={count === 0 ? 'text-night-dim' : 'font-semibold'}>{countText(count)}</span>;
}

function RowName({ row, onOpen }: { readonly row: PlayedRow; readonly onOpen: () => void }) {
  return (
    <>
      {/* The button's edge is the whole row, so a thumb can land anywhere on it. */}
      <button type="button" aria-haspopup="dialog" onClick={onOpen} className={`text-left font-semibold break-words after:absolute after:inset-0 focus-visible:outline-none! focus-visible:after:outline-2 focus-visible:after:-outline-offset-2 focus-visible:after:outline-chilli ${row.isRemoved ? 'text-night-dim' : ''}`}>
        {row.name}
      </button>
      {row.isRemoved ? null : <span className="block text-sm font-normal text-night-dim">{KIND_NOTES[row.kind]}</span>}
    </>
  );
}

interface RowsProps {
  readonly report: PlaysReport;
  readonly onOpen: (row: PlayedRow) => void;
}

/** On a phone each row is a block with its week under it, so nothing scrolls sideways. */
function PhoneRows({ report: { rows, days }, onOpen }: RowsProps) {
  return (
    <ul className="divide-y divide-hairline border border-hairline bg-page md:hidden">
      {rows.map((row) => (
        <li key={row.key} className="relative px-3 pt-4 pb-3 hover:bg-telly-soft">
          <div className="flex items-start justify-between gap-3 px-1">
            <div className="min-w-0">
              <RowName row={row} onOpen={() => onOpen(row)} />
            </div>
            <p className="flex shrink-0 items-center gap-1">
              <span>
                <span className="tabular text-lg font-semibold">{countText(row.plays)}</span> <span className="text-sm text-night-dim">{row.plays === 1 ? 'play' : 'plays'}</span>
              </span>
              <ChevronRight className="-mr-1 size-5 text-night-dim" aria-hidden="true" />
            </p>
          </div>
          <dl className={`mt-3 grid text-center ${weekSize(Math.max(...row.days)).columns}`}>
            {days.map((day, index) => (
              <div key={day}>
                <dt className="font-brand-mono text-[0.72rem] text-night-dim">
                  <span aria-hidden="true">{index === days.length - 1 ? 'Today' : weekday(day)}</span>
                  <span className="sr-only">{dateText(day)}</span>
                </dt>
                <dd className={`tabular mt-0.5 leading-[1.35rem] ${weekSize(Math.max(...row.days)).text}`}>
                  <DayCount count={row.days[index]} />
                </dd>
              </div>
            ))}
          </dl>
        </li>
      ))}
    </ul>
  );
}

const figure = 'tabular px-2 py-3 text-right align-baseline';

/** A page of a register: a row for each promo and dish, a column for each day, and the total in bold. */
function WideTable({ report: { rows, days }, onOpen }: RowsProps) {
  return (
    <div className="hidden border border-hairline bg-page md:block">
      <table className="w-full table-fixed text-[0.95rem]">
        <caption className="sr-only">Plays each day, all TVs together</caption>
        <thead>
          <tr className="border-b border-night font-brand-mono text-[0.78rem] text-night-dim">
            <th scope="col" className="w-[34%] py-3 pr-2 pl-5 text-left font-normal lg:pl-7">
              What played
            </th>
            {days.map((day, index) => (
              <th key={day} scope="col" className="px-2 py-3 text-right font-normal">
                {index === days.length - 1 ? 'Today' : shortDate(day)}
              </th>
            ))}
            <th scope="col" className="w-[12%] py-3 pr-5 pl-2 text-right font-normal lg:pr-7">
              Total
            </th>
          </tr>
        </thead>
        <tbody className="divide-y divide-hairline">
          {rows.map((row) => (
            <tr key={row.key} className="relative hover:bg-telly-soft">
              <th scope="row" className="py-3 pr-2 pl-5 text-left align-baseline lg:pl-7">
                <RowName row={row} onOpen={() => onOpen(row)} />
              </th>
              {days.map((day, index) => (
                <td key={day} className={figure}>
                  <DayCount count={row.days[index]} />
                </td>
              ))}
              <td className="tabular py-3 pr-5 pl-2 text-right align-baseline text-lg font-bold lg:pr-7">{countText(row.plays)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** The hour with the most plays, when there is one: a TV that plays the same loop all day has none. */
function topHour({ hours }: PlayedOnTv): number | null {
  const most = Math.max(...hours.map(({ plays }) => plays));
  const top = hours.filter(({ plays }) => plays === most);
  return hours.length > 1 && top.length === 1 ? top[0].hour : null;
}

export function TvHours({ tv }: { readonly tv: PlayedOnTv }) {
  const top = topHour(tv);
  return (
    <li className="py-4">
      <div className="flex items-baseline justify-between gap-4">
        <h3 className="min-w-0 font-semibold break-words">{tv.name}</h3>
        <p className="tabular shrink-0 font-semibold">{playsText(tv.plays)}</p>
      </div>
      {top === null ? null : <p className="text-sm text-night-soft">Most plays from {hourSpan(top)}.</p>}
      <ul className="mt-2.5 grid grid-cols-[repeat(auto-fill,minmax(6.5rem,1fr))] gap-1.5">
        {tv.hours.map(({ hour, plays }) => (
          <li key={hour} className={`tabular px-2.5 py-1.5 text-sm ${hour === top ? 'bg-night text-page' : 'bg-telly-soft'}`}>
            <span aria-hidden="true" className="flex justify-between gap-2">
              {hourText(hour)} <span className="font-semibold">{countText(plays)}</span>
            </span>
            <span className="sr-only">
              {hourSpan(hour)}: {playsText(plays)}
            </span>
          </li>
        ))}
      </ul>
    </li>
  );
}

/** What played in the last 7 days, and each row's TVs and hours one tap away. */
export function PlaysList({ report }: { readonly report: PlaysReport }) {
  const [open, setOpen] = useState<PlayedRow | null>(null);
  return (
    <>
      <PhoneRows report={report} onOpen={setOpen} />
      <WideTable report={report} onOpen={setOpen} />
      {open ? (
        <Sheet title={open.name} onClose={() => setOpen(null)}>
          <p className="text-night-soft">{playsText(open.plays)} in the last 7 days. Each hour adds the 7 days together.</p>
          <ul className="mt-2 divide-y divide-hairline">
            {open.tvs.map((tv) => (
              <TvHours key={tv.key} tv={tv} />
            ))}
          </ul>
        </Sheet>
      ) : null}
    </>
  );
}
