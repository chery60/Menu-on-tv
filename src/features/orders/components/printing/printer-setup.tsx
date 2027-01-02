'use client';

import { useState, useSyncExternalStore } from 'react';
import { PAPER_DOTS, printSlip, savePrinter, usePrinter, type Printer } from '../../print/printer';
import { testRows } from '../../print/slip';
import { forgetPrinters, pickPrinter, PrinterError, printerAccess, type Wire } from '../../print/transport';

interface PrinterSetupProps {
  /** The owner app and the kitchen display each bring their own look. */
  readonly buttons: { readonly primary: string; readonly quiet: string; /** Beside `quiet`: the option that is chosen. */ readonly on: string; readonly note: string };
  /** On a kitchen display: whether new orders print by themselves. */
  readonly kitchen?: boolean;
}

const PICK: Readonly<Record<Wire, string>> = { bluetooth: 'Connect by Bluetooth', usb: 'Connect by USB cable' };
const nothing = (): (() => void) => () => undefined;

/** Connects a receipt printer to this device, tries it, and forgets it (MT-114). */
export function PrinterSetup({ buttons, kitchen = false }: PrinterSetupProps) {
  const printer = usePrinter();
  // The server can't know what this browser can reach, so it says nothing and the page fills it in.
  const ready = useSyncExternalStore(
    nothing,
    () => true,
    () => false,
  );
  const [pending, setPending] = useState(false);
  const [said, setSaid] = useState<{ readonly text: string; readonly wrong: boolean } | null>(null);
  if (!ready) return <p className={buttons.note}>Looking for a printer.</p>;
  const access = printerAccess();

  const run = async (work: () => Promise<string | null>): Promise<void> => {
    if (pending) return;
    setPending(true);
    setSaid(null);
    try {
      const text = await work();
      setSaid(text ? { text, wrong: false } : null);
    } catch (error) {
      setSaid({ text: error instanceof PrinterError ? error.message : 'That didn’t work. Turn the printer off and on, then try again.', wrong: true });
    }
    setPending(false);
  };
  const connect = (wire: Wire): Promise<void> =>
    run(async () => {
      if (!(await pickPrinter(wire))) return null;
      const next: Printer = { wire, dots: printer?.dots ?? PAPER_DOTS['80 mm'], tickets: printer?.tickets ?? kitchen };
      savePrinter(next);
      return 'Connected. Pick your paper, then print a test.';
    });
  const test = (chosen: Printer): Promise<void> =>
    run(async () => {
      await printSlip(chosen, testRows('MenuOnTV'));
      return 'Sent. If nothing came out, check that it’s on and has paper.';
    });

  const answer = (
    <p role={said?.wrong ? 'alert' : 'status'} className={buttons.note}>
      {pending ? 'One moment.' : said?.text}
    </p>
  );
  if (!printer) {
    return access.can ? (
      <div className="space-y-3">
        <p className={buttons.note}>
          {kitchen ? 'New orders can print here as tickets.' : 'Print bills in one tap.'} {access.wires.includes('bluetooth') ? 'For Bluetooth, pair the printer in this device’s settings first.' : ''}
        </p>
        <div className="flex flex-wrap gap-2">
          {access.wires.map((wire, index) => (
            <button key={wire} type="button" className={index === 0 ? buttons.primary : buttons.quiet} disabled={pending} onClick={() => void connect(wire)}>
              {PICK[wire]}
            </button>
          ))}
        </div>
        {answer}
      </div>
    ) : (
      <p className={buttons.note}>{access.why}</p>
    );
  }
  return (
    <div className="space-y-4">
      <p className={buttons.note}>Connected to this device by {printer.wire === 'usb' ? 'USB cable' : 'Bluetooth'}.</p>
      <fieldset>
        <legend className={buttons.note}>Paper width</legend>
        <div className="mt-2 flex flex-wrap gap-2">
          {Object.entries(PAPER_DOTS).map(([name, dots]) => (
            <button key={name} type="button" aria-pressed={printer.dots === dots} className={`${buttons.quiet} ${printer.dots === dots ? buttons.on : ''}`} onClick={() => savePrinter({ ...printer, dots })}>
              {name}
            </button>
          ))}
        </div>
      </fieldset>
      {kitchen ? (
        <>
          <button type="button" role="switch" aria-checked={printer.tickets} className={`${buttons.quiet} ${printer.tickets ? buttons.on : ''}`} onClick={() => savePrinter({ ...printer, tickets: !printer.tickets })}>
            {printer.tickets ? 'New orders print by themselves: on' : 'New orders print by themselves: off'}
          </button>
          {printer.tickets ? <p className={buttons.note}>Keep this display on the screen. If it’s hidden, tickets wait until you open it again.</p> : null}
        </>
      ) : null}
      <div className="flex flex-wrap gap-2">
        <button type="button" className={buttons.quiet} disabled={pending} onClick={() => void test(printer)}>
          Print a test
        </button>
        {access.can ? (
          <button type="button" className={buttons.quiet} disabled={pending} onClick={() => void connect(printer.wire)}>
            Connect again
          </button>
        ) : null}
        <button
          type="button"
          className={buttons.quiet}
          disabled={pending}
          onClick={() =>
            void run(async () => {
              savePrinter(null);
              await forgetPrinters();
              return null;
            })
          }
        >
          Forget this printer
        </button>
      </div>
      {answer}
    </div>
  );
}
