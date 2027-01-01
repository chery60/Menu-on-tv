// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { fitColumns } from './menu-fit';

/** A page of three dishes, two with a badge under the name, that is whole once `isEnough` says so. What it looks like is measured in src/verify/check-menu-whole.mjs. */
function pageOf(isEnough: (columns: HTMLElement) => boolean): HTMLElement {
  document.body.innerHTML = `<div class="scr-columns"><ul>
    <li class="scr-row"><span class="scr-row-label">Dal</span><span class="scr-badge" id="beside">New</span></li>
    <li class="scr-row"><span class="scr-row-label">Hyderabadi chicken dum biryani</span><span class="scr-badge" id="under">Spicy</span></li>
    <li class="scr-row"><span class="scr-row-label">Paneer tikka biryani with raita</span><span class="scr-badge" id="under-too">New</span></li></ul></div>`;
  const columns = document.querySelector<HTMLElement>('.scr-columns')!;
  Object.defineProperty(columns, 'clientWidth', { value: 800 });
  Object.defineProperty(columns, 'scrollWidth', { get: () => (isEnough(columns) ? 800 : 1200) });
  columns.querySelectorAll<HTMLElement>('.scr-row > *').forEach((element) => {
    Object.defineProperty(element, 'offsetHeight', { value: 40 });
    Object.defineProperty(element, 'offsetTop', { value: element.id.startsWith('under') ? 44 : 2 });
  });
  return columns;
}
const hiddenBadges = (columns: HTMLElement): string[] => [...columns.querySelectorAll<HTMLElement>('.scr-badge')].filter((badge) => badge.hidden).map(({ id }) => id);

afterEach(() => void (document.body.innerHTML = ''));

describe('fitColumns', () => {
  it('leaves a page alone when every dish is on it', () => {
    const columns = pageOf(() => true);
    fitColumns(columns);
    expect(columns.className).toBe('scr-columns');
    expect(hiddenBadges(columns)).toEqual([]);
  });

  it('closes the rows up first, and stops there when that is enough', () => {
    const columns = pageOf((page) => page.classList.contains('is-close'));
    fitColumns(columns);
    expect(columns.className).toBe('scr-columns is-close');
    expect(hiddenBadges(columns)).toEqual([]);
  });

  it('takes badges last, and only those that stand under a name', () => {
    const columns = pageOf(() => false);
    fitColumns(columns);
    expect(hiddenBadges(columns)).toEqual(['under', 'under-too']);
  });

  it('takes one badge at a time, from the last dish up', () => {
    const columns = pageOf((page) => page.querySelector<HTMLElement>('#under-too')!.hidden);
    fitColumns(columns);
    expect(hiddenBadges(columns)).toEqual(['under-too']);
  });

  it('gives everything back when the next menu fits', () => {
    let fits = false;
    const columns = pageOf(() => fits);
    fitColumns(columns);
    fits = true;
    fitColumns(columns);
    expect(columns.className).toBe('scr-columns');
    expect(hiddenBadges(columns)).toEqual([]);
  });
});
