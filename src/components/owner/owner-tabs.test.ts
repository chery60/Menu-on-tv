// @vitest-environment jsdom
/**
 * QA checks for MT-26 slice 3's Promos tab (docs/prd/mt-26-promo-studio.md, Design "Promos tab" and
 * "How we'll know it works" 1): the tabs in order, with a megaphone on Promos,
 * and Promos one tap from every owner page. MT-110 added Orders after Today, so there are six, and the widest label
 * gets the widest column. Widths on a 375px phone are measured in a browser walk.
 */
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { OwnerFrame, type OwnerSection } from './owner-frame';

vi.mock('@/app/sign-in/actions', () => ({ signOutAction: async () => undefined }));

const TABS = [
  { id: 'today', label: 'Today', href: '/studio' },
  { id: 'orders', label: 'Orders', href: '/studio/orders' },
  { id: 'menu', label: 'Menu', href: '/studio/menu' },
  { id: 'promos', label: 'Promos', href: '/studio/promos' },
  { id: 'tvs', label: 'TVs', href: '/studio/tvs' },
  { id: 'restaurant', label: 'Restaurant', href: '/studio/restaurant' },
] as const;

function frame(current: OwnerSection): { readonly phone: HTMLElement; readonly computer: HTMLElement } {
  document.body.innerHTML = renderToStaticMarkup(OwnerFrame({ current, children: 'page' }));
  const [computer, phone] = Array.from(document.querySelectorAll<HTMLElement>('nav[aria-label="Owner app"]'));
  return { phone, computer };
}

const links = (nav: HTMLElement) => Array.from(nav.querySelectorAll('a')).map((link) => ({ label: link.textContent?.trim(), href: link.getAttribute('href'), current: link.getAttribute('aria-current') }));

describe('the owner app’s tabs', () => {
  it.each(TABS.map((tab) => tab.id))('from %s, the phone bar and the computer bar both offer the six tabs in order, Promos among them', (current) => {
    const { phone, computer } = frame(current);
    for (const nav of [phone, computer]) {
      expect(links(nav)).toEqual(TABS.map((tab) => ({ label: tab.label, href: tab.href, current: tab.id === current ? 'page' : null })));
    }
  });

  it('marks Promos as the page you are on, with a megaphone on its phone tab', () => {
    const { phone } = frame('promos');
    const promos = phone.querySelector('a[href="/studio/promos"]');
    expect(promos?.getAttribute('aria-current')).toBe('page');
    expect(promos?.querySelector('svg.lucide-megaphone')).not.toBeNull();
  });

  it('gives the phone bar one column a tab', () => {
    const list = frame('orders').phone.querySelector('ul');
    expect(list?.children).toHaveLength(6);
    expect(list?.className).toContain('grid-cols-[repeat(5,minmax(0,1fr))_minmax(0,1.3fr)]');
  });

  it.each(['cashier', 'kitchen'] as const)('gives a %s four, with Stock in Menu’s place (MT-118)', (job) => {
    document.body.innerHTML = renderToStaticMarkup(OwnerFrame({ current: 'menu', job, children: 'page' }));
    for (const nav of Array.from(document.querySelectorAll<HTMLElement>('nav[aria-label="Owner app"]'))) {
      expect(links(nav).map(({ label, href }) => [label, href])).toEqual([['Today', '/studio'], ['Orders', '/studio/orders'], ['Stock', '/studio/stock'], ['Restaurant', '/studio/restaurant']]);
      expect(nav.querySelector('[aria-current="page"]')?.textContent).toBe('Stock');
    }
  });

  it('has the person and Switch in Sign out’s place on a shared counter (MT-118)', () => {
    document.body.innerHTML = renderToStaticMarkup(OwnerFrame({ current: 'orders', person: 'Ravi', children: 'page' }));
    const header = document.querySelector('header')?.textContent;
    expect(header).toContain('Ravi');
    expect(header).not.toContain('Sign out');
  });
});
