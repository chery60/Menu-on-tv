import type { Metadata } from 'next';
import { Suspense } from 'react';
import { OwnerFrame } from '@/components/owner/owner-frame';
import { may } from '@/features/accounts/permissions';
import { requireRestaurant, type RestaurantAccess } from '@/features/accounts/session';
import { Blocks, OwnersOnly, PageTop } from '@/features/orders/components/sales/page-parts';
import { PeriodBar } from '@/features/orders/components/sales/period-bar';
import { SalesView } from '@/features/orders/components/sales/sales-view';
import { TryAgain } from '@/features/orders/components/sales/try-again';
import { loadSales, readAsked, type SalesAsked } from '@/features/orders/sales-report';
import type { SalesReport } from '@/features/orders/sales-report-contract';
import { logger } from '@/lib/logger';

export const metadata: Metadata = {
  title: 'Sales',
  robots: { index: false, follow: false },
};

interface ReportProps {
  readonly access: RestaurantAccess;
  readonly asked: SalesAsked;
  readonly now: Date;
}

/** Null when it couldn't be added up: the page then shows no figure at all. */
async function load({ access, asked, now }: ReportProps): Promise<SalesReport | null> {
  try {
    return await loadSales(access, asked, now);
  } catch (error) {
    logger.error('sales.load_failed', error, { restaurantId: access.restaurant.id });
    return null;
  }
}

async function Report(props: ReportProps) {
  const report = await load(props);
  return report ? <SalesView report={report} /> : <TryAgain says="We couldn’t add up your sales." />;
}

async function SalesContent({ searchParams }: PageProps<'/studio/sales'>) {
  const [access, { by, on }] = await Promise.all([requireRestaurant('/studio/sales'), searchParams]);
  if (!may(access.role, 'sales.see')) return <OwnersOnly says="Only an owner can see sales." />;
  const now = new Date();
  const asked = { by, on };
  const period = readAsked(asked, now, access.restaurant.outlets[0].timeZone);
  return (
    <div className="space-y-6 sm:space-y-8">
      <PeriodBar period={period} />
      <Suspense key={`${period.by} ${period.from}`} fallback={<Blocks heights={['h-96 md:h-72', 'h-[60vh]']} />}>
        <Report access={access} asked={asked} now={now} />
      </Suspense>
    </div>
  );
}

/** How a day, week or month went. Owners only (MT-117). */
export default function SalesPage(props: PageProps<'/studio/sales'>) {
  return (
    <OwnerFrame current="orders">
      <PageTop title="Sales." />
      <Suspense fallback={<Blocks heights={['h-28 md:h-16', 'h-96 md:h-72', 'h-[60vh]']} />}>
        <SalesContent {...props} />
      </Suspense>
    </OwnerFrame>
  );
}
