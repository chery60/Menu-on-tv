import type { Metadata } from 'next';
import { Suspense } from 'react';
import { OwnerFrame } from '@/components/owner/owner-frame';
import { may } from '@/features/accounts/permissions';
import { requireRestaurant, type RestaurantAccess } from '@/features/accounts/session';
import { Blocks, OwnersOnly, PageTop } from '@/features/orders/components/sales/page-parts';
import { TryAgain } from '@/features/orders/components/sales/try-again';
import { PlaysView } from '@/features/plays/components/plays-view';
import type { PlaysReport } from '@/features/plays/plays-contract';
import { hasPlayedThisMonth, loadPlays } from '@/features/plays/plays-report';
import { getScreensRepository } from '@/features/screens/repository';
import { logger } from '@/lib/logger';

export const metadata: Metadata = {
  title: 'What your TVs played',
  robots: { index: false, follow: false },
};

const UP = { href: '/studio/tvs', name: 'TVs' };

interface Loaded {
  readonly report: PlaysReport;
  readonly playedBefore: boolean;
  readonly hasTv: boolean;
}

/** Null when it couldn't be added up: the page then shows no figure at all. */
async function load(access: RestaurantAccess): Promise<Loaded | null> {
  try {
    const now = new Date();
    const report = await loadPlays(access, now);
    if (!report) return null;
    if (report.rows.length > 0) return { report, playedBefore: true, hasTv: true };
    const [playedBefore, screens] = await Promise.all([hasPlayedThisMonth(access.restaurant, now), getScreensRepository().listScreens(access.restaurant.id)]);
    return { report, playedBefore, hasTv: screens.some((screen) => screen.links.length > 0) };
  } catch (error) {
    logger.error('plays.load_failed', error, { restaurantId: access.restaurant.id });
    return null;
  }
}

async function PlaysContent() {
  const access = await requireRestaurant('/studio/tvs/plays');
  if (!may(access.role, 'tvs.plays')) return <OwnersOnly says="Only an owner can see what the TVs played." next={{ href: UP.href, name: 'See the TVs' }} />;
  const loaded = await load(access);
  return (
    <div className="space-y-6 sm:space-y-8">
      <p className="-mt-3 max-w-[44rem] text-pretty text-night-soft">The last 7 days, all TVs together. We count what played, never who watched.</p>
      {loaded ? <PlaysView {...loaded} /> : <TryAgain says="We couldn’t add up what your TVs played." />}
    </div>
  );
}

/** How many times each promo, dish and the menu played. Owners only (MT-31). */
export default function PlaysPage() {
  return (
    <OwnerFrame current="tvs">
      <PageTop title="What your TVs played." up={UP} />
      <Suspense fallback={<Blocks heights={['h-12', 'h-[60vh]']} />}>
        <PlaysContent />
      </Suspense>
    </OwnerFrame>
  );
}
