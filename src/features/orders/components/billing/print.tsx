'use client';

import Link from 'next/link';
import { useState } from 'react';
import { Busy, Feedback, primary, quiet, textLink, type Notice } from '@/components/owner/ui';
import { printSlip, usePrinter } from '../../print/printer';
import { billRows, type BillSlip } from '../../print/slip';
import { PrinterError } from '../../print/transport';

/** A slip on its way to this device's receipt printer. */
export function useSlip(): { readonly pending: boolean; readonly state: Notice; readonly print: (load: () => Promise<BillSlip>) => Promise<void> } {
  const printer = usePrinter();
  const [pending, setPending] = useState(false);
  const [state, setState] = useState<Notice>({ status: 'idle' });
  return {
    pending,
    state,
    print: async (load) => {
      if (!printer || pending) return;
      setPending(true);
      setState({ status: 'idle' });
      try {
        await printSlip(printer, billRows(await load()));
        setState({ status: 'ok', message: 'Sent to the printer.' });
      } catch (error) {
        setState({ status: 'error', message: error instanceof PrinterError ? error.message : 'That didn’t print. Check the internet, then try again.' });
      }
      setPending(false);
    },
  };
}

/** Prints on this device's receipt printer in one tap, or in the browser's print window when it has none. */
export function PrintBill({ bill }: { readonly bill: BillSlip }) {
  const printer = usePrinter();
  const { pending, state, print } = useSlip();
  if (!printer) {
    return (
      <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
        <button type="button" className={primary} onClick={() => window.print()}>
          Print
        </button>
        <Link href="/studio/bills#printer" className={`${textLink} inline-flex min-h-11 items-center`}>
          Connect a receipt printer
        </Link>
      </div>
    );
  }
  return (
    <div>
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" className={primary} disabled={pending} onClick={() => void print(async () => bill)}>
          <Busy pending={pending}>Print</Busy>
        </button>
        <button type="button" className={`${quiet} h-12`} onClick={() => window.print()}>
          Print another way
        </button>
      </div>
      <Feedback state={state} />
    </div>
  );
}
