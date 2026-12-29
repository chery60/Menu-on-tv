import type { Metadata } from 'next';
import { Suspense } from 'react';
import { KitchenDisplay } from '@/features/orders/components/kitchen/kitchen-display';

export const metadata: Metadata = {
  title: 'Kitchen display',
  robots: { index: false, follow: false },
  // The link is the key: never send it to another site.
  referrer: 'no-referrer',
};

async function Display({ params }: PageProps<'/k/[token]'>) {
  const { token } = await params;
  return <KitchenDisplay token={token} />;
}

/** A kitchen display. Everything on it comes from its own link's API, so this page holds no orders. */
export default function KitchenPage(props: PageProps<'/k/[token]'>) {
  return (
    <Suspense fallback={<main className="scr-message" aria-label="Loading" />}>
      <Display {...props} />
    </Suspense>
  );
}
