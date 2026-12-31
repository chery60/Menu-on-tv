import { ArrowLeft } from 'lucide-react';
import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { Suspense } from 'react';
import { OwnerFrame } from '@/components/owner/owner-frame';
import { textLink } from '@/components/owner/ui';
import { may } from '@/features/accounts/permissions';
import { requirePermission } from '@/features/accounts/session';
import { loadBill } from '@/features/orders/billing';
import { PrintBill } from '@/features/orders/components/billing/print';
import { Receipt } from '@/features/orders/components/billing/receipt';
import { WhoDidIt } from '@/features/orders/components/billing/who-did-it';
import { billDone } from '@/features/orders/components/billing/who-words';
import { soldOfflineText } from '@/features/orders/components/sold-offline';
import { billSlip } from '@/features/orders/print/slip';

export const metadata: Metadata = {
  title: 'Bill',
  robots: { index: false, follow: false },
};

async function BillContent({ params }: PageProps<'/studio/bills/[billId]'>) {
  const { billId } = await params;
  const { restaurant, role } = await requirePermission(`/studio/bills/${encodeURIComponent(billId)}`, 'bills.see');
  const found = await loadBill(restaurant, billId, may(role, 'bills.who'));
  if (!found) notFound();
  const { bill } = found;
  const slip = billSlip(found);
  const note = soldOfflineText({ ...bill, soldAt: bill.createdAt }, restaurant.outlets[0].timeZone);
  return (
    <>
      <div className="bill-hide mb-6">
        <Link href={`/studio/bills?day=${bill.businessDay}`} className={`${textLink} inline-flex min-h-11 items-center gap-2`}>
          <ArrowLeft className="size-4" aria-hidden="true" />
          Bills
        </Link>
        <h1 className="mt-1 mb-4 font-display text-[clamp(2rem,6vw,3.4rem)] leading-[0.95]">Bill {bill.number}.</h1>
        {note ? <p className="-mt-1 mb-4 max-w-xl">{bill.slip ? 'Paid' : 'Sold'} without internet. {note}</p> : null}
        <PrintBill bill={slip} />
      </div>
      <div className="flex flex-wrap items-start gap-x-12 gap-y-6">
        <Receipt {...slip} />
        <WhoDidIt done={billDone(found)} says="Guests never see this, and it isn’t on the printed bill." className="w-full max-w-sm sm:w-72" />
      </div>
    </>
  );
}

/** One bill, as it was made. It prints on a receipt roll or A4. */
export default function BillPage(props: PageProps<'/studio/bills/[billId]'>) {
  return (
    <OwnerFrame current="orders">
      <Suspense fallback={<div className="h-96 animate-pulse bg-page" aria-label="Loading" />}>
        <BillContent {...props} />
      </Suspense>
    </OwnerFrame>
  );
}
