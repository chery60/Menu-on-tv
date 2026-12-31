import { describe, expect, it } from 'vitest';
import { makeBoard, type OrderSpec } from '../components/kitchen/fixtures';
import type { KitchenBoard } from '../contract';
import { saysNoPaper, slipBytes, toRaster } from './escpos';
import { wrap } from './draw';
import { billRows, ticketRows, type BillSlip, type SlipRow } from './slip';
import { startFrom, toPrint, withPrinted } from './tickets';

const chai: OrderSpec = { number: 13, minutesAgo: 1, table: 'Table 4', pickupName: 'Asha', dishes: [{ name: 'Masala chai', nameHi: 'मसाला चाय', quantity: 2, note: 'No sugar' }, { name: 'Samosa', size: 'Large' }] };
const words = (rows: readonly SlipRow[]): string => rows.map((row) => Object.values(row).join(' ')).join('\n');
const idsOf = (board: KitchenBoard, printed: readonly string[]): readonly (readonly string[])[] => toPrint(board, printed).map(({ lines }) => lines.map((line) => line.id));
const change = (board: KitchenBoard, edit: (line: KitchenBoard['tickets'][number]['lines'][number]) => KitchenBoard['tickets'][number]['lines']): KitchenBoard => ({ ...board, tickets: board.tickets.map((ticket) => ({ ...ticket, lines: ticket.lines.flatMap(edit) })) });

describe('the bytes a printer gets', () => {
  it('puts the leftmost dot in the highest bit, and black as 1', () => {
    const pixels = new Uint8ClampedArray(10 * 1 * 4).fill(255);
    for (const x of [0, 9]) pixels.set([0, 0, 0, 255], x * 4);
    expect(toRaster(pixels, 10, 1)).toEqual({ bytesPerRow: 2, rows: 1, data: new Uint8Array([0b1000_0000, 0b0100_0000]) });
  });

  it('sends every row once, in short bands, then feeds on its own command, for printers with no cutter, and cuts', () => {
    const data = new Uint8Array(72 * 50).map((_, index) => index % 251);
    const bytes = slipBytes({ bytesPerRow: 72, rows: 50, data });
    expect([...bytes.subarray(0, 2)]).toEqual([0x1b, 0x40]);
    const sent: number[] = [];
    let at = 2;
    const bands: number[] = [];
    while (bytes[at + 1] === 0x76) {
      expect([...bytes.subarray(at, at + 6)]).toEqual([0x1d, 0x76, 0x30, 0, 72, 0]);
      const rows = bytes[at + 6] + bytes[at + 7] * 256;
      bands.push(rows);
      sent.push(...bytes.subarray(at + 8, at + 8 + rows * 72));
      at += 8 + rows * 72;
    }
    expect(bands).toEqual([24, 24, 2]);
    expect(sent).toEqual([...data]);
    expect([...bytes.subarray(at)]).toEqual([0x1b, 0x64, 4, 0x1d, 0x56, 66, 0]);
  });

  it('believes only an answer that says the paper is out', () => {
    expect(saysNoPaper(new Uint8Array([0x72]))).toBe(true);
    for (const answer of [[], [0x12], [0x1e], [0xff], [0x60]]) expect(saysNoPaper(new Uint8Array(answer))).toBe(false);
  });
});

describe('fitting words on the paper', () => {
  const measure = (value: string): number => [...value].length;
  it('breaks at spaces, keeps the owner’s own lines, and cuts a word only when it can’t fit', () => {
    expect(wrap('Paneer tikka roll', 8, measure)).toEqual(['Paneer', 'tikka', 'roll']);
    expect(wrap('12 MG Road\nPune', 20, measure)).toEqual(['12 MG Road', 'Pune']);
    expect(wrap('Supercalifragilistic', 8, measure)).toEqual(['Supercal', 'ifragili', 'stic']);
  });

  it('never splits a Hindi letter from its vowel sign', () => {
    expect(wrap('किकिकि', 3, measure)).toEqual(['कि', 'कि', 'कि']);
  });
});

describe('what is on a slip', () => {
  const bill: BillSlip = {
    restaurant: { name: 'Masala Mornings', address: '100 Feet Road\nBengaluru', phone: '', footer: 'Thank you.' },
    table: 'Table 4',
    orderNumbers: [13, 14],
    lines: [{ name: 'Masala chai', size: '', quantity: 2, paise: 2_700, deal: { name: 'Chai + samosa', menuPaise: 3_500 } }],
    number: 11,
    at: '2026-12-30T07:48:00.000Z',
    timeZone: 'Asia/Kolkata',
    subtotalPaise: 5_400,
    totalPaise: 4_860,
    discount: { paise: 540, percent: 10, reason: 'Regular guest' },
    payments: [{ kind: 'payment', method: 'upi', paise: 4_860, at: '' }, { kind: 'refund', method: 'cash', paise: 2_430, at: '' }],
  };

  it('has a bill’s money as it was taken and given back, and no word about tax', () => {
    const printed = words(billRows(bill));
    for (const part of ['Bill 11 Table 4', 'Orders 13, 14', '2 × Masala chai ₹54', 'Chai + samosa, instead of ₹70', 'Dishes ₹54', 'Discount 10%, Regular guest −₹5.40', 'Total ₹48.60', 'Paid, UPI ₹48.60', 'Given back, Cash −₹24.30', 'Thank you.']) expect(printed).toContain(part);
    expect(printed).not.toMatch(/tax|gst|invoice/i);
  });

  it('has the reference of the paper the guest got, when the payment was taken without internet', () => {
    const rows = billRows({ ...bill, slip: 'KTP-2' });
    expect(rows[rows.findIndex((row) => row.kind === 'pair' && row.left === 'Bill 11') + 1]).toEqual({ kind: 'text', text: 'Slip KTP-2', size: 'small' });
    expect(words(billRows(bill))).not.toContain('Slip');
  });

  it('says a bill made without internet is paid, by its reference and its orders’, and that its number comes later', () => {
    const rows = billRows({ ...bill, number: null, orderNumbers: [12], orderRefs: ['KTP-1'], slip: 'KTP-2' });
    const printed = words(rows);
    expect(printed).toContain('Paid, slip KTP-2 Table 4');
    expect(printed).toContain('Orders 12, KTP-1');
    expect(printed).toContain('Total ₹48.60');
    expect(printed).not.toMatch(/isn’t a bill|Bill \d|tax|gst|invoice/i);
    expect(rows.at(-1)).toEqual({ kind: 'text', text: 'Made without internet. The bill number comes later. Keep this slip to find it.' });
  });

  it('names an order from a cut by its reference on the amount to pay, which still isn’t a bill', () => {
    const printed = words(billRows({ ...bill, number: null, orderNumbers: [], orderRefs: ['KTP-1'], payments: [], discount: null }));
    expect(printed).toContain('Order KTP-1');
    expect(printed).toContain('This isn’t a bill');
  });

  it('puts the reference where the number goes on a ticket, and under the number once there is one', () => {
    const [ticket] = makeBoard([chai]).tickets;
    const huge = (rows: readonly SlipRow[]) => rows.find((row) => row.kind === 'pair' && row.size === 'huge');
    expect(huge(ticketRows({ ...ticket, number: 0, ref: 'KTP-1' }, ticket.lines))).toMatchObject({ left: 'KTP-1', right: 'Table 4' });
    const later = ticketRows({ ...ticket, ref: 'KTP-1' }, ticket.lines);
    expect(huge(later)).toMatchObject({ left: '13' });
    expect(later).toContainEqual({ kind: 'text', text: 'KTP-1', size: 'large', bold: true });
    expect(later).toContainEqual({ kind: 'note', text: 'No sugar' });
  });

  it('says the amount to pay isn’t a bill', () => {
    const printed = words(billRows({ ...bill, number: null, payments: [], discount: null }));
    expect(printed).toContain('Amount to pay');
    expect(printed).toContain('This isn’t a bill');
    expect(printed).not.toContain('Thank you.');
  });

  it('has the QR code to pay with on the amount to pay, and never on a bill or once it is paid (MT-93)', () => {
    const payLink = 'upi://pay?pa=name%40bank';
    const code = (changes: Partial<BillSlip>) => billRows({ ...bill, payLink, ...changes }).filter((row) => row.kind === 'text' && row.qr);
    expect(code({ number: null, payments: [] })).toEqual([{ kind: 'text', text: 'Scan to pay ₹48.60 by UPI', bold: true, qr: payLink }]);
    for (const paid of [{}, { number: null, slip: 'KTP-2' }]) expect(code(paid)).toEqual([]);
    expect(code({ number: null, payments: [], payLink: undefined })).toEqual([]);
  });

  it('gives a cook the number, place, dishes and notes, and no price or name', () => {
    const [ticket] = makeBoard([chai]).tickets;
    const printed = words(ticketRows(ticket, ticket.lines, { added: true }));
    for (const part of ['13 Table 4', 'Added to order 13', '2 Masala chai मसाला चाय', 'No sugar', '1 Samosa (Large)']) expect(printed).toContain(part);
    expect(printed).not.toMatch(/₹|Asha/);
  });
});

describe('which dishes still go on paper', () => {
  const board = makeBoard([chai]);
  const [first, second] = board.tickets[0].lines;

  it('is each dish once', () => {
    expect(idsOf(board, [])).toEqual([[first.id, second.id]]);
    const printed = withPrinted([], board.tickets[0].lines, board);
    expect(toPrint(board, printed)).toEqual([]);
    // Undone, or brought back: the same dish.
    expect(toPrint(change(board, (line) => [{ ...line, state: 'waiting' }]), printed)).toEqual([]);
  });

  it('is only the new dish when one is added, and says so', () => {
    expect(toPrint(board, [first.id])).toMatchObject([{ added: true, lines: [{ id: second.id }] }]);
    expect(toPrint(board, [])).toMatchObject([{ added: false }]);
  });

  it('isn’t the part of a dish that left a broken combo', () => {
    const broken = change(board, (line) => (line.id === first.id ? [{ ...line, quantity: 1 }, { ...line, id: `${line.id}+2`, quantity: 1 }] : [line]));
    expect(toPrint(broken, [first.id, second.id])).toEqual([]);
  });

  it('isn’t what a cook has already started from the screen', () => {
    expect(toPrint(change(board, (line) => [{ ...line, state: 'cooking' }]), [])).toEqual([]);
  });

  it('starts with the next order when a printer is connected in a rush', () => {
    const later = makeBoard([chai, { number: 14, minutesAgo: 0, dishes: [{ name: 'Dosa' }] }]);
    expect(toPrint(later, startFrom(board)).map(({ ticket }) => ticket.number)).toEqual([14]);
  });

  it('forgets old dishes, but never one still on the board', () => {
    const old = Array.from({ length: 900 }, (_, index) => `old-${index}`);
    const printed = withPrinted([first.id, ...old], [], board);
    expect(printed).toHaveLength(601);
    expect(printed).toContain(first.id);
  });
});
