import type { Metadata } from 'next';
import { Suspense } from 'react';
import { preload } from 'react-dom';
import { GuestApp } from '@/features/orders/components/guest/guest-app';
import { LoadingMenu } from '@/features/orders/components/guest/states';
import '@/features/orders/components/guest/guest.css';

export const metadata: Metadata = {
  title: 'Menu',
  description: 'See the menu and order from your phone.',
  robots: { index: false, follow: false },
  // The address is a key to this table, so no request may carry it.
  referrer: 'no-referrer',
};

/** The menu behind a table's or the reception's QR code. The phone does the rest, so its cart stays its own. */
export default function GuestMenuPage({ params }: PageProps<'/t/[link]'>) {
  return (
    <div className="od">
      <Suspense fallback={<LoadingMenu />}>
        <Menu params={params} />
      </Suspense>
    </div>
  );
}

async function Menu({ params }: Pick<PageProps<'/t/[link]'>, 'params'>) {
  const { link } = await params;
  // Starts with the page, not after its JavaScript.
  preload(`/api/t/${link}/menu`, { as: 'fetch', crossOrigin: 'anonymous' });
  return <GuestApp link={link} />;
}
