import { Download } from 'lucide-react';
import Link from 'next/link';
import { card, heading, quiet, textLink } from '@/components/owner/ui';
import type { PlaysReport } from '../plays-contract';
import { PlaysList } from './plays-list';
import { playsText } from './words';

function DownloadMonth() {
  return (
    <div className="shrink-0">
      <a href="/studio/tvs/plays/file" download className={`${quiet} h-12! w-full md:w-auto`}>
        <Download className="size-4" aria-hidden="true" />
        Download the last 30 days (CSV)
      </a>
      <p className="mt-2 text-sm text-night-soft">A spreadsheet with a row for each TV, hour and slide.</p>
    </div>
  );
}

/** The register of what played (MT-31). `playedBefore`: nothing this week, but something earlier in the month. */
export function PlaysView({ report, playedBefore, hasTv }: { readonly report: PlaysReport; readonly playedBefore: boolean; readonly hasTv: boolean }) {
  if (report.rows.length === 0) {
    return (
      <>
        <section className={card}>
          <h2 className={heading}>{playedBefore ? 'Nothing played in the last 7 days.' : 'Nothing played yet.'}</h2>
          <p className="mt-2 text-night-soft">{playedBefore ? 'Your TVs may have been off. A TV without internet still counts, and adds its plays once it’s back online.' : 'Counts start when a TV is on air.'}</p>
          <Link href="/studio/tvs" className={`${textLink} mt-2 inline-flex min-h-11 items-center`}>
            {hasTv ? 'Check your TVs' : 'Connect a TV'}
          </Link>
        </section>
        {playedBefore ? <DownloadMonth /> : null}
      </>
    );
  }
  return (
    <>
      <section aria-labelledby="plays-title">
        <h2 id="plays-title" className={`${heading} mb-3`}>
          {playsText(report.plays)} in all.
        </h2>
        <PlaysList report={report} />
      </section>
      <div className="flex flex-col gap-4 border-t border-hairline pt-6 md:flex-row md:items-start md:justify-between md:gap-10">
        <div className="max-w-prose space-y-2 text-sm text-night-soft">
          <p>One play is one slide shown to its end on one TV. A day runs to 4 am, as in Sales.</p>
          <p>A 0 means it didn’t play that day: the TVs were off, or it wasn’t set to show. A TV without internet still counts, and adds its plays once it’s back online.</p>
        </div>
        <DownloadMonth />
      </div>
    </>
  );
}
