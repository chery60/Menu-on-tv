import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { getAccountsRepository } from '@/features/accounts/repository';
import { loadSales } from './sales-report';
import { accessOf, at, Books, DISHES } from './verify-books';
import { openCafe, setClock, type Cafe } from './verify-harness';
import { closeStorage, openStorage, startPostgres, stopPostgres, STORES } from './verify-storage';

/** QA's checks of the Sales download (MT-117, slice 3; PRD "Download", "The file is safe to open", checks 14, 15 and 17), read back as a spreadsheet reads it. */

vi.mock('server-only', () => ({}));
vi.mock('@/lib/document-store', async (original) => (await import('./verify-storage')).switchable(await original<typeof import('@/lib/document-store')>()));
vi.mock('next/cache', () => ({ refresh: vi.fn() }));
vi.mock('next/server', async (original) => ({ ...(await original<typeof import('next/server')>()), connection: async () => undefined }));
const session = vi.hoisted(() => ({ token: null as string | null }));
vi.mock('next/headers', () => ({
  headers: async () => new Headers({ host: 'localhost:3000' }),
  cookies: async () => ({ get: (name: string) => (session.token && name === 'mt_session' ? { name, value: session.token } : undefined), set: () => undefined, delete: () => undefined }),
}));
const { GET } = await import('@/app/studio/sales/file/route');

beforeAll(startPostgres, 60_000);
afterAll(stopPostgres);

const { dosa, half, biryani, chai } = DISHES;

/** Rows and cells as Excel splits them: quotes, doubled quotes, commas and new lines inside quotes. */
function parse(text: string): readonly (readonly string[])[] {
  const rows: string[][] = [[]];
  let cell = '';
  let quoted = false;
  for (let index = 0; index < text.length; index += 1) {
    const letter = text[index];
    if (quoted) {
      if (letter === '"' && text[index + 1] === '"') cell += text[(index += 1)];
      else if (letter === '"') quoted = false;
      else cell += letter;
    } else if (letter === '"') quoted = true;
    else if (letter === ',' || letter === '\n') {
      rows.at(-1)?.push(cell.replace(/\r$/, ''));
      cell = '';
      if (letter === '\n') rows.push([]);
    } else cell += letter;
  }
  if (cell || (rows.at(-1)?.length ?? 0) > 0) rows.at(-1)?.push(cell);
  return rows.filter((row) => row.length > 0);
}

describe.each(STORES)('the Sales download, on %s', (store) => {
  let cafe: Cafe;
  let books: Books;
  beforeEach(async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: at('2026-12-29 09:00') });
    await openStorage(store);
    for (const level of ['info', 'warn', 'error'] as const) vi.spyOn(console, level).mockImplementation(() => undefined);
    cafe = await openCafe();
    session.token = cafe.token;
    books = new Books(cafe.restaurant);
  });
  afterEach(async () => {
    session.token = null;
    await closeStorage();
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  const ask = (query: string): Promise<Response> => GET(new Request(`http://localhost:3000/studio/sales/file${query}`, { headers: { host: 'localhost:3000' } }));
  const file = async (query: string) => {
    const response = await ask(query);
    const bytes = new Uint8Array(await response.arrayBuffer());
    const [head, ...rows] = parse(new TextDecoder('utf-8').decode(bytes));
    const at = (name: string): number => {
      const index = head.findIndex((title) => title.trim().toLowerCase() === name.toLowerCase());
      if (index < 0) throw new Error(`No column called ${name}. There are: ${head.join(', ')}`);
      return index;
    };
    const column = (name: string): readonly string[] => rows.map((row) => row[at(name)]);
    const total = (name: string): number => Math.round(column(name).reduce((sum, cell) => sum + (cell === '' ? 0 : Number(cell)), 0) * 100);
    return { response, bytes, head, rows, column, total, text: new TextDecoder('utf-8').decode(bytes) };
  };

  it('one row for each bill and each refund, and cash, UPI and card add up to the page (14)', async () => {
    const first = await books.sell({ when: '2026-12-28 13:10', sold: [{ ...dosa, quantity: 2 }, half], paid: { cash: 330 }, from: 'table', table: 'Table 1' });
    await books.sell({ when: '2026-12-28 20:30', sold: [biryani, { ...chai, quantity: 2 }], off: 31, paid: { upi: 200, card: 79 } });
    await books.giveBack(first, '2026-12-29 12:00', 'cash', 100);
    await books.sell({ when: '2026-12-29 14:00', sold: [{ ...chai, each: 30.5 }], paid: { upi: 30.5 }, reached: '2026-12-29 15:00' });
    // Another week's.
    await books.sell({ when: '2026-12-27 14:00', sold: [biryani], paid: { cash: 250 } });
    setClock(at('2026-12-30 09:00'));
    const { response, bytes, head, rows, column, total } = await file('?by=week&on=2026-12-29');
    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toMatch(/^text\/csv/);
    expect(response.headers.get('content-disposition')).toMatch(/^attachment/);
    expect(response.headers.get('cache-control')).toMatch(/no-store/);
    expect([...bytes.slice(0, 3)]).toEqual([0xef, 0xbb, 0xbf]);
    expect(head).toHaveLength(14);
    expect(rows.every((row) => row.length === head.length)).toBe(true);
    expect(rows).toHaveLength(4);
    const page = await loadSales(accessOf(cafe.restaurant), { by: 'week', on: '2026-12-29' }, new Date());
    // By hand: cash 330 − 100, UPI 200 + 30.50, card 79.
    expect([total('Cash'), total('UPI'), total('Card')]).toEqual([23_000, 23_050, 7_900]);
    expect(page?.takings.byMethod).toEqual({ cash: 23_000, upi: 23_050, card: 7_900 });
    for (const name of ['Cash', 'UPI', 'Card', 'Discount', 'Billed']) for (const cell of column(name)) expect(cell).toMatch(/^(-?\d+(\.\d{1,2})?)?$/);
    const text = JSON.stringify(rows);
    expect(text.match(/"Bill"/g)).toHaveLength(3);
    expect(text.match(/"Refund"/g)).toHaveLength(1);
    const refund = rows.find((row) => row.includes('Refund')) ?? [];
    expect(refund).toContain('-100');
    expect(rows.find((row) => row.includes('Table 1') && row.includes('Bill'))).toEqual(expect.arrayContaining(['330']));
    expect(text).toContain('QAA-3');
    expect(text).toContain('30.5');
  });

  it.each([
    ['=1+1'], ['+91 98'], ['-chai'], ['@Home'], ['\t=1+1'], ['\n=1+1'], ['\r=1+1'], ['=HYPERLINK("http://x","y")'],
    // Spaces before it, and the full-width signs of a Chinese or Japanese keyboard, which some spreadsheets run too.
    [' =1+1'], ['  @Home'], ['\u00a0=1+1'], ['＝1+1'], ['＋91 98'], ['－chai'], ['＠Home'],
  ])('a dish and a table called %j open as text (14)', async (name) => {
    await books.sell({ when: '2026-12-29 08:00', sold: [{ dish: name, id: 'x', category: name, each: 10 }, chai], paid: { cash: 40 }, table: name });
    const { rows, total } = await file('?by=day&on=2026-12-29');
    expect(rows).toHaveLength(1);
    // A spreadsheet runs a cell that starts with one of these, unless it is a plain number.
    for (const cell of rows[0]) if (!/^-?\d+(\.\d+)?$/.test(cell)) expect(cell).not.toMatch(/^\s*[=+\-@＝＋－＠\t\r\n]/);
    expect(rows[0].join('|')).toContain(name.trim().replaceAll(/\s+/g, ' ').slice(1, 4));
    expect(total('Cash')).toBe(4_000);
  });

  it('“मसाला चाय”, commas, quotes and new lines come back as they were', async () => {
    await books.sell({ when: '2026-12-29 08:00', sold: [{ dish: 'मसाला चाय', id: 'm', category: 'चाय', each: 20 }, { dish: 'Dosa, "crisp"', id: 'd', category: 'Mains', each: 30 }], paid: { cash: 50 } });
    const { rows } = await file('?by=day&on=2026-12-29');
    expect(rows).toHaveLength(1);
    expect(rows[0].join('|')).toContain('मसाला चाय');
    expect(rows[0].join('|')).toContain('Dosa, "crisp"');
  });

  it('says nothing about a guest or why a discount was given, and isn’t called a tax report (14, 17)', async () => {
    await books.sell({ when: '2026-12-29 08:00', sold: [dosa], off: 20, reason: 'Meera’s birthday', paid: { cash: 100 } });
    const { text, response } = await file('?by=day&on=2026-12-29');
    expect(`${text}${JSON.stringify([...response.headers])}`).not.toMatch(/Meera|birthday|\btax\b|GST|invoice/i);
  });

  it('Day is the ordering day the row counts on, and Paid at is when the money really moved', async () => {
    const late = await books.sell({ when: '2026-12-29 01:10', sold: [dosa], paid: { cash: 120 } });
    await books.sell({ when: '2026-12-29 04:00', sold: [chai], paid: { upi: 30 } });
    await books.giveBack(late, '2026-12-30 00:05', 'cash', 20);
    setClock(at('2026-12-30 09:00'));
    const { head, column } = await file('?by=week&on=2026-12-29');
    expect(head).not.toContain('Date');
    // Monday's bill was paid at ten past one in the night to Tuesday, and Tuesday's refund just after midnight.
    expect(column('Day')).toEqual(['2026-12-28', '2026-12-29', '2026-12-29']);
    expect([...column('Paid at')].sort()).toEqual(['2026-12-29 01:10', '2026-12-29 04:00', '2026-12-30 00:05']);
    expect((await file('?by=day&on=2026-12-28')).column('Paid at')).toEqual(['2026-12-29 01:10']);
  });

  it('a refund keeps the number and slip of its bill, also when the bill is from long before', async () => {
    const old = await books.sell({ when: '2026-10-02 13:00', sold: [dosa], paid: { cash: 120 }, table: 'Table 7', reached: '2026-10-02 18:00' });
    await books.sell({ when: '2026-12-28 13:00', sold: [chai], paid: { cash: 30 } });
    await books.giveBack(old, '2026-12-28 14:00', 'upi', 120);
    const { rows } = await file('?by=day&on=2026-12-28');
    expect(rows).toHaveLength(2);
    expect(rows.find((row) => row.includes('Refund'))).toEqual(expect.arrayContaining([String(old.number), 'QAA-1', '-120']));
  });

  it('a day with nothing is a file with only its first row', async () => {
    const { response, rows } = await file('?by=day&on=2026-12-28');
    expect(response.status).toBe(200);
    expect(rows).toEqual([]);
  });

  it('an address that can’t be read gives today, never a fault or a header someone wrote', async () => {
    await books.sell({ when: '2026-12-29 08:00', sold: [dosa], paid: { cash: 120 } });
    for (const query of ['', '?by=decade&on=2026-02-31', '?on=2099-01-01', '?by=day%0d%0aX-Bad:1&on=%22%0d%0aX-Bad:1', '?on=2026-12-28&on=2026-12-27&by=day']) {
      const { response, rows } = await file(query);
      expect(response.status).toBe(200);
      expect(response.headers.get('x-bad')).toBeNull();
      if (!query.includes('12-28')) expect(rows).toHaveLength(1);
    }
  });

  it('is 401 signed out and 403 for staff, with no figures in either, and another restaurant’s owner gets only their own (15)', async () => {
    await books.sell({ when: '2026-12-29 08:00', sold: [dosa], paid: { cash: 120 } });
    session.token = null;
    const out = await ask('?by=day&on=2026-12-29');
    expect([out.status, (await out.text()).includes('dosa')]).toEqual([401, false]);
    const accounts = getAccountsRepository();
    await accounts.addPerson(cafe.id, { channel: 'phone', value: '+919811111111' }, 'staff', new Date());
    const started = await accounts.startSignIn({ channel: 'phone', value: '+919811111111' }, new Date());
    if (started.status !== 'sent') throw new Error('expected a code');
    const verified = await accounts.verifySignIn(started.challengeId, started.code, new Date());
    if (verified.status !== 'signed-in') throw new Error('expected to sign in');
    session.token = verified.token;
    const staff = await ask('?by=day&on=2026-12-29');
    expect([staff.status, (await staff.text()).includes('dosa')]).toEqual([403, false]);
    const other = await openCafe();
    session.token = other.token;
    expect((await file('?by=day&on=2026-12-29')).rows).toEqual([]);
  });
});
