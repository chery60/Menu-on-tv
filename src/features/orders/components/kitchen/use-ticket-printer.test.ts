// @vitest-environment jsdom
import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { KitchenBoard } from '../../contract';
import { savePrinter } from '../../print/printer';
import type { SlipRow } from '../../print/slip';
import { makeBoard, type OrderSpec } from './fixtures';
import { useTicketPrinter } from './use-ticket-printer';

/** What came out, slip by slip. The drawing needs a real browser, so here a slip's number stands for its picture. */
const drawn: string[] = [];
vi.mock('../../print/draw', () => ({
  drawSlip: async (rows: readonly SlipRow[]) => {
    drawn.push(rows.flatMap((row) => (row.kind === 'pair' && row.size === 'huge' ? [row.left] : row.kind === 'dish' ? [row.name] : [])).join(' '));
    return { bytesPerRow: 1, rows: 1, data: new Uint8Array([255]) };
  },
}));

/** A Bluetooth printer. `answer` is what it says about its paper. */
function fakePort() {
  const port = {
    on: true,
    answer: null as number | null,
    open: 0,
    slips: 0,
    /** Sent, but still in the port. Closing the port before the writer loses it, as a real one does. */
    unsent: 0,
    readable: null as ReadableStream<Uint8Array> | null,
    writable: null as WritableStream<Uint8Array> | null,
  };
  return Object.assign(port, {
    async openPort() {
      if (!port.on) throw new DOMException('off', 'NetworkError');
      port.open += 1;
      let say: ReadableStreamDefaultController<Uint8Array>;
      port.readable = new ReadableStream({ start: (controller) => void (say = controller) });
      port.writable = new WritableStream({
        write(bytes) {
          if (bytes[0] === 0x10) {
            if (port.answer !== null) say.enqueue(new Uint8Array([port.answer]));
          } else port.unsent += 1;
        },
        close() {
          port.slips += port.unsent;
          port.unsent = 0;
        },
      });
    },
    async close() {
      port.open -= 1;
      port.unsent = 0;
    },
  });
}

let port: ReturnType<typeof fakePort>;
const first: OrderSpec = { number: 11, minutesAgo: 3, dishes: [{ name: 'Dosa' }] };
const next: OrderSpec = { number: 12, minutesAgo: 1, dishes: [{ name: 'Chai' }] };
const both = makeBoard([first, next]);
const show = (board: KitchenBoard) => renderHook(({ on }: { on: KitchenBoard }) => useTicketPrinter(on), { initialProps: { on: board } });

beforeEach(() => {
  localStorage.clear();
  drawn.length = 0;
  port = fakePort();
  let line: Promise<unknown> = Promise.resolve();
  Object.assign(navigator, {
    serial: { getPorts: async () => [{ get readable() { return port.readable; }, get writable() { return port.writable; }, open: () => port.openPort(), close: () => port.close() }] },
    locks: { request: (_: string, job: () => Promise<unknown>) => (line = line.then(job, job)) },
  });
  savePrinter({ wire: 'bluetooth', dots: 576, tickets: true });
});
afterEach(cleanup);

it('leaves what was on screen, prints a new order once, and not again after a reload', async () => {
  const { rerender, unmount } = show(makeBoard([first]));
  await act(async () => new Promise((resolve) => setTimeout(resolve, 20)));
  expect(drawn).toEqual([]);
  rerender({ on: both });
  await waitFor(() => expect(port.slips).toBe(1));
  expect(drawn).toEqual(['12 Chai']);
  unmount();
  show(both);
  await act(async () => new Promise((resolve) => setTimeout(resolve, 20)));
  expect(port.slips).toBe(1);
  expect(port.open).toBe(0);
});

it('prints once when two tabs show the same display', async () => {
  const tabs = [show(makeBoard([first])), show(makeBoard([first]))];
  await act(async () => new Promise((resolve) => setTimeout(resolve, 20)));
  for (const { rerender } of tabs) rerender({ on: both });
  await waitFor(() => expect(port.slips).toBe(1));
  await act(async () => new Promise((resolve) => setTimeout(resolve, 600)));
  expect(port.slips).toBe(1);
});

it('says which order isn’t on paper, leaves the printer alone until asked, then prints it once', async () => {
  const { result, rerender } = show(makeBoard([first]));
  await act(async () => new Promise((resolve) => setTimeout(resolve, 20)));
  port.on = false;
  rerender({ on: both });
  await waitFor(() => expect(result.current.stuck).toMatchObject({ orders: [12], why: expect.stringContaining('isn’t answering') }));
  const tries = drawn.length;
  rerender({ on: { ...both } });
  await act(async () => new Promise((resolve) => setTimeout(resolve, 20)));
  expect(drawn).toHaveLength(tries);
  port.on = true;
  act(() => result.current.tryAgain());
  await waitFor(() => expect(result.current.stuck).toBeNull());
  expect(port.slips).toBe(1);
});

it('says the paper is out, and sends nothing', async () => {
  const { result, rerender } = show(makeBoard([first]));
  await act(async () => new Promise((resolve) => setTimeout(resolve, 20)));
  port.answer = 0x72;
  rerender({ on: both });
  await waitFor(() => expect(result.current.stuck?.why).toContain('out of paper'));
  expect(port.slips).toBe(0);
  expect(port.open).toBe(0);
  act(() => result.current.putAside());
  expect(result.current.stuck).toBeNull();
});
