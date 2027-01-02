'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import type { KitchenBoard } from '../../contract';
import { markPrinted, printTickets, usePrinter, waitingToPrint } from '../../print/printer';
import { ticketRows } from '../../print/slip';
import { PrinterError } from '../../print/transport';
import { openLines } from './board-view';

export interface TicketPrinter {
  /** Orders that should be on paper and aren't, and why. Stays until they are printed, started or put aside. */
  readonly stuck: { readonly orders: readonly number[]; readonly why: string } | null;
  readonly tryAgain: () => void;
  readonly putAside: () => void;
}

/** Prints each new ticket on this display's printer, once (MT-114). The board never waits for it. */
export function useTicketPrinter(board: KitchenBoard): TicketPrinter {
  const printer = usePrinter();
  const [failed, setFailed] = useState<{ readonly lineIds: readonly string[]; readonly why: string } | null>(null);
  const busy = useRef(false);
  const boardRef = useRef(board);

  const run = useCallback(async (): Promise<void> => {
    if (!printer?.tickets || busy.current) return;
    busy.current = true;
    try {
      // An order that arrives while this prints is picked up before stopping.
      while (waitingToPrint(boardRef.current).length > 0) await printTickets(printer, boardRef.current, ({ ticket, lines, added }) => ticketRows(ticket, lines, { added }));
      setFailed(null);
    } catch (error) {
      setFailed({
        lineIds: waitingToPrint(boardRef.current).flatMap(({ lines }) => lines.map((line) => line.id)),
        why: error instanceof PrinterError ? error.message : 'The printer didn’t work. Try again.',
      });
    }
    busy.current = false;
  }, [printer]);

  useEffect(() => {
    boardRef.current = board;
    if (!printer?.tickets) return;
    // After a failure only a new dish is worth another go by itself: trying on every refresh would hold up the printer.
    const waiting = waitingToPrint(board).flatMap(({ lines }) => lines);
    if (!waiting.some((line) => !failed?.lineIds.includes(line.id))) return;
    const soon = setTimeout(() => void run(), 0);
    return () => clearTimeout(soon);
  }, [board, printer, failed, run]);

  const stuck = printer?.tickets && failed ? board.tickets.filter((ticket) => ticket.lines.some((line) => line.state === 'waiting' && failed.lineIds.includes(line.id))) : [];
  return {
    stuck: failed && stuck.length > 0 ? { orders: [...new Set(stuck.map((ticket) => ticket.number))], why: failed.why } : null,
    tryAgain: () => void run(),
    putAside: () => {
      markPrinted(board, stuck.flatMap(openLines));
      setFailed(null);
    },
  };
}
