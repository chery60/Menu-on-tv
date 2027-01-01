// @vitest-environment jsdom
import { cleanup, render } from '@testing-library/react';
import { createElement } from 'react';
import { afterEach, expect, it, vi } from 'vitest';
import { DemoHere } from './demo-here';

/** The address says which demo a page was opened for, so what is done there can't reach another one (MT-35). */

const path = vi.hoisted(() => ({ now: '/studio/tvs' }));
vi.mock('next/navigation', () => ({ usePathname: () => path.now, useSearchParams: () => new URLSearchParams(window.location.search) }));
afterEach(cleanup);

it('puts the demo in the address of every page it is on, beside what is there', () => {
  window.history.replaceState(null, '', '/studio/tvs?code=ABC234#add');
  const page = render(createElement(DemoHere, { demoId: 'demo-a' }));
  expect(window.location.href).toMatch(/\/studio\/tvs\?code=ABC234&demo=demo-a#add$/);

  window.history.pushState(null, '', '/studio/menu');
  path.now = '/studio/menu';
  page.rerender(createElement(DemoHere, { demoId: 'demo-b' }));
  expect(window.location.search).toBe('?demo=demo-b');
});
