import type { Metadata } from 'next';
import { Suspense } from 'react';
import { OwnerFrame } from '@/components/owner/owner-frame';
import { may } from '@/features/accounts/permissions';
import { requireRestaurant, type RestaurantAccess } from '@/features/accounts/session';
import { Blocks, OwnersOnly, PageTop } from '@/features/orders/components/sales/page-parts';
import { PastDaysView, PastDayView } from '@/features/orders/components/sales/past-view';
import { TryAgain } from '@/features/orders/components/sales/try-again';
import { loadPastDay, loadPastDays } from '@/features/orders/past-orders';
import { logger } from '@/lib/logger';

export const metadata: Metadata = {
  title: 'Past orders',
  robots: { index: false, follow: false },
};

type Search = PageProps<'/studio/orders/past'>['searchParams'];

/** A day asked for that isn't one of the last 30 shows the list instead. */
async function load(access: RestaurantAccess, on: unknown) {
  const now = new Date();
  try {
    return { day: on ? await loadPastDay(access, on, now) : null, days: await loadPastDays(access, now) };
  } catch (error) {
    logger.error('past_orders.load_failed', error, { restaurantId: access.restaurant.id });
    return null;
  }
}

async function PastOrders({ access, on }: { readonly access: RestaurantAccess; readonly on: unknown }) {
  const past = await load(access, on);
  if (!past) return <TryAgain says="We couldn’t read your past orders." />;
  if (past.day) return <PastDayView past={past.day} />;
  return past.days ? <PastDaysView past={past.days} /> : null;
}

async function PastContent({ searchParams }: { readonly searchParams: Search }) {
  const [access, { on }] = await Promise.all([requireRestaurant('/studio/orders/past'), searchParams]);
  if (!may(access.role, 'sales.see')) {
    return (
      <>
        <PageTop title="Past orders." />
        <OwnersOnly says="Only an owner can see past orders." />
      </>
    );
  }
  return (
    <>
      <PageTop title="Past orders." up={on ? { href: '/studio/orders/past', name: 'All days' } : undefined} />
      <Suspense key={String(on)} fallback={<Blocks heights={['h-[60vh]']} />}>
        <PastOrders access={access} on={on} />
      </Suspense>
    </>
  );
}

/** The last 30 days of orders, to look one up. Owners only (MT-94). */
export default function PastOrdersPage({ searchParams }: PageProps<'/studio/orders/past'>) {
  return (
    <OwnerFrame current="orders">
      <Suspense
        fallback={
          <>
            <PageTop title="Past orders." />
            <Blocks heights={['h-[60vh]']} />
          </>
        }
      >
        <PastContent searchParams={searchParams} />
      </Suspense>
    </OwnerFrame>
  );
}
