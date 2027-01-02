import Link from 'next/link';
import type { ReactNode } from 'react';
import { OWN_CHANNEL } from '../schema';
import { FUNNEL_PERIODS, type ActiveWeek, type FirstScreenRow, type FunnelReport, type StepCount } from '../sums';
import { TestButton } from './test-button';
import { agoText, channelName, durationText, percent, STEP_NAMES, stillAtIt, summary, toCall, type RepNames } from './words';

/** PRODUCT.md: restaurants using a quick action each week. */
const QUICK_TARGET = 0.6;
/** A morning's calls. The rest are one tap away. */
const SHOWN_CALLS = 10;

const address = (days: number, channel: string | undefined): string => `/tracker/funnel?${new URLSearchParams({ days: String(days), ...(channel ? { channel } : {}) })}`;

function Choice({ name, options }: { readonly name: string; readonly options: readonly { readonly text: string; readonly href: string; readonly isOn: boolean }[] }) {
  return (
    <nav aria-label={name} className="flex flex-wrap rounded-md border border-rule p-0.5">
      {options.map(({ text, href, isOn }) => (
        <Link key={href} href={href} aria-current={isOn ? 'true' : undefined} className={`flex min-h-11 items-center rounded px-3 text-sm md:min-h-8 ${isOn ? 'bg-hover font-semibold text-ink' : 'text-ink-dim hover:text-ink'}`}>
          {text}
        </Link>
      ))}
    </nav>
  );
}

function Section({ id, title, about, children }: { readonly id: string; readonly title: string; readonly about?: string; readonly children: ReactNode }) {
  return (
    <section aria-labelledby={id} className="mt-12">
      <h2 id={id} className="font-display text-xl font-semibold text-ink">
        {title}
      </h2>
      {about ? <p className="mt-1 max-w-2xl text-sm text-ink-dim">{about}</p> : null}
      <div className="mt-4">{children}</div>
    </section>
  );
}

/** One restaurant: its name, one line about it, and the way out of the counts. */
function Row({ row, says, reps }: { readonly row: FirstScreenRow; readonly says: string; readonly reps: RepNames }) {
  return (
    <li className="flex flex-wrap items-center justify-between gap-x-4 border-b border-rule py-2">
      <div className="min-w-0 flex-1 basis-60">
        <p className="font-semibold break-words text-ink">{row.name}</p>
        <p className="text-sm text-ink-dim">
          {says}
          {row.channel === OWN_CHANNEL ? '' : `. Signed up with ${channelName(row.channel, reps)}`}
        </p>
      </div>
      <TestButton restaurantId={row.restaurantId} name={row.name} isTest={false} />
    </li>
  );
}

function Rows({ children }: { readonly children: ReactNode }) {
  return <ul className="border-t border-rule">{children}</ul>;
}

function Steps({ steps, biggestDrop }: Pick<FunnelReport, 'steps' | 'biggestDrop'>) {
  const most = Math.max(1, ...steps.map(({ count }) => count ?? 0));
  const line = ({ step, count, share }: StepCount) => (
    <li key={step} className={`grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-1 rounded px-3 py-2 md:grid-cols-[11rem_minmax(0,1fr)_12rem] ${step === biggestDrop ? 'outline-2 -outline-offset-2 outline-ink' : ''}`}>
      <span className="text-sm font-semibold text-ink">{STEP_NAMES[step]}</span>
      {count === null ? (
        <span className="col-span-full text-sm text-ink-dim md:col-span-2">Not counted until billing (MT-33)</span>
      ) : (
        <>
          <span className="order-3 col-span-full flex items-center gap-2 md:order-none md:col-span-1">
            <span aria-hidden="true" className="h-4 rounded-r bg-primary" style={{ width: `calc(${(count / most) * 100}% - ${(count / most) * 3}rem)` }} />
            <span className="text-sm font-semibold text-ink tabular-nums">{count}</span>
          </span>
          <span className="text-right text-sm text-ink-dim tabular-nums md:text-left">
            {share === null ? '' : `${percent(share)} of the step before`}
            {step === biggestDrop ? <strong className="block text-ink">Most stop before this</strong> : null}
          </span>
        </>
      )}
    </li>
  );
  return <ol className="-mx-3 grid gap-1">{steps.map(line)}</ol>;
}

/** A share with its count, and a bar to run the eye down. The number is always there, so the bar is only a picture. */
function Share({ count, of, target }: { readonly count: number; readonly of: number; readonly target?: number }) {
  const share = of === 0 ? 0 : count / of;
  return (
    <td className="py-2 pr-3 align-top">
      <span className="block text-sm text-ink tabular-nums">
        <strong className="font-semibold">{of === 0 ? '0%' : percent(share)}</strong> <span className="text-ink-dim">{count}</span>
      </span>
      <span aria-hidden="true" className="relative mt-1 block h-2 bg-hover">
        <span className="absolute inset-y-0 left-0 rounded-r bg-primary" style={{ width: `${share * 100}%` }} />
        {target ? <span className="absolute -inset-y-1 border-l-2 border-dashed border-ink" style={{ left: `${target * 100}%` }} /> : null}
      </span>
    </td>
  );
}

const weekText = (weekStart: string): string => new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'short', timeZone: 'UTC' }).format(new Date(`${weekStart}T00:00:00Z`));

function Weeks({ weeks }: { readonly weeks: readonly ActiveWeek[] }) {
  const head = 'pb-2 pr-3 text-left align-bottom text-xs font-semibold text-ink-dim';
  return (
    <table className="w-full table-fixed border-collapse">
      <thead>
        <tr className="border-b border-rule">
          <th scope="col" className={`${head} w-[22%]`}>
            Week from
          </th>
          <th scope="col" className={head}>
            Used at all
          </th>
          <th scope="col" className={head}>
            Quick action, target {percent(QUICK_TARGET)}
          </th>
          <th scope="col" className={head}>
            Order or payment
          </th>
        </tr>
      </thead>
      <tbody>
        {weeks.toReversed().map(({ weekStart, restaurants, active, quick, sales }, index) => (
          <tr key={weekStart} className="border-b border-rule">
            <th scope="row" className="py-2 pr-2 text-left align-top text-sm font-semibold text-ink">
              {weekText(weekStart)}
              <span className="block text-xs font-normal text-ink-dim">{index === 0 ? `So far, of ${restaurants}` : `Of ${restaurants}`}</span>
            </th>
            <Share count={active} of={restaurants} />
            <Share count={quick} of={restaurants} target={QUICK_TARGET} />
            <Share count={sales} of={restaurants} />
          </tr>
        ))}
      </tbody>
    </table>
  );
}

interface FunnelViewProps {
  readonly report: FunnelReport;
  readonly days: number;
  readonly channel: string | undefined;
  readonly now: Date;
  readonly reps: RepNames;
}

/** For our own team, on a Monday morning: where do restaurants get stuck, and which ones do we call today (MT-36)? */
export function FunnelView({ report, days, channel, now, reps }: FunnelViewProps) {
  const [first, ...rest] = summary(report, days);
  const calls = toCall(report, now).map(({ row, why }) => <Row key={row.restaurantId} row={row} reps={reps} says={why} />);
  const { weeks } = report;
  const fresh = stillAtIt(report, now);
  const onAir = report.restaurants.filter(({ ms }) => ms !== null);
  return (
    <div className="mx-auto max-w-4xl px-4 pt-8 pb-20 sm:px-8">
      <h1 className="font-display text-3xl font-semibold text-ink">Funnel</h1>
      <div className="mt-4 flex flex-wrap gap-3">
        <Choice name="Signed up in the last" options={FUNNEL_PERIODS.map((period) => ({ text: `${period} days`, href: address(period, channel), isOn: period === days }))} />
        {report.channels.length > 1 ? (
          <Choice name="Channel" options={[{ text: 'All channels', href: address(days, undefined), isOn: !channel }, ...report.channels.map((id) => ({ text: channelName(id, reps), href: address(days, id), isOn: id === channel }))]} />
        ) : null}
      </div>
      <p className="mt-8 max-w-2xl font-display text-2xl leading-snug font-semibold text-balance text-ink">{first}</p>
      {rest.map((line) => (
        <p key={line} className="mt-2 max-w-2xl text-ink-dim">
          {line}
        </p>
      ))}
      <p role="status" className="mt-2 text-sm text-ink-dim">
        {report.tests.length > 0 ? `${report.tests.length} of our own ${report.tests.length === 1 ? 'is' : 'are'} left out. See the end of the page.` : ''}
      </p>

      {report.restaurants.length > 0 || calls.length > 0 ? (
        <Section id="call-title" title={`Call today: ${calls.length}`} about="First, those on air that nobody has used for a week, whenever they signed up. Then those who stopped for a day or more before a screen was on air.">
          {calls.length === 0 ? <p className="text-ink-dim">Nobody is stuck.</p> : <Rows>{calls.slice(0, SHOWN_CALLS)}</Rows>}
          {calls.length > SHOWN_CALLS ? (
            <details>
              <summary className="flex min-h-11 cursor-pointer items-center text-sm font-semibold text-ink underline underline-offset-4">Show {calls.length - SHOWN_CALLS} more</summary>
              <Rows>{calls.slice(SHOWN_CALLS)}</Rows>
            </details>
          ) : null}
          {fresh.length > 0 ? <p className="mt-3 text-sm text-ink-dim">Started less than a day ago, so leave them to it: {fresh.map(({ name }) => name).join(', ')}.</p> : null}
        </Section>
      ) : null}

      {(report.steps[0].count ?? 0) > 0 ? (
        <Section id="steps-title" title="Where they stop">
          <Steps steps={report.steps} biggestDrop={report.biggestDrop} />
        </Section>
      ) : null}

      {report.medianToFirstScreenMs !== null ? (
        <Section id="time-title" title="Time to first screen">
          <p className="font-display text-4xl font-semibold text-ink">{durationText(report.medianToFirstScreenMs)}</p>
          <p className="text-sm text-ink-dim">Median, from sign-up to a screen on air</p>
          <details className="mt-3">
            <summary className="flex min-h-11 cursor-pointer items-center text-sm font-semibold text-ink underline underline-offset-4">{onAir.length === 1 ? 'Show the restaurant' : `Show all ${onAir.length}, slowest first`}</summary>
            <Rows>
              {onAir.map((row) => (
                <Row key={row.restaurantId} row={row} reps={reps} says={`${durationText(row.ms ?? 0)}${row.lastUsed ? `, last used ${agoText(row.lastUsed, now)}` : ''}`} />
              ))}
            </Rows>
          </details>
        </Section>
      ) : null}

      {weeks.some(({ restaurants }) => restaurants > 0) ? (
      <Section id="weeks-title" title="Used each week" about="Of every restaurant set up by then, whenever it signed up. Used means someone changed something, or took an order or a payment.">
        <Weeks weeks={weeks} />
      </Section>
      ) : null}

      {report.tests.length > 0 ? (
          <Section id="tests-title" title="Our own, left out of every count">
            <Rows>
              {report.tests.map(({ restaurantId, name }) => (
                <li key={restaurantId} className="flex flex-wrap items-center justify-between gap-x-4 border-b border-rule py-2">
                  <span className="min-w-0 break-words text-ink">{name}</span>
                  <TestButton restaurantId={restaurantId} name={name} isTest />
                </li>
              ))}
            </Rows>
          </Section>
      ) : null}
    </div>
  );
}
