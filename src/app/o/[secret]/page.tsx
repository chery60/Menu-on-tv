import type { Metadata } from 'next';
import { Suspense } from 'react';
import { LoadingMenu } from '@/features/orders/components/guest/states';
import { StatusPage } from '@/features/orders/components/guest/status-page';
import '@/features/orders/components/guest/guest.css';

export const metadata: Metadata = {
  title: 'Your order',
  description: 'Follow your order from the kitchen.',
  robots: { index: false, follow: false },
  // The address is the key to this order, so no request may carry it.
  referrer: 'no-referrer',
};

export default function OrderPage({ params }: PageProps<'/o/[secret]'>) {
  return (
    <div className="od">
      <Suspense fallback={<LoadingMenu />}>
        <Order params={params} />
      </Suspense>
    </div>
  );
}

async function Order({ params }: Pick<PageProps<'/o/[secret]'>, 'params'>) {
  const { secret } = await params;
  return <StatusPage key={secret} secret={secret} />;
}
