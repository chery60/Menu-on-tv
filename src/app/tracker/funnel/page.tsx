import type { Metadata } from 'next';
import { connection } from 'next/server';
import { Suspense } from 'react';
import { getRepsRepository } from '@/features/accounts/reps';
import { FunnelView } from '@/features/funnel/components/funnel-view';
import type { RepNames } from '@/features/funnel/components/words';
import { loadFunnelReport } from '@/features/funnel/load';
import { FUNNEL_PERIODS, type FunnelReport } from '@/features/funnel/sums';
import { logger } from '@/lib/logger';

export const metadata: Metadata = { title: 'Funnel' };

const USUAL_DAYS = 30;

async function load(now: Date, days: number, channel: string | undefined): Promise<FunnelReport | null> {
  try {
    return await loadFunnelReport({ now, days, channel });
  } catch (error) {
    logger.error('funnel.page_load_failed', error);
    return null;
  }
}

/** Names that can't be read never stop the page. */
async function loadRepNames(): Promise<RepNames> {
  try {
    return Object.fromEntries((await getRepsRepository().list()).map(({ userId, name }) => [userId, name]));
  } catch (error) {
    logger.error('funnel.rep_names_failed', error);
    return {};
  }
}

async function FunnelContent({ searchParams }: PageProps<'/tracker/funnel'>) {
  await connection();
  const query = await searchParams;
  const days = FUNNEL_PERIODS.find((period) => String(period) === query.days) ?? USUAL_DAYS;
  const channel = typeof query.channel === 'string' && query.channel ? query.channel : undefined;
  const now = new Date();
  const [report, reps] = await Promise.all([load(now, days, channel), loadRepNames()]);
  if (!report) {
    return (
      <div className="mx-auto max-w-xl px-6 py-24 text-center">
        <h1 className="font-display text-2xl font-semibold text-ink">The funnel couldn’t load</h1>
        <p className="mt-3 text-ink-dim">Reload the page. If it stays, the reason is in the server’s log.</p>
      </div>
    );
  }
  return <FunnelView report={report} days={days} channel={channel} now={now} reps={reps} />;
}

/** For our own team, behind the tracker's password (`src/proxy.ts`). No owner sees it. */
export default function FunnelPage(props: PageProps<'/tracker/funnel'>) {
  return (
    <Suspense fallback={<div className="m-8 h-80 animate-pulse rounded-md bg-hover" aria-label="Loading the funnel" />}>
      <FunnelContent {...props} />
    </Suspense>
  );
}
