import { deviceNavigator, type SerialPortLike, type UsbDeviceLike } from './device-apis';
import { ASK_PAPER, saysNoPaper } from './escpos';

/** Sends bytes to the printer this browser may use (MT-114). It is opened for each slip and let go after, so sleep, a restart or another tab never leaves it stuck. */

export const WIRES = ['bluetooth', 'usb'] as const;
export type Wire = (typeof WIRES)[number];

export type PrinterTrouble = 'gone' | 'silent' | 'paper';
const TROUBLE: Readonly<Record<PrinterTrouble, string>> = {
  gone: 'This device has lost the printer. Connect it again.',
  silent: 'The printer isn’t answering. Check that it’s on and near, then try again.',
  paper: 'The printer is out of paper. Put in a new roll, then try again.',
};

export class PrinterError extends Error {
  constructor(readonly trouble: PrinterTrouble) {
    super(TROUBLE[trouble]);
  }
}

const OPEN_MS = 12_000;
const SEND_MS = 30_000;
/** Printers that answer do so at once. */
const ANSWER_MS = 400;
/** Bluetooth ignores the speed, but the browser asks for one. */
const BAUD = 9_600;
const USB_PRINTER = 7;
const USB_CHUNK = 16_384;

function within<T>(work: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new PrinterError('silent')), ms);
  });
  return Promise.race([work, late]).finally(() => clearTimeout(timer));
}

/** Opens it, or gives up: one that opens too late is closed again, or it would stay taken. */
async function openIn(device: SerialPortLike | UsbDeviceLike, opening: Promise<void>): Promise<void> {
  try {
    await within(opening, OPEN_MS);
  } catch (error) {
    opening.then(() => device.close()).catch(() => undefined);
    throw error;
  }
}

/** What the printer answers in a moment, or nothing. */
const answerFrom = (reading: Promise<Uint8Array | undefined>): Promise<Uint8Array> =>
  within(reading, ANSWER_MS).then(
    (bytes) => bytes ?? new Uint8Array(),
    () => new Uint8Array(),
  );

async function overSerial(port: SerialPortLike, bytes: Uint8Array<ArrayBuffer>): Promise<void> {
  await openIn(port, port.open({ baudRate: BAUD, bufferSize: 4_096 }));
  try {
    if (!port.writable) throw new PrinterError('silent');
    const writer = port.writable.getWriter();
    try {
      await within(writer.write(ASK_PAPER), SEND_MS);
      const reader = port.readable?.getReader();
      if (reader) {
        const answer = await answerFrom(reader.read().then(({ value }) => value));
        await reader.cancel().catch(() => undefined);
        reader.releaseLock();
        if (saysNoPaper(answer)) throw new PrinterError('paper');
      }
      await within(writer.write(bytes), SEND_MS);
      // Closing waits for the last bytes to leave, so the end of the slip isn't cut off.
      await within(writer.close(), SEND_MS);
    } catch (error) {
      await writer.abort().catch(() => undefined);
      throw error;
    } finally {
      writer.releaseLock();
    }
  } finally {
    await port.close().catch(() => undefined);
  }
}

async function overUsb(device: UsbDeviceLike, bytes: Uint8Array<ArrayBuffer>): Promise<void> {
  await openIn(device, device.open());
  try {
    if (!device.configuration) await device.selectConfiguration(1);
    const found = device.configuration?.interfaces.flatMap(({ interfaceNumber, alternates }) => alternates.filter((alternate) => alternate.interfaceClass === USB_PRINTER).map((alternate) => ({ interfaceNumber, alternate })))[0];
    const bulk = found?.alternate.endpoints.filter((endpoint) => endpoint.type === 'bulk');
    const out = bulk?.find((endpoint) => endpoint.direction === 'out');
    if (!found || !out) throw new PrinterError('silent');
    await device.claimInterface(found.interfaceNumber);
    if (found.alternate.alternateSetting !== 0) await device.selectAlternateInterface(found.interfaceNumber, found.alternate.alternateSetting);
    const send = async (data: Uint8Array<ArrayBuffer>): Promise<void> => {
      const { status } = await within(device.transferOut(out.endpointNumber, data), SEND_MS);
      if (status !== 'ok') throw new PrinterError('silent');
    };
    const back = bulk?.find((endpoint) => endpoint.direction === 'in');
    if (back) {
      await send(ASK_PAPER);
      const answer = await answerFrom(device.transferIn(back.endpointNumber, 64).then(({ data }) => (data ? new Uint8Array(data.buffer, data.byteOffset, data.byteLength) : undefined)));
      if (saysNoPaper(answer)) throw new PrinterError('paper');
    }
    for (let at = 0; at < bytes.length; at += USB_CHUNK) await send(bytes.slice(at, at + USB_CHUNK));
  } finally {
    await device.close().catch(() => undefined);
  }
}

/** Done means sent: a printer doesn't say that it printed. */
export async function sendBytes(wire: Wire, bytes: Uint8Array<ArrayBuffer>): Promise<void> {
  const { serial, usb } = deviceNavigator();
  try {
    if (wire === 'bluetooth') {
      const port = (await serial?.getPorts())?.[0];
      if (!port) throw new PrinterError('gone');
      await overSerial(port, bytes);
    } else {
      const device = (await usb?.getDevices())?.[0];
      if (!device) throw new PrinterError('gone');
      await overUsb(device, bytes);
    }
  } catch (error) {
    throw error instanceof PrinterError ? error : new PrinterError('silent');
  }
}

/** Shows the browser's own list of printers. Call it straight from a tap, or the browser refuses. False when nothing was picked. */
export async function pickPrinter(wire: Wire): Promise<boolean> {
  const { serial, usb } = deviceNavigator();
  try {
    // Only the one just picked is kept: a device has one printer, and the first allowed one is used.
    if (wire === 'bluetooth') {
      const picked = await serial?.requestPort();
      for (const port of (await serial?.getPorts()) ?? []) if (port !== picked) await port.forget?.();
      return picked !== undefined;
    }
    const picked = await usb?.requestDevice({ filters: [{ classCode: USB_PRINTER }] });
    for (const device of (await usb?.getDevices()) ?? []) if (device !== picked) await device.forget?.();
    return picked !== undefined;
  } catch (error) {
    if (error instanceof DOMException && error.name === 'NotFoundError') return false;
    throw error;
  }
}

export async function forgetPrinters(): Promise<void> {
  const { serial, usb } = deviceNavigator();
  for (const port of (await serial?.getPorts()) ?? []) await port.forget?.();
  for (const device of (await usb?.getDevices()) ?? []) await device.forget?.();
}

export type Access = { readonly can: true; readonly wires: readonly Wire[] } | { readonly can: false; readonly why: string };

/** How this browser can reach a printer, or what it would take. */
export function printerAccess(): Access {
  if (!window.isSecureContext) return { can: false, why: 'Printers can only be connected on a secure address, one that starts with https.' };
  const { serial, usb } = deviceNavigator();
  // Windows keeps USB printers for itself; there, Bluetooth works and so does the browser's print window.
  const windows = /Windows/.test(navigator.userAgent);
  const wires = WIRES.filter((wire) => (wire === 'bluetooth' ? serial : usb && !windows));
  return wires.length > 0 ? { can: true, wires } : { can: false, why: 'To connect a receipt printer, open this page in Chrome on an Android tablet or a computer, and keep Chrome up to date.' };
}
