import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { PlayedRow, PlaysReport } from '../plays-contract';
import { TvHours } from './plays-list';
import { PlaysView } from './plays-view';
import { entryText, KIND_NOTES, playsText } from './words';

const days = ['2026-12-26', '2026-12-27', '2026-12-28', '2026-12-29', '2026-12-30', '2026-12-31', '2027-01-01'];
const row = (more: Partial<PlayedRow> = {}): PlayedRow => {
  const counts = more.days ?? [0, 0, 0, 0, 0, 4, 1];
  const plays = counts.reduce((sum, count) => sum + count, 0);
  return { key: 'promo-a', kind: 'promo', name: 'Chai and samosa', isRemoved: false, days: counts, plays, tvs: [{ key: 'tv', name: 'Counter TV', plays, hours: [{ hour: 13, plays }] }], ...more };
};
const report = (rows: readonly PlayedRow[]): PlaysReport => ({ days, rows, plays: rows.reduce((sum, { plays }) => sum + plays, 0) });
const draw = (rows: readonly PlayedRow[], more: { playedBefore?: boolean; hasTv?: boolean } = {}): string => renderToStaticMarkup(createElement(PlaysView, { report: report(rows), playedBefore: true, hasTv: true, ...more }));

describe('what your TVs played', () => {
  it('lists each row with its days and total, for a phone and for a computer', () => {
    const html = draw([row(), row({ key: 'menu', kind: 'menu', name: 'Menu', days: [1200, 0, 0, 0, 0, 0, 0] })]);
    expect(html).toContain('1,205 plays in all.');
    expect(html).toContain('Sat 26');
    expect(html.match(/Today<\//g)).toHaveLength(3);
    expect(html.match(/<button/g)).toHaveLength(4);
    expect(html).toContain('Download the last 30 days (CSV)');
  });

  it('dims a row that is gone, without saying twice what it was', () => {
    const html = draw([row({ name: 'A removed promo', isRemoved: true })]);
    expect(html).toContain('text-night-dim">A removed promo');
    expect(html).not.toContain('>Promo<');
  });

  it('wraps the week over two lines on a phone only when a day passes a lakh', () => {
    expect(draw([row({ days: [99_999, 0, 0, 0, 0, 0, 0] })])).toContain('grid-cols-7');
    expect(draw([row({ days: [100_000, 0, 0, 0, 0, 0, 0] })])).toContain('grid-cols-4');
  });

  it('says what to do when nothing has played, and offers the file only when it has something in it', () => {
    const none = draw([], { playedBefore: false, hasTv: false });
    expect(none).toContain('Nothing played yet.');
    expect(none).toContain('Connect a TV');
    expect(none).not.toContain('CSV');
    const off = draw([]);
    expect(off).toContain('Nothing played in the last 7 days.');
    expect(off).toContain('Check your TVs');
    expect(off).toContain('CSV');
  });

  it('fills in the one hour with the most plays and names it, and none when hours tie', () => {
    const hours = (...plays: number[]): string => renderToStaticMarkup(createElement('ul', null, createElement(TvHours, { tv: { key: 'tv', name: 'Counter TV', plays: 9, hours: plays.map((count, index) => ({ hour: 12 + index, plays: count })) } })));
    expect(hours(3, 5, 1)).toContain('Most plays from 1 to 2 pm.');
    expect(hours(3, 5, 1).match(/bg-night/g)).toHaveLength(1);
    for (const html of [hours(4, 4, 1), hours(4)]) expect(html).not.toMatch(/Most plays|bg-night/);
  });

  it('never claims that anyone saw something', () => {
    const words = [draw([row()]), draw([]), draw([], { playedBefore: false }), entryText(3), entryText(0), entryText(null), ...Object.values(KIND_NOTES)].join(' ');
    expect(words).not.toMatch(/\b(views?|viewed|viewers?|impressions?|audience|reach(ed)?|saw|seen|watched|people|guests?|customers?)\b/i);
  });

  it('counts in words on the TVs tab', () => {
    expect(playsText(1)).toBe('1 play');
    expect(entryText(126_317)).toBe('1,26,317 plays in the last 7 days.');
    expect(entryText(0)).toBe('Counts start when a TV is on air.');
    expect(entryText(null)).not.toMatch(/\d/);
  });
});
