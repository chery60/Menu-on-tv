import { ArrowLeft } from 'lucide-react';
import type { Metadata } from 'next';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { Suspense } from 'react';
import { OwnerFrame } from '@/components/owner/owner-frame';
import { card, textLink } from '@/components/owner/ui';
import { requirePermission } from '@/features/accounts/session';
import { CounterOrder } from '@/features/orders/components/counter/counter-order';
import { loadCounter, loadCounterOrder } from '@/features/orders/counter';
import { changeOrderAction, placeCounterOrderAction } from '../actions';

export const metadata: Metadata = {
  title: 'Take an order',
  robots: { index: false, follow: false },
};

interface PageProps {
  readonly searchParams: Promise<{ readonly order?: string | string[] }>;
}

async function CounterContent({ searchParams }: PageProps) {
  const { restaurant } = await requirePermission('/studio/orders/new', 'orders.take');
  const { order: wanted } = await searchParams;
  const now = new Date();
  const orderId = typeof wanted === 'string' ? wanted : null;
  const [menu, order] = await Promise.all([loadCounter(restaurant, now), orderId ? loadCounterOrder(restaurant, orderId, now) : null]);
  if (!menu) redirect('/studio/orders');
  if (orderId && !order) {
    return (
      <p className={card}>
        That order is finished or already paid, so it can’t be changed.{' '}
        <Link href="/studio/orders/new" className={textLink}>
          Start a new order
        </Link>
      </p>
    );
  }
  return (
    <>
      <h1 className="mt-1 mb-6 font-display text-[clamp(2rem,6vw,3.4rem)] leading-[0.95]">{order ? `Order ${order.number}, ${order.table ?? 'takeaway'}.` : 'New order.'}</h1>
      <CounterOrder key={orderId ?? 'new'} menu={menu} asOf={now.toISOString()} order={order} actions={{ placeCounterOrderAction, changeOrderAction }} />
    </>
  );
}

/** Staff take an order at the counter, or add dishes to one that is still open and unpaid. */
export default function CounterPage({ searchParams }: PageProps) {
  return (
    <OwnerFrame current="orders">
      <Link href="/studio/orders" className={`${textLink} inline-flex min-h-11 items-center gap-2`}>
        <ArrowLeft className="size-4" aria-hidden="true" />
        Orders
      </Link>
      <Suspense fallback={<div className="h-96 animate-pulse bg-page" aria-label="Loading" />}>
        <CounterContent searchParams={searchParams} />
      </Suspense>
    </OwnerFrame>
  );
}
