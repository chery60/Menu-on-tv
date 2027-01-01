// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { createElement } from 'react';
import { afterEach, expect, it, vi } from 'vitest';
import type { ActionState } from '@/app/studio/action-state';
import { DemoTv } from './demo-tv';

/** Connecting the rep's demo stick (MT-35), in someone's shop. */

const pair = vi.hoisted(() => vi.fn<(previous: ActionState, form: FormData) => Promise<ActionState>>());
vi.mock('@/app/studio/demos/actions', () => ({ pairDemoTvAction: pair }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: () => undefined }) }));
afterEach(cleanup);

const props = { pairAddress: 'menuontv.com/pair' };
const online = { online: true, text: 'Online' };
const code = (): HTMLInputElement | null => screen.queryByLabelText('Code on the TV');
const connect = async (typed: string): Promise<void> => {
  fireEvent.change(code()!, { target: { value: typed } });
  await act(async () => void fireEvent.click(screen.getByRole('button', { name: 'Connect' })));
};

it('asks for the code at once, and puts the field away when the TV is there', async () => {
  pair.mockResolvedValueOnce({ status: 'error', message: 'No TV is showing that code. Check the code on the TV and try again.' });
  const { rerender } = render(createElement(DemoTv, { ...props, tv: null }));
  await connect('abc234');
  expect(pair.mock.lastCall?.[1].get('code')).toBe('abc234');
  expect(screen.getByRole('alert').textContent).toContain('No TV is showing that code');
  pair.mockResolvedValueOnce({ status: 'ok', message: 'Connected. Your demo TV shows each demo you open.' });
  await connect('ABC235');
  rerender(createElement(DemoTv, { ...props, tv: online }));
  expect(code()).toBeNull();
  expect(screen.getByText('Online')).toBeTruthy();
  expect(screen.getByRole('status').textContent).toContain('Connected.');
});

it('keeps the field away once a TV is connected, and says that another one stops it', () => {
  render(createElement(DemoTv, { ...props, tv: online }));
  expect(code()).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Connect another TV' }));
  expect(document.activeElement).toBe(code());
  expect(screen.getByText('Your other demo TV then stops.')).toBeTruthy();
});

it('has the code in it when the rep scanned it from the TV', () => {
  render(createElement(DemoTv, { ...props, tv: online, initialCode: 'ABC234' }));
  expect(code()?.value).toBe('ABC234');
  expect(screen.getByText('Connect only a TV in front of you that shows this same code.')).toBeTruthy();
});
