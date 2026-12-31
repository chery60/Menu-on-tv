// @vitest-environment jsdom
import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { useFresh } from './use-fresh';

const router = vi.hoisted(() => ({ refresh: vi.fn() }));
vi.mock('next/navigation', () => ({ useRouter: () => router }));

beforeEach(() => {
  vi.clearAllMocks();
  vi.useFakeTimers();
});
afterEach(() => {
  cleanup();
  document.body.replaceChildren();
  vi.useRealTimers();
});
const wait = (ms: number): Promise<void> => act(async () => void (await vi.advanceTimersByTimeAsync(ms)));

it('asks for the page again only when we can be reached and nothing is typed', async () => {
  const fetched = vi.fn().mockRejectedValueOnce(new TypeError('Failed to fetch')).mockResolvedValue(new Response());
  vi.stubGlobal('fetch', fetched);
  const { rerender } = renderHook(({ paused }) => useFresh(paused), { initialProps: { paused: false } });
  await wait(6_000);
  expect(router.refresh).not.toHaveBeenCalled();
  await wait(6_000);
  expect(router.refresh).toHaveBeenCalledOnce();
  rerender({ paused: true });
  await wait(30_000);
  expect(router.refresh).toHaveBeenCalledOnce();
});

it('leaves the page alone under an open sheet, like the prices on Today, also when it opened while we were asked', async () => {
  let answer: (response: Response) => void = () => undefined;
  vi.stubGlobal('fetch', vi.fn(() => new Promise<Response>((resolve) => (answer = resolve))));
  renderHook(() => useFresh(false));
  await wait(6_000);
  const sheet = document.body.appendChild(document.createElement('dialog'));
  sheet.setAttribute('open', '');
  answer(new Response());
  await wait(0);
  expect(router.refresh).not.toHaveBeenCalled();
  sheet.removeAttribute('open');
  await wait(6_000);
  answer(new Response());
  await wait(0);
  expect(router.refresh).toHaveBeenCalledOnce();
});
