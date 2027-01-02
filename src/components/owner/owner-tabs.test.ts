// @vitest-environment jsdom
/**
 * QA checks for MT-26 slice 3's Promos tab (docs/prd/mt-26-promo-studio.md, Design "Promos tab" and
 * "How we'll know it works" 1): the tabs in order, with a megaphone on Promos,
 * and Promos one tap from every owner page. MT-110 added Orders after Today, so there are six, and the widest label
 * gets the widest column. Widths on a 375px phone are measured in a browser walk.
 */
import { createElement, Fragment, type ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import type { Job } from '@/features/accounts/components/jobs';
import { CornerHere, TabsHere } from './frame-here';
import { OwnerFrame, type OwnerSection } from './owner-frame';

// The band in a demo brings its Server Actions along, which a page in a browser can't load.
vi.mock('@/features/demos/components/demo-band', () => ({ DemoBand: () => null }));
vi.mock('@/app/sign-in/actions', () => ({ signOutAction: async () => undefined }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
// Who is here comes later, from the server. This is the bar until then, or for who the last page had.
vi.mock('@/features/accounts/session', () => ({ currentAccess: () => new Promise(() => undefined) }));
vi.mock('@/features/counter/studio', () => ({ loadCounter: () => new Promise(() => undefined) }));
const draw = (...nodes: readonly ReactNode[]): void => void (document.body.innerHTML = renderToStaticMarkup(createElement(Fragment, null, ...nodes)));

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

  it.each(['cashier', 'kitchen'] satisfies readonly Job[])('gives a %s four, with Stock in Menu’s place (MT-118)', (job) => {
    draw(createElement(TabsHere, { current: 'menu', job }), createElement(TabsHere, { current: 'menu', job, isPhone: true }));
    for (const nav of Array.from(document.querySelectorAll<HTMLElement>('nav[aria-label="Owner app"]'))) {
      expect(links(nav).map(({ label, href }) => [label, href])).toEqual([['Today', '/studio'], ['Orders', '/studio/orders'], ['Stock', '/studio/stock'], ['Restaurant', '/studio/restaurant']]);
      expect(nav.querySelector('[aria-current="page"]')?.textContent).toBe('Stock');
    }
  });

  it('gives a rep in a demo the three an owner is shown, and none on their list of demos (MT-35)', () => {
    draw(createElement(TabsHere, { current: 'tvs', job: 'rep' }), createElement(TabsHere, { current: 'tvs', job: 'rep', isPhone: true }));
    const navs = Array.from(document.querySelectorAll<HTMLElement>('nav[aria-label="Owner app"]'));
    expect(navs).toHaveLength(2);
    for (const nav of navs) expect(links(nav).map(({ label }) => label)).toEqual(['Menu', 'Promos', 'TVs']);
    expect(navs[1].querySelector('ul')?.className).toContain('grid-cols-3');
    draw(createElement(TabsHere, { current: 'demos', job: 'rep', isPhone: true }));
    expect(document.querySelector('nav')).toBeNull();
  });

  it('has the person and Switch in Sign out’s place on a shared counter (MT-118)', () => {
    draw(createElement(CornerHere, { counter: { restaurant: 'Masala Mornings', people: [], here: { userId: 'a', name: 'Ravi' } } }));
    expect(document.body.textContent).toContain('Ravi');
    expect(document.body.textContent).not.toContain('Sign out');
    draw(createElement(CornerHere, { counter: null }));
    expect(document.querySelector('button')?.textContent).toBe('Sign out');
  });

  it('offers no Sign out until it is known that this isn’t a shared counter, and keeps its place (MT-118)', () => {
    draw(createElement(CornerHere));
    expect(document.querySelector('button, form, a')).toBeNull();
    const kept = document.body.firstElementChild;
    expect(kept?.textContent).toBe('Sign out');
    expect(kept?.classList.contains('invisible')).toBe(true);
    // The whole bar, as it is in the page before the server says who is here.
    frame('orders');
    expect(document.querySelector('header form, header button')).toBeNull();
  });
});
