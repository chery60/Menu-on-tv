// @vitest-environment jsdom
import { cleanup, render } from '@testing-library/react';
import { createElement } from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { PairScreen } from './pair-screen';

const SNAPSHOT = 'menuontv.counter.snapshot';
const SALE = 'menuontv.sale.a';

beforeEach(() => {
  vi.useFakeTimers();
  localStorage.clear();
  localStorage.setItem(SNAPSHOT, '{}');
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it.each([
  ['a kitchen display', '/k/abc', null],
  ['a kiosk', '/kiosk/abc', null],
  ['a TV', '/s/abc', '{}'],
])('as %s, a browser an owner used keeps no menu or unpaid orders, except where nobody is signed out, and always its unsent sales', async (_name, path, left) => {
  const replace = vi.fn();
  vi.stubGlobal('location', { replace });
  vi.stubGlobal('fetch', async (url: string) =>
    Response.json({ success: true, data: url === '/api/pairing/start' ? { code: 'ABC123', deviceSecret: 's', expiresAt: '2099-01-01T00:00:00.000Z', qrSvg: '', studioUrl: 'http://localhost/studio' } : { status: 'paired', path } }),
  );
  render(createElement(PairScreen));
  await vi.waitFor(() => expect(document.body.textContent).toContain('ABC123'));
  // Kept here meanwhile: before that the page asks about it first.
  localStorage.setItem(SALE, '{}');
  await vi.advanceTimersByTimeAsync(3_000);
  await vi.waitFor(() => expect(replace).toHaveBeenCalled(), { interval: 20, timeout: 10_000 });
  expect(replace).toHaveBeenCalledWith(path);
  expect([localStorage.getItem(SNAPSHOT), localStorage.getItem(SALE)]).toEqual([left, '{}']);
});
