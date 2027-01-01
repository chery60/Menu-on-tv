import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { Suspense } from 'react';
import { CornerHere } from '@/components/owner/frame-here';
import { safeNextPath } from '@/features/accounts/next-path';
import { loadCounter } from '@/features/counter/studio';
import { CounterKeeper } from '@/features/orders/offline';

export const metadata: Metadata = {
  title: 'Who’s here?',
  robots: { index: false, follow: false },
};

async function Names({ searchParams }: PageProps<'/studio/counter'>) {
  const next = safeNextPath((await searchParams).next);
  const counter = await loadCounter();
  if (!counter) redirect(`/sign-in?next=${encodeURIComponent(next)}`);
  if (counter.here) redirect(next);
  return <CornerHere counter={counter} />;
}

/** The names at a shared counter that nobody is in at, before any page of it (MT-118). Whoever comes in goes on to `next`. */
export default function CounterPage(props: PageProps<'/studio/counter'>) {
  return (
    <div className="site min-h-dvh bg-night">
      <CounterKeeper />
      <Suspense>
        <Names {...props} />
      </Suspense>
    </div>
  );
}
