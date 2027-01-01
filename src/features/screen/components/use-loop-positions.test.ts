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

/** What is up, in order, when the clock goes from 480 ms fast to right just after a slide change. */
async function setBack(by: number): Promise<readonly string[]> {
  const loops = [[promo('a'), promo('b'), promo('c')]];
  const shown: string[] = [];
  const { rerender } = renderHook(
    ({ offset }) => {
      const at = useLoopPositions(loops, offset).positions[0];
      if (at?.slide.kind === 'promo' && shown.at(-1) !== at.slide.promo.id) shown.push(at.slide.promo.id);
    },
    { initialProps: { offset: by } },
  );
  // In small steps: what comes up within one step would never be drawn.
  const pass = async (ms: number): Promise<void> => {
    for (let passed = 0; passed < ms; passed += 20) await act(() => vi.advanceTimersByTimeAsync(20));
  };
  await pass(7_000 - by + 160);
  rerender({ offset: 0 });
  await pass(7_500);
  return shown;
}

it('never goes back to the last slide for a moment when the clock is set back a little', async () => {
  const shown = await setBack(480);
  expect(new Set(shown).size).toBe(shown.length);
  expect(shown).toHaveLength(3);
});

it('goes to the right slide at once when the clock was far out', async () => {
  const loops = [[promo('a'), promo('b'), promo('c')]];
  const { result, rerender } = renderHook(({ offset }) => useLoopPositions(loops, offset), { initialProps: { offset: 60_000 } });
  await act(() => vi.advanceTimersByTimeAsync(100));
  rerender({ offset: 0 });
  await act(() => vi.advanceTimersByTimeAsync(10));
  expect(result.current.positions[0]!.index).toBe(slideAt(loops[0], Date.now()).index);
});
