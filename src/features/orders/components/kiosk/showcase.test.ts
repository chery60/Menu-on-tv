import { expect, test } from 'vitest';
import { dish, menu } from '../guest/fixtures';
import { showcase, slipPage } from './showcase';

const live = menu([dish({ id: 'a', name: 'Idli' }), dish({ id: 'b', name: 'Dosa', badges: ['bestseller'] }), dish({ id: 'c', name: 'Vada', soldOut: true }), dish({ id: 'd', name: 'Poha' })], { specialId: 'd' });

test('the special leads, then bestsellers, then the menu, without sold-out dishes', () => {
  expect(showcase(live).map((item) => item.id)).toEqual(['d', 'b', 'a']);
});

test('slips take turns through the menu and start again', () => {
  const dishes = showcase(live);
  expect([0, 1, 2].map((page) => slipPage(dishes, page, 2).map((item) => item.id))).toEqual([['d', 'b'], ['a'], ['d', 'b']]);
  expect(slipPage([], 3, 2)).toEqual([]);
});
