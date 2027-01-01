// @vitest-environment jsdom
import { act, renderHook, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { dish, menu } from './fixtures';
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

it('tells a guest whose basket costs more once a happy hour ends, before they order', () => {
  const chai = dish({ id: 'chai', name: 'Chai', prices: [{ size: '', paise: 3_500 }] });
  const happy = menu([chai], { services: ['takeaway'], deals: [{ id: 'h', name: 'Chai time', dishes: [{ itemId: 'chai', size: '' }], dealPaise: 2_000, until: '6 pm' }] });
  const start = () => ({ day: '2026-12-29', cart: [], service: null, tableId: null, pickupName: '', attempt: null });
  const { result, rerender } = renderHook((props: { readonly menu: typeof happy }) => useOrdering({ base: '/api/t/x', menu: props.menu, refresh: async () => undefined, start, onPlaced: vi.fn() }), { initialProps: { menu: happy } });
  act(() => result.current.add(chai, { size: '', quantity: 1, note: '' }));
  expect(result.current).toMatchObject({ totalPaise: 2_000, problem: null });
  rerender({ menu: menu([chai], { services: ['takeaway'] }) });
  expect(result.current).toMatchObject({ totalPaise: 3_500, problem: { kind: 'total', message: expect.stringContaining('Prices changed') } });
  act(() => result.current.add(chai, { size: '', quantity: 1, note: '' }));
  expect(result.current).toMatchObject({ totalPaise: 7_000, problem: null });
  rerender({ menu: happy });
  expect(result.current).toMatchObject({ totalPaise: 4_000, problem: null });
});
