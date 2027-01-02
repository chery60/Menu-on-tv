'use client';

import type { ReactNode } from 'react';
import type { Notice } from '@/components/owner/ui';
import { usePrinter } from '../../print/printer';
import type { SlipRow } from '../../print/slip';
import { usePrintWindow, useSlip } from '../billing/print';

/** Prints without internet: on this device's receipt printer, or in the browser's print window when it has none. */
export function usePaper(): {
  readonly hasPrinter: boolean;
  readonly pending: boolean;
  readonly state: Notice;
  /** Draw it somewhere: it is what the print window prints. */
  readonly paper: ReactNode;
  /** True only when a receipt printer took it. The print window never says whether anything came out. */
  readonly print: (papers: readonly (readonly SlipRow[])[]) => Promise<boolean>;
} {
  const hasPrinter = usePrinter() !== null;
  const { pending, state, print } = useSlip();
  const { paper, open } = usePrintWindow();
  return {
    hasPrinter,
    pending,
    state,
    paper,
    print: async (papers) => {
      if (hasPrinter) return print(async () => papers);
      open(papers);
      return false;
    },
  };
}
