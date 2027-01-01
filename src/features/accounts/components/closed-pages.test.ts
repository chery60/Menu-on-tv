import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { CantOpen } from './cant-open';
import { closedPage, openedBy } from './closed-pages';

const STUDIO = join(import.meta.dirname, '../../../app/studio');
const pages = readdirSync(STUDIO, { recursive: true })
  .map(String)
  .filter((file) => file.endsWith('page.tsx'))
  .map((file) => ({ path: `/studio/${file.replace(/\/?page\.tsx$/, '')}`, text: readFileSync(join(STUDIO, file), 'utf8') }));

describe('a page someone can’t open', () => {
  // A page that asks for something else than it says here would send people round and round.
  it('asks for what it is listed with, on every page that sends people there', () => {
    const sends = pages.flatMap(({ text }) => [...text.matchAll(/requirePermission\((?:code \? )?(?:initialCode \? )?[^'`]*['`]([^'`$?]+)[^)]*?'([a-z-]+\.[a-z-]+)'\)/g)].map(([, path, needs]) => ({ path: path.replace(/\/$/, ''), needs })));
    expect(sends.length).toBeGreaterThan(15);
    const listed = sends.filter(({ needs }) => !['orders.see', 'restaurant.see', 'stock.record'].includes(needs) && needs !== 'bills.take-payment');
    expect(listed.map(({ path }) => ({ path, needs: closedPage(path)?.needs }))).toEqual(listed);
  });

  it('knows a page under another from that one, and has none for what everyone opens', () => {
    expect(closedPage('/studio/tvs/plays')?.name).toBe('what the TVs played');
    expect(closedPage('/studio/tvs?code=AB12')?.name).toBe('TVs');
    expect(closedPage('/studio/bills/b1')?.name).toBe('Bills');
    expect(['/studio', '/studio/orders', '/studio/stock', '/studio/restaurant'].map(closedPage)).toEqual([null, null, null, null]);
    expect(existsSync(join(STUDIO, 'closed/page.tsx'))).toBe(true);
  });

  it('says who can, and that a PIN isn’t enough for an owner', () => {
    expect([openedBy('sales.see'), openedBy('menu.edit'), openedBy('bills.see')]).toEqual(['owner', 'manager', 'counter']);
    expect(renderToStaticMarkup(CantOpen({ page: 'Sales', opens: 'owner' }))).toContain('Only an owner can open Sales.');
    expect(renderToStaticMarkup(CantOpen({ page: 'Sales', opens: 'owner', isOwnerByPin: true }))).toContain('You can’t open Sales with a PIN.');
  });
});
