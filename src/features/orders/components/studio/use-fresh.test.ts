// @vitest-environment jsdom
import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeLocks, keepSnapshot } from '../../offline/fixtures';
import { setInternet } from '../../offline/internet';
import { useFresh } from './use-fresh';

const router = vi.hoisted(() => ({ refresh: vi.fn() }));
vi.mock('next/navigation', () => ({ useRouter: () => router }));

beforeEach(() => {
  vi.clearAllMocks();
  vi.useFakeTimers();
  localStorage.clear();
  fakeLocks();
  setInternet(true);
});
afterEach(() => {
  cleanup();
  document.body.replaceChildren();
  vi.useRealTimers();
});
const wait = (ms: number): Promise<void> => act(async () => void (await vi.advanceTimersByTimeAsync(ms)));

it('asks for the page again only when we can be reached and nothing is typed', async () => {
  const gone = new TypeError('Failed to fetch');
  const fetched = vi.fn().mockRejectedValueOnce(gone).mockRejectedValueOnce(gone).mockResolvedValue(new Response());
  vi.stubGlobal('fetch', fetched);
  const { rerender } = renderHook(({ paused }) => useFresh(paused), { initialProps: { paused: false } });
  await wait(20_000);
  expect(router.refresh).not.toHaveBeenCalled();
  // `CounterKeeper` finds out.
  setInternet(true);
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

describe('on a device that sells, while our server answers with an error and the internet works', () => {
  /** What our server answers, one after another, then 200. */
  const answering = (...statuses: readonly number[]): void => {
    const left = [...statuses];
    vi.stubGlobal('fetch', vi.fn(async (url: string) => new Response(null, { status: url === '/order-sw.js' ? 200 : (left.shift() ?? 200) })));
    keepSnapshot({});
  };

  it('never refreshes: Next would load the whole page again, and nobody could sell on what comes', async () => {
    answering(...Array<number>(100).fill(500));
    renderHook(() => useFresh(false));
    await wait(120_000);
    expect(router.refresh).not.toHaveBeenCalled();
  });

  it('goes on after one short fault', async () => {
    answering(500);
    renderHook(() => useFresh(false));
    await wait(10_000);
    expect(router.refresh).toHaveBeenCalled();
  });
});
