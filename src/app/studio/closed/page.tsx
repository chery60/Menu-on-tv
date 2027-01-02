import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { Suspense } from 'react';
import { OwnerFrame } from '@/components/owner/owner-frame';
import { CantOpen } from '@/features/accounts/components/cant-open';
import { closedPage, openedBy } from '@/features/accounts/components/closed-pages';
import { safeNextPath } from '@/features/accounts/next-path';
import { may } from '@/features/accounts/permissions';
import { requireRestaurant } from '@/features/accounts/session';
import { loadCounter } from '@/features/counter/studio';

export const metadata: Metadata = {
  title: 'Not for your job',
  robots: { index: false, follow: false },
};

async function ClosedContent({ searchParams }: PageProps<'/studio/closed'>) {
  const path = safeNextPath((await searchParams).page);
  const [{ role }, counter] = await Promise.all([requireRestaurant('/studio/orders'), loadCounter()]);
  const page = closedPage(path);
  // Someone else came in since, or they got another job.
  if (!page || may(role, page.needs)) redirect(page ? path : '/studio/orders');
  const here = counter?.people.find(({ userId }) => userId === counter.here?.userId);
  return <CantOpen page={page.name} opens={openedBy(page.needs)} isOwnerByPin={here?.job === 'owner'} />;
}

/** Where a page sends someone who may not open it (MT-118). */
export default function ClosedPage(props: PageProps<'/studio/closed'>) {
  return (
    <OwnerFrame current="orders">
      <Suspense fallback={<div className="h-48 max-w-xl animate-pulse bg-page" aria-label="Loading" />}>
        <ClosedContent {...props} />
      </Suspense>
    </OwnerFrame>
  );
}
