// @vitest-environment jsdom
import { act, cleanup, render } from '@testing-library/react';
import { createElement } from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { ScreenBundle } from '@/features/screens/bundle';
import { LivePlayer } from './live-player';

/** A rep's demo TV (MT-35): the standby card gives way to a demo, and comes back, without waiting for a slide to end. */

const restaurant = { name: 'Sharma Sweets', tagline: '', categories: [{ id: 'c', name: 'Sweets', items: [{ id: 'jalebi', name: 'Jalebi', price: 60, diet: 'veg' as const, emoji: 'x' }] }], promos: [], ads: [], ticker: [] };
const demo: ScreenBundle = { version: 'demo', name: 'My demo TV', layout: 'split', theme: 'paper', language: 'en', timing: { menuSeconds: 60, promoSeconds: 15 }, qrCodes: {}, restaurant };
const standby: ScreenBundle = { ...demo, version: 'standby', standby: true, restaurant: { ...restaurant, name: 'MenuOnTV', categories: [] } };

let served = standby;
beforeEach(() => {
  vi.useFakeTimers({ now: Date.parse('2027-01-01T07:31:00Z') });
  vi.stubGlobal('fetch', async (url: string) => Response.json({ success: true, data: url.endsWith('/bundle') ? served : { version: served.version, serverNow: Date.now(), hourStart: 0 } }));
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it('shows the card with nothing of a menu, then a demo as soon as it hears of it, then the card again', async () => {
  const text = (): string => document.body.textContent ?? '';
  const hear = (): Promise<void> => act(async () => {
    window.dispatchEvent(new Event('online'));
    await vi.advanceTimersByTimeAsync(300);
  });
  render(createElement(LivePlayer, { token: 'a'.repeat(43), initialBundle: standby, pairUrl: 'menu/pair' }));
  await act(() => vi.advanceTimersByTimeAsync(3_000));
  expect(text()).toContain('Your menu, on your TV.');
  expect(document.querySelector('.scr')).toBeNull();
  served = demo;
  await hear();
  expect(text()).toContain('Jalebi');
  served = standby;
  await hear();
  expect(text()).not.toContain('Jalebi');
  expect(text()).toContain('Your menu, on your TV.');
});
