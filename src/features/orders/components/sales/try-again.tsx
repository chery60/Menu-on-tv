'use client';

import { useRouter } from 'next/navigation';
import { useTransition } from 'react';
import { Busy, card, heading, quiet } from '@/components/owner/ui';

/** Instead of figures that couldn't be read. Never beside a part of a total. */
export function TryAgain({ says }: { readonly says: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  return (
    <section role="alert" className={card}>
      <h2 className={heading}>{says}</h2>
      <button type="button" className={`${quiet} mt-4 h-12!`} disabled={pending} onClick={() => start(() => router.refresh())}>
        <Busy pending={pending}>Try again</Busy>
      </button>
    </section>
  );
}
