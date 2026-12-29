'use client';

import { useEffect } from 'react';
import { primary } from '@/components/owner/ui';
import { markPrinted } from './start';

export function PrintButton() {
  useEffect(markPrinted, []);
  return (
    <button type="button" className={primary} onClick={() => window.print()}>
      Print
    </button>
  );
}
