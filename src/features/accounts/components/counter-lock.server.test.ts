// @vitest-environment node
import { createElement } from 'react';
import { renderToString } from 'react-dom/server';
import { expect, it, vi } from 'vitest';
import { CounterLock } from './counter-lock';

vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: () => undefined }) }));

it('is made on the server while nobody is in, where there is no browser to read an order from', () => {
  const actions = { leave: async () => undefined, enter: async () => ({ status: 'in' }) as const, pickOwn: async () => null, pickByName: () => undefined, tapped: () => undefined };
  expect(renderToString(createElement(CounterLock, { restaurant: 'Masala Mornings', people: [], here: null, actions }))).toContain('Who’s here?');
});
