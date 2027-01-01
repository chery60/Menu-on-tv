// @vitest-environment jsdom
import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { slideAt, type Slide } from '../loop';
import { useLoopPositions } from './use-loop-positions';

/** The start of a 7 s turn. */
const NOW = Math.ceil(Date.parse('2027-01-01T07:31:00Z') / 7_000) * 7_000;
const promo = (id: string, endsAt?: number): Slide => ({ kind: 'promo', durationMs: 7_000, promo: { id, kind: 'combo', label: 'Combo', headline: id, line: '', emoji: 'x', endsAt } });

beforeEach(() => vi.useFakeTimers({ now: NOW }));
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

it('gives the same slide for every render of one turn, also when its promo’s end cuts it short', async () => {
  const loops = [[promo('a', NOW + 5_000)]];
  const { result, rerender } = renderHook(() => useLoopPositions(loops));
  await act(() => vi.advanceTimersByTimeAsync(10));
  const first = result.current.positions[0]!;
  expect(first.endsAt).toBe(NOW + 5_000);
  // Its length is its own, not the loop's: it is a slide made for this turn.
  expect(slideAt(loops[0], NOW + 10).slide).not.toBe(loops[0][0]);
  rerender();
  expect(result.current.positions[0]!.slide).toBe(first.slide);
});
