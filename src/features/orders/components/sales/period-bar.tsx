import { ArrowLeft, ArrowRight } from 'lucide-react';
import Link from 'next/link';
import { SALES_PERIODS, type AskedPeriod, type SalesPeriod } from '../../sales-report-contract';
import { periodName, salesHref } from './words';

const PERIOD_NAMES: Readonly<Record<SalesPeriod, string>> = { day: 'Day', week: 'Week', month: 'Month' };
const arrow = 'grid size-12 shrink-0 place-items-center';

/** One step back or forward, or a greyed arrow where there is nowhere to go, so nothing moves under a thumb. It replaces the page, so Back leaves in one tap. */
export function StepArrow({ href, label, back = false }: { readonly href: string | null; readonly label: string; readonly back?: boolean }) {
  const Icon = back ? ArrowLeft : ArrowRight;
  return href ? (
    <Link href={href} replace scroll={false} aria-label={label} className={`${arrow} hover:bg-telly-soft`}>
      <Icon className="size-5" aria-hidden="true" />
    </Link>
  ) : (
    <span aria-hidden="true" className={`${arrow} text-night/25`}>
      <Icon className="size-5" />
    </span>
  );
}

/** Day, week or month, and which one. */
export function PeriodBar({ period }: { readonly period: AskedPeriod }) {
  const { title, detail } = periodName(period);
  return (
    <div className="border border-hairline bg-page md:flex md:items-stretch">
      <nav aria-label="Day, week or month" className="grid grid-cols-3 border-b border-hairline md:w-72 md:shrink-0 md:border-r md:border-b-0">
        {SALES_PERIODS.map((by) => (
          <Link key={by} href={salesHref(by, period.on)} replace scroll={false} aria-current={by === period.by ? 'true' : undefined} className={`grid h-12 place-items-center border-l border-hairline font-semibold first:border-l-0 md:h-full ${by === period.by ? 'bg-night text-mist' : 'hover:bg-telly-soft'}`}>
            {PERIOD_NAMES[by]}
          </Link>
        ))}
      </nav>
      <div className="flex flex-1 items-center justify-between py-1.5 md:mx-auto md:max-w-md">
        <StepArrow back href={salesHref(period.by, period.previous)} label={`The ${period.by} before`} />
        <h2 className="min-w-0 text-center">
          <span className="block font-semibold">{title}</span>
          <span className="block text-sm text-night-soft">{detail}</span>
        </h2>
        <StepArrow href={period.next ? salesHref(period.by, period.next) : null} label={`The ${period.by} after`} />
      </div>
    </div>
  );
}
