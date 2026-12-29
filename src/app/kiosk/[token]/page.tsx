import type { Metadata } from 'next';
import { Suspense } from 'react';
import { LoadingMenu } from '@/features/orders/components/guest/states';
import { KioskApp } from '@/features/orders/components/kiosk/kiosk-app';
import '@/features/orders/components/guest/guest.css';
import '@/features/orders/components/kiosk/kiosk.css';

export const metadata: Metadata = {
  title: 'Order here',
  description: 'Order food to take away.',
  robots: { index: false, follow: false },
  // The address is this kiosk's key, so no request may carry it.
  referrer: 'no-referrer',
};

export default function KioskPage({ params }: PageProps<'/kiosk/[token]'>) {
  return (
    <div className="od od-kiosk">
      <Suspense fallback={<LoadingMenu />}>
        <Kiosk params={params} />
      </Suspense>
    </div>
  );
}

async function Kiosk({ params }: Pick<PageProps<'/kiosk/[token]'>, 'params'>) {
  const { token } = await params;
  return <KioskApp token={token} />;
}
