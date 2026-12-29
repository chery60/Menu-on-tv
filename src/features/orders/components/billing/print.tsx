'use client';

import { primary } from '@/components/owner/ui';

export function PrintBill() {
  return (
    <button type="button" className={primary} onClick={() => window.print()}>
      Print
    </button>
  );
}
