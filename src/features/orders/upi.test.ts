import { describe, expect, it } from 'vitest';
import { qrPath } from '@/lib/qr-path';
import { upiAmount, upiCheckLink, upiLink, upiSchema, UPI_LIMITS, type UpiPayment } from './upi';

const upi = { id: 'chai.point-1@okbank', name: 'Chai Point' };
const at = (time: string): string => `2027-01-01T${time}:00.000Z`;
const order = (number: number | null, placedAt = at('07:30'), ref?: string) => ({ number, placedAt, ref });
const link = (change: Partial<UpiPayment> = {}): string => upiLink({ upi, orders: [order(42)], table: null, timeZone: 'Asia/Kolkata', paise: 34_000, mode: 'qr', ...change }) ?? '';
/** What a UPI app reads: a + stays a +. */
const read = (text: string): Record<string, string> => Object.fromEntries(text.slice('upi://pay?'.length).split('&').map((pair) => pair.split('=').map(decodeURIComponent)));

describe('the UPI ID', () => {
  const problem = (id: string): string | undefined => upiSchema.safeParse({ id, name: 'Chai Point' }).error?.issues[0].message;

  it('is letters, numbers, dots, hyphens and underscores, then a bank', () => {
    for (const id of ['name@bank', '9876543210@ybl', 'a.b-c_d@okhdfcbank', 'Q12345@ybl']) expect(problem(id)).toBeUndefined();
    expect(upiSchema.parse({ id: ' name@bank ', name: ' Chai ' })).toEqual({ id: 'name@bank', name: 'Chai' });
  });

  it('says why not, and knows an email address', () => {
    expect(problem('name@gmail.com')).toBe('That’s an email address. A UPI ID looks like name@bank.');
    for (const id of ['', 'name', '@bank', 'name@', 'na me@bank', 'name@ok-bank', 'name@bank@bank', 'नाम@bank', 'name@bank&am=1']) expect(problem(id)).toMatch(/^A UPI ID looks like name@bank/);
    expect(problem(`${'x'.repeat(UPI_LIMITS.id)}@bank`)).toMatch(/100 characters/);
    expect(upiSchema.safeParse({ id: 'name@bank', name: ' ' }).error?.issues[0].message).toMatch(/name guests see/);
  });
});

describe('the link', () => {
  it('has the spec’s fields in its order, and the amount with two decimals', () => {
    expect(link()).toBe('upi://pay?pa=chai.point-1%40okbank&pn=Chai%20Point&tr=42-20270101&tn=Order%2042&am=340.00&cu=INR&mode=01');
    expect(read(link({ mode: 'link' })).mode).toBe('04');
    expect([30_600, 20_600, 5, 101].map(upiAmount)).toEqual(['306.00', '206.00', '0.05', '1.01']);
  });

  it('gives back a name with a space, &, + or Hindi exactly, and never uses + for a space', () => {
    for (const name of ['Salt & Pepper', 'A+B=C? #1', 'मसाला चाय', 'Café 100%']) {
      const text = link({ upi: { ...upi, name } });
      expect(read(text)).toMatchObject({ pn: name, am: '340.00' });
      expect(text).not.toMatch(/[+ ]/);
    }
  });

  it('survives half an emoji in a table’s name', () => {
    expect(read(link({ table: 'Table \ud83c', orders: [order(41), order(42)] })).tn).toBe('Table \ufffd, orders 41, 42');
  });

  it('names every order of a table, oldest first, whatever order they come in', () => {
    const orders = [order(42, at('07:40')), order(41, at('07:10'))];
    expect(read(link({ orders, table: 'Table 4' }))).toMatchObject({ tr: '41-20270101', tn: 'Table 4, orders 41, 42' });
    expect(read(link({ table: 'Table 4' })).tn).toBe('Order 42');
  });

  it('takes the ordering day, so an order at 1 am belongs to the night before', () => {
    expect(read(link({ orders: [order(42, '2027-01-01T19:30:00.000Z')] })).tr).toBe('42-20270101');
  });

  it('goes by the reference on paper for an order that has no number yet', () => {
    expect(read(link({ orders: [order(null, at('07:30'), 'KTP-1')] }))).toMatchObject({ tr: 'KTP-1', tn: 'Order KTP-1' });
    expect(read(link({ table: 'Table 4', orders: [order(12), order(null, at('07:50'), 'KTP-1')] }))).toMatchObject({ tr: '12-20270101', tn: 'Table 4, orders 12, KTP-1' });
  });

  it('only counts the orders when naming them all would make the code hard to scan', () => {
    expect(read(link({ table: 'Table 4', orders: Array.from({ length: 20 }, (_, index) => order(index + 100)) })).tn).toBe('Table 4, 20 orders');
  });

  it('is nothing when nothing is due, and has no amount to check whose account it is', () => {
    for (const change of [{ paise: 0 }, { orders: [] }]) expect(link(change)).toBe('');
    expect(upiCheckLink(upi)).toBe('upi://pay?pa=chai.point-1%40okbank&pn=Chai%20Point&mode=01');
  });
});

describe('its QR code', () => {
  /** A 58 mm printer's paper, in dots, and the fewest dots a square needs to print clean. */
  const [PAPER, FEWEST] = [384, 3];

  it('keeps every square wide enough for 58 mm paper, with the longest Hindi name and table', () => {
    const longest = link({ upi: { id: `${'x'.repeat(25)}@okhdfcbank`, name: 'म'.repeat(UPI_LIMITS.name) }, table: 'म'.repeat(40), orders: [order(141), order(142)] });
    expect(Math.floor(PAPER / qrPath(longest).size)).toBeGreaterThanOrEqual(FEWEST);
    expect(Math.floor(PAPER / qrPath(link()).size)).toBeGreaterThanOrEqual(6);
  });
});
