import { ArrowLeft } from 'lucide-react';
import type { Metadata } from 'next';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { Suspense } from 'react';
import { OwnerFrame } from '@/components/owner/owner-frame';
import { textLink } from '@/components/owner/ui';
import { requireRestaurant } from '@/features/accounts/session';
import { Cards } from '@/features/orders/components/studio/cards';
import { PrintButton } from '@/features/orders/components/studio/print-button';
import { loadOrderingSetup } from '@/features/orders/studio';

export const metadata: Metadata = {
  title: 'Print QR cards',
  robots: { index: false, follow: false },
};

async function PrintContent({ searchParams }: PageProps<'/studio/orders/print'>) {
  const { only } = await searchParams;
  const { restaurant, role } = await requireRestaurant('/studio/orders/print');
  if (role !== 'owner') redirect('/studio/orders');
  const { reception, tables, dineIn, takeaway } = await loadOrderingSetup(restaurant, new Date());
  const picked = typeof only === 'string' ? only : null;
  const wanted = (id: string): boolean => picked === null || picked === id;
  const counterSays = dineIn && takeaway && tables.length > 0 ? 'Scan to order. Eat here or take away.' : 'Scan to see the menu and order.';
  return (
    <>
      <div className="cards-hide mb-6">
        <PrintButton restaurantId={picked ? null : restaurant.id} />
      </div>
      <Cards restaurant={restaurant.name} reception={wanted(reception.id) ? reception : null} tables={tables.filter((table) => wanted(table.id))} counterSays={counterSays} />
    </>
  );
}

/** A sheet of cards to print and cut: one for each table and one for the counter. */
export default function PrintCardsPage(props: PageProps<'/studio/orders/print'>) {
  return (
    <OwnerFrame current="orders">
      <div className="cards-hide">
        <Link href="/studio/orders" className={`${textLink} inline-flex min-h-11 items-center gap-2`}>
          <ArrowLeft className="size-4" aria-hidden="true" />
          Orders
        </Link>
        <h1 className="mt-1 font-display text-[clamp(2rem,6vw,3.4rem)] leading-[0.95]">Your QR cards.</h1>
        <p className="mt-2 mb-4 max-w-[44rem] text-night-soft">Print on A4 at actual size, eight to a page, and cut along the marks. No printer here? Pick “Save as PDF” and send it to a print shop.</p>
      </div>
      <Suspense fallback={<div className="h-96 animate-pulse bg-page" aria-label="Loading" />}>
        <PrintContent {...props} />
      </Suspense>
    </OwnerFrame>
  );
}
