'use client';

import { usePathname, useSearchParams } from 'next/navigation';
import { useEffect } from 'react';
import { DEMO_PARAM } from '@/features/accounts/demo-param';

/**
 * Keeps the demo this page was opened for in its address (MT-35). Everything done on the page is sent from there, so
 * `guard.ts` can turn away an old tab once the rep has opened another demo, and no form has to say which one it is for.
 */
export function DemoHere({ demoId }: { readonly demoId: string }) {
  // Moving to another page or changing the address takes it away, so it is put back after each.
  usePathname();
  useSearchParams();
  useEffect(() => {
    const here = new URL(window.location.href);
    if (here.searchParams.get(DEMO_PARAM) === demoId) return;
    here.searchParams.set(DEMO_PARAM, demoId);
    // Null, so Next.js takes the address over and keeps it when it refreshes the page.
    window.history.replaceState(null, '', here);
  });
  return null;
}
