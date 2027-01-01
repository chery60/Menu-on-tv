import type { Metadata } from 'next';
import Link from 'next/link';
import { Suspense } from 'react';
import { OwnerFrame } from '@/components/owner/owner-frame';
import { card, heading, textLink } from '@/components/owner/ui';
import { requirePermission, type RestaurantAccess } from '@/features/accounts/session';
import { Blocks, PageTop } from '@/features/orders/components/sales/page-parts';
import { TryAgain } from '@/features/orders/components/sales/try-again';
import { PassedOverView, ShiftView } from '@/features/shifts/components/shift-view';
import { passedOverWords, shiftWords } from '@/features/shifts/components/words';
import { loadPassedOver, loadShift } from '@/features/shifts/studio';
import { logger } from '@/lib/logger';

export const metadata: Metadata = {
  title: 'Shift',
  robots: { index: false, follow: false },
};

const UP = { href: '/studio/bills/shifts', name: 'Shifts' } as const;

async function load(access: RestaurantAccess, shiftId: string) {
  try {
    const page = await loadShift(access, shiftId);
    return { page, passed: page ? null : await loadPassedOver(access, shiftId) };
  } catch (error) {
    logger.error('shifts.load_failed', error, { restaurantId: access.restaurant.id });
    return null;
  }
}

async function ShiftContent({ params }: PageProps<'/studio/bills/shifts/[shiftId]'>) {
  const { shiftId } = await params;
  const access = await requirePermission('/studio/bills/shifts', 'shifts.run');
  const loaded = await load(access, shiftId);
  if (loaded?.passed) {
    const { title, says, next, record } = passedOverWords(loaded.passed);
    return (
      <>
        <PageTop title={title} up={UP} />
        <p className="-mt-3 mb-6 break-words">{says}</p>
        <PassedOverView page={loaded.passed} next={next} record={record} />
      </>
    );
  }
  if (!loaded?.page) {
    return (
      <>
        <PageTop title="Shift." up={UP} />
        {loaded ? (
          // The same words for one that isn't there, is still open, or is somebody else's.
          <section className={card}>
            <h2 className={heading}>There’s no shift to show here.</h2>
            <Link href={UP.href} className={`${textLink} mt-2 inline-flex min-h-11 items-center`}>
              Go to Shifts
            </Link>
          </section>
        ) : (
          <TryAgain says="We couldn’t read this shift." />
        )}
      </>
    );
  }
  const { title, says, counts, record } = shiftWords(loaded.page);
  return (
    <>
      <PageTop title={title} up={UP} />
      <p className="-mt-3 mb-6 break-words">{says}</p>
      <ShiftView result={loaded.page.result} counts={counts} record={record} />
    </>
  );
}

/** One shift that is over (MT-118). */
export default function ShiftPage(props: PageProps<'/studio/bills/shifts/[shiftId]'>) {
  return (
    <OwnerFrame current="orders">
      <Suspense
        fallback={
          <>
            <PageTop title="Shift." up={UP} />
            <Blocks heights={['h-96']} />
          </>
        }
      >
        <ShiftContent {...props} />
      </Suspense>
    </OwnerFrame>
  );
}
