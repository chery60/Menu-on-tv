import { afterEach, expect, it, vi } from 'vitest';
import { sharedRead } from './shared-read';

afterEach(() => vi.useRealTimers());

it('reads once for everyone who asks within the time, and again after it', async () => {
  vi.useFakeTimers();
  let reads = 0;
  const ask = (key = 'a') => sharedRead(key, 1000, async () => (reads += 1));
  expect(await Promise.all([ask(), ask(), ask()])).toEqual([1, 1, 1]);
  expect(await ask('b')).toBe(2);
  vi.advanceTimersByTime(1000);
  expect(await ask()).toBe(3);
});

it('doesn’t keep a failure', async () => {
  await expect(sharedRead('c', 1000, async () => Promise.reject(new Error('down')))).rejects.toThrow('down');
  expect(await sharedRead('c', 1000, async () => 'up')).toBe('up');
});
