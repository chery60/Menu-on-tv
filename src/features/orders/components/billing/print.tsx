'use client';

import Link from 'next/link';
import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { createPortal, flushSync } from 'react-dom';
import { Busy, Feedback, primary, quiet, textLink, type Notice } from '@/components/owner/ui';
import { printSlip, usePrinter } from '../../print/printer';
import { billRows, type BillSlip, type SlipRow } from '../../print/slip';
import { PrinterError } from '../../print/transport';
import { Slip } from './receipt';

/** One piece of paper. */
type Paper = readonly SlipRow[];

/** Slips on their way to this device's receipt printer. `print` says whether they all went. */
export function useSlip(): { readonly pending: boolean; readonly state: Notice; readonly print: (load: () => Promise<readonly Paper[]>) => Promise<boolean> } {
  const printer = usePrinter();
  const [pending, setPending] = useState(false);
  const [state, setState] = useState<Notice>({ status: 'idle' });
  return {
    pending,
    state,
    print: async (load) => {
      if (!printer || pending) return false;
      setPending(true);
      setState({ status: 'idle' });
      let papers: readonly Paper[] | null = null;
      try {
        papers = await load();
        for (const paper of papers) await printSlip(printer, paper);
        setState({ status: 'ok', message: 'Sent to the printer.' });
        return true;
      } catch (error) {
        setState({ status: 'error', message: error instanceof PrinterError ? error.message : papers ? 'That didn’t print. Try again.' : 'That didn’t print. Check the internet, then try again.' });
        return false;
      } finally {
        setPending(false);
      }
    },
  };
}

/** The browser's own print window for slips a page doesn't show, for a page that can't go to another one (MT-115). */
export function usePrintWindow(): { readonly paper: ReactNode; readonly open: (papers: readonly Paper[]) => void } {
  const [papers, setPapers] = useState<readonly Paper[] | null>(null);
  useEffect(() => {
    if (!papers) return;
    const done = (): void => setPapers(null);
    window.addEventListener('afterprint', done);
    return () => window.removeEventListener('afterprint', done);
  }, [papers]);
  const open = useCallback((next: readonly Paper[]): void => {
    flushSync(() => setPapers(next));
    window.print();
  }, []);
  return {
    open,
    paper: papers
      ? createPortal(
          <div className="print-only">
            {papers.map((rows, index) => (
              <Slip key={index} rows={rows} name="Slip to print" />
            ))}
          </div>,
          document.body,
        )
      : null,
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
        <button type="button" className={primary} disabled={pending} onClick={() => void print(async () => [billRows(bill)])}>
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
