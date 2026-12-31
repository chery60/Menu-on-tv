// @vitest-environment jsdom
import { act, cleanup, render, screen } from '@testing-library/react';
import { createElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEMO_RESTAURANT } from '@/content/demo-restaurant';
import { NO_PICKUP, type Pickup } from '@/features/pickup/on-tv';
import { LAYOUT_IDS } from '../types';
import { PickupStrip } from './pickup-strip';
import { ScreenStage } from './screen-stage';

const NOW = new Date('2027-01-01T05:00:00.000Z').getTime();
const called = (numbers: readonly number[], waitMinutes: number | null = null, readyAt = NOW): Pickup => ({ numbers: numbers.map((number) => ({ number, readyAt })), waitMinutes, heardAt: NOW });
const strip = (pickup: Pickup, more: Partial<Parameters<typeof PickupStrip>[0]> = {}) => createElement(PickupStrip, { pickup, languages: ['en'], isTall: false, clockOffsetMs: 0, ...more });
const stage = (props: Partial<Parameters<typeof ScreenStage>[0]>) => createElement(ScreenStage, { restaurant: DEMO_RESTAURANT, layout: 'board', theme: 'paper', ...props });

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(NOW);
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe('the strip of ready numbers (MT-40)', () => {
  it('shows what is ready, and says where to look when nothing is', () => {
    const { rerender } = render(strip(called([57, 43], 12)));
    expect(screen.getAllByRole('listitem').map((item) => item.textContent)).toEqual(['57', '43']);
    expect(screen.getByText('New orders take about 12 minutes.')).toBeTruthy();
    rerender(strip(called([], 1)));
    expect(screen.getByText('Your number shows here when it’s ready.')).toBeTruthy();
    expect(screen.getByText('New orders take about 1 minute.')).toBeTruthy();
  });

  it('stops a number standing out after 10 seconds, by itself', () => {
    render(strip(called([57])));
    expect(screen.getByText('57').className).toBe('is-new');
    act(() => void vi.advanceTimersByTime(10_100));
    expect(screen.getByText('57').className).toBe('');
  });

  it('does not mark a number again when the TV reconnects and its time shifts a little', () => {
    const { rerender } = render(strip(called([57])));
    act(() => void vi.advanceTimersByTime(30_000));
    rerender(strip({ ...called([57], null, NOW + 400), heardAt: NOW + 30_000 }));
    expect(screen.getByText('57').className).toBe('');
  });

  it('plays the offers while no number is up, and numbers in their place', () => {
    const { rerender } = render(strip(NO_PICKUP, { ticker: ['Free chai with every roll'] }));
    expect(screen.getAllByText('Free chai with every roll').length).toBeGreaterThan(0);
    rerender(strip(called([57]), { ticker: ['Free chai with every roll'] }));
    expect(screen.queryByText('Free chai with every roll')).toBeNull();
  });

  it('says it in Hindi too on a TV with both, and keeps the digits', () => {
    render(strip(called([57], 12), { languages: ['en', 'hi'] }));
    expect(screen.getByText('ऑर्डर तैयार').lang).toBe('hi');
    expect(screen.getByText('नए ऑर्डर में लगभग 12 मिनट लगेंगे।')).toBeTruthy();
    expect(screen.getByRole('listitem').textContent).toBe('57');
  });
});

describe('the strip on a whole TV', () => {
  it.each(LAYOUT_IDS)('%s: the menu page stays the same when a number comes and goes', (layout) => {
    const menu = () => document.querySelector('.scr-over-ready')?.textContent;
    const { rerender } = render(stage({ layout, pickup: NO_PICKUP }));
    const before = menu();
    expect(before).toBeTruthy();
    rerender(stage({ layout, pickup: called([57, 58, 59]) }));
    expect(screen.getByText('57')).toBeTruthy();
    expect(menu()).toBe(before);
    rerender(stage({ layout, pickup: NO_PICKUP }));
    expect(menu()).toBe(before);
  });

  it.each(LAYOUT_IDS)('%s: nothing of it on a TV without ready numbers', (layout) => {
    render(stage({ layout }));
    expect(document.querySelector('.scr-ready, .has-ready')).toBeNull();
  });
});
