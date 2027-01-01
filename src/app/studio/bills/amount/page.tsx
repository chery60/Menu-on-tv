import { ArrowLeft } from 'lucide-react';
import type { Metadata } from 'next';
import Link from 'next/link';
import { Suspense } from 'react';
import { OwnerFrame } from '@/components/owner/owner-frame';
import { card, quiet, textLink } from '@/components/owner/ui';
import { requirePermission } from '@/features/accounts/session';
import { loadAmount } from '@/features/orders/billing';
import { Follow } from '@/features/orders/components/billing/follow';
import { PrintBill } from '@/features/orders/components/billing/print';
import { Receipt } from '@/features/orders/components/billing/receipt';

export const metadata: Metadata = {
  title: 'Amount to pay',
  robots: { index: false, follow: false },
};

async function AmountContent({ searchParams }: PageProps<'/studio/bills/amount'>) {
  const { orders } = await searchParams;
  const { restaurant } = await requirePermission('/studio/orders', 'bills.take-payment');
  const ids = typeof orders === 'string' ? orders.split(',').slice(0, 50) : [];
  const amount = await loadAmount(restaurant, ids, new Date());
  if (!amount) return <p className={card}>Nothing is left to pay here.</p>;
  return (
    <>
      <Follow />
      <div className="bill-hide mb-6 flex flex-wrap gap-2">
        <PrintBill bill={{ ...amount, number: null }} />
        <Link href={`/studio/orders?pay=${ids[0]}`} className={`${quiet} h-12`}>
          Take payment
        </Link>
      </div>
      <Receipt {...amount} number={null} />
    </>
  );
}

/** What a guest owes, to show or print before they pay. It has no number and isn't a bill. */
export default function AmountPage(props: PageProps<'/studio/bills/amount'>) {
  return (
    <OwnerFrame current="orders">
      <div className="bill-hide">
        <Link href="/studio/orders" className={`${textLink} inline-flex min-h-11 items-center gap-2`}>
          <ArrowLeft className="size-4" aria-hidden="true" />
          Orders
        </Link>
        <h1 className="mt-1 mb-4 font-display text-[clamp(2rem,6vw,3.4rem)] leading-[0.95]">Amount to pay.</h1>
      </div>
      <Suspense fallback={<div className="h-96 animate-pulse bg-page" aria-label="Loading" />}>
        <AmountContent {...props} />
      </Suspense>
    </OwnerFrame>
  );
}
