// @vitest-environment jsdom
import { act, renderHook, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { dish, menu } from './fixtures';
import type { Visit } from './phone-storage';
import { useOrdering } from './use-ordering';

afterEach(() => vi.unstubAllGlobals());

it('stops saying the kitchen is full once ordering is open again', async () => {
  const dosa = dish({ id: 'dosa', name: 'Masala dosa' });
  const full = { kind: 'busy', message: 'Lots of orders are waiting right now.' };
  vi.stubGlobal('fetch', vi.fn(async () => Response.json({ success: false, error: full.message, refusal: full }, { status: 409 })));
  const open = menu([dosa], { services: ['takeaway'] });
  const closed = menu([dosa], { services: ['takeaway'], ordering: { open: false, message: full.message } });
  const start = () => ({ day: '2026-12-29', cart: [], service: null, tableId: null, pickupName: '', attempt: null });
  const refresh = async (): Promise<void> => undefined;
  const { result, rerender } = renderHook((props: { readonly menu: typeof open }) => useOrdering({ base: '/api/t/x', menu: props.menu, refresh, start, onPlaced: vi.fn() }), { initialProps: { menu: open } });
  act(() => result.current.add(dosa, { size: '', quantity: 1, note: '' }));
  act(() => result.current.place());
  await waitFor(() => expect(result.current.problem?.kind).toBe('busy'));
  rerender({ menu: closed });
  expect(result.current.problem?.kind).toBe('busy');
  rerender({ menu: open });
  expect(result.current.problem).toBeNull();
});

describe('a basket that costs more once a happy hour ends', () => {
  const chai = dish({ id: 'chai', name: 'Chai', prices: [{ size: '', paise: 3_500 }] });
  const samosa = dish({ id: 'samosa', name: 'Samosa', prices: [{ size: '', paise: 3_000 }] });
  const ended = menu([chai, samosa], { services: ['takeaway'] });
  const happy = { ...ended, deals: [{ id: 'h', name: 'Chai time', dishes: [{ itemId: 'chai', size: '' }], dealPaise: 2_000, until: '6 pm' }] };
  const empty: Visit = { day: '2026-12-29', cart: [], service: null, tableId: null, pickupName: '', attempt: null };
  const told = { kind: 'total', message: expect.stringContaining('Prices changed') };
  const one = { size: '', quantity: 1, note: '' };
  const open = (served: typeof ended, visit = empty, keep = vi.fn()) => renderHook((props: { readonly menu: typeof ended }) => useOrdering({ base: '/api/t/x', menu: props.menu, refresh: async () => undefined, start: () => visit, keep, onPlaced: vi.fn() }), { initialProps: { menu: served } });

  it('asks first, and still does after another dish', () => {
    const { result, rerender } = open(happy);
    act(() => result.current.add(chai, one));
    expect(result.current).toMatchObject({ totalPaise: 2_000, problem: null });
    rerender({ menu: ended });
    expect(result.current).toMatchObject({ totalPaise: 3_500, problem: told });
    act(() => result.current.add(samosa, one));
    act(() => result.current.chooseService('takeaway'));
    expect(result.current).toMatchObject({ totalPaise: 6_500, problem: told });
    // The old price is back: nothing to ask.
    rerender({ menu: happy });
    expect(result.current).toMatchObject({ totalPaise: 5_000, problem: null });
  });

  it('asks first after a reload, before and after the phone was told', () => {
    const keep = vi.fn();
    const first = open(happy, empty, keep);
    act(() => first.result.current.add(chai, one));
    first.unmount();
    const second = open(ended, keep.mock.lastCall![0], keep);
    expect(second.result.current).toMatchObject({ totalPaise: 3_500, problem: told });
    act(() => second.result.current.add(samosa, one));
    second.unmount();
    expect(open(ended, keep.mock.lastCall![0]).result.current).toMatchObject({ totalPaise: 6_500, problem: told });
  });

  it('asks about a happy hour that started and ended with the basket open, but not about a start', () => {
    const { result, rerender } = open(ended);
    act(() => result.current.add(chai, one));
    rerender({ menu: happy });
    expect(result.current).toMatchObject({ totalPaise: 2_000, problem: null });
    rerender({ menu: ended });
    expect(result.current.problem).toMatchObject(told);
  });

  it('says nothing about dishes chosen at today’s prices, or a basket kept before it was noted', () => {
    const { result } = open(ended, { ...empty, cart: [{ itemId: 'chai', name: 'Chai', ...one }] });
    expect(result.current.problem).toBeNull();
    act(() => result.current.add(samosa, one));
    expect(result.current.problem).toBeNull();
  });
});
