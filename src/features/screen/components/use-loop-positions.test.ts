// @vitest-environment jsdom
import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import type { Slide } from '../loop';
import { useLoopPositions } from './use-loop-positions';

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

it('reads new loops at the last look at the clock when that came after the last content change', async () => {
  const START = Math.ceil(Date.parse('2027-01-01T07:31:00Z') / 20_000) * 20_000;
  const loops = (): readonly (readonly Slide[])[] => [[0, 1].map((page): Slide => ({ kind: 'menu', page, pages: 2, durationMs: 10_000 }))];
  vi.useFakeTimers();
  vi.setSystemTime(START);
  const seen: (number | undefined)[] = [];
  const { rerender } = renderHook(
    ({ current }) => {
      const { positions } = useLoopPositions(current, 0, undefined, START);
      seen.push(positions[0]?.index);
    },
    { initialProps: { current: loops() } },
  );
  await act(() => vi.advanceTimersByTimeAsync(12_000));
  seen.length = 0;
  rerender({ current: loops() });
  await act(() => vi.advanceTimersByTimeAsync(100));
  // The second page is up; the content came with the first, 12 seconds ago.
  expect(new Set(seen)).toEqual(new Set([1]));
});
