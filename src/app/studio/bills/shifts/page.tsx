import type { Metadata } from 'next';
import Link from 'next/link';
import { Suspense } from 'react';
import { OwnerFrame } from '@/components/owner/owner-frame';
import { card, heading, textLink } from '@/components/owner/ui';
import { requirePermission, type RestaurantAccess } from '@/features/accounts/session';
import { Blocks, PageTop } from '@/features/orders/components/sales/page-parts';
import { TryAgain } from '@/features/orders/components/sales/try-again';
import { DrawerDesk } from '@/features/shifts/components/drawer-desk';
import { ShiftList } from '@/features/shifts/components/shift-list';
import { drawerWords } from '@/features/shifts/components/words';
import { loadDrawer, loadShifts } from '@/features/shifts/studio';
import { logger } from '@/lib/logger';
import { countShiftAction, endShiftAction, moveCashAction, startShiftAction } from './actions';

export const metadata: Metadata = {
  title: 'Shifts',
  robots: { index: false, follow: false },
};

const UP = { href: '/studio/bills', name: 'Bills' } as const;

/** What was read, or null when it couldn't be. */
async function read<T>(access: RestaurantAccess, load: () => Promise<T>): Promise<{ readonly found: T } | null> {
  try {
    return { found: await load() };
  } catch (error) {
    logger.error('shifts.load_failed', error, { restaurantId: access.restaurant.id });
    return null;
  }
}

async function DrawerNow({ access }: { readonly access: RestaurantAccess }) {
  const now = new Date();
  const page = await read(access, () => loadDrawer(access, now));
  if (!page) return <TryAgain says="We couldn’t read the shift." />;
  const { drawer, timeZone } = page.found;
  return <DrawerDesk drawer={drawer} words={drawerWords(drawer, timeZone, now)} actions={{ startShiftAction, moveCashAction, countShiftAction, endShiftAction }} />;
}

/** Nothing at all for someone who doesn't see every shift. */
async function EveryShift({ access, before }: { readonly access: RestaurantAccess; readonly before: number | null }) {
  const page = await read(access, () => loadShifts(access, before));
  if (!page) return <TryAgain says="We couldn’t read the earlier shifts." />;
  if (!page.found) return null;
  const { shifts, timeZone, before: older } = page.found;
  return (
    <section id="every" aria-labelledby="every-title" className={`${card} mt-6 scroll-mt-6 sm:mt-8`}>
      <h2 id="every-title" className={heading}>
        {before ? 'Older shifts.' : 'Every shift.'}
      </h2>
      <ShiftList shifts={shifts} timeZone={timeZone} />
      <div className="flex flex-wrap gap-x-6">
        {before ? (
          <Link href="/studio/bills/shifts#every" className={`${textLink} inline-flex min-h-11 items-center`}>
            See the newest
          </Link>
        ) : null}
        {older ? (
          <Link href={`/studio/bills/shifts?before=${older}#every`} className={`${textLink} inline-flex min-h-11 items-center`}>
            See older shifts
          </Link>
        ) : null}
      </div>
    </section>
  );
}

async function ShiftsContent({ searchParams }: PageProps<'/studio/bills/shifts'>) {
  const access = await requirePermission('/studio/bills/shifts', 'shifts.run');
  const { before: asked } = await searchParams;
  const before = typeof asked === 'string' && /^[1-9]\d{0,8}$/.test(asked) ? Number(asked) : null;
  return (
    <>
      <Suspense fallback={<Blocks heights={['h-80']} />}>
        <DrawerNow access={access} />
      </Suspense>
      <Suspense fallback={null}>
        <EveryShift access={access} before={before} />
      </Suspense>
    </>
  );
}

/** Start a shift, end it with a count of the drawer, and every shift before it for owners and managers (MT-118). */
export default function ShiftsPage(props: PageProps<'/studio/bills/shifts'>) {
  return (
    <OwnerFrame current="orders">
      <PageTop title="Shifts." up={UP} />
      <Suspense fallback={<Blocks heights={['h-80']} />}>
        <ShiftsContent {...props} />
      </Suspense>
    </OwnerFrame>
  );
}
