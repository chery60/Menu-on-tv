'use client';

import { useEffect } from 'react';
import { primary } from '@/components/owner/ui';
import { markPrinted } from './start';

/** `restaurantId` when it is the whole set, which finishes the checklist's last step; one replaced card doesn't. */
export function PrintButton({ restaurantId }: { readonly restaurantId: string | null }) {
  useEffect(() => {
    if (restaurantId) markPrinted(restaurantId);
  }, [restaurantId]);
  return (
    <button type="button" className={primary} onClick={() => window.print()}>
      Print
    </button>
  );
}
