import { describe, expect, it } from 'vitest';
import { sameDishTogether } from './same-dish';

const line = (id: string, more: object = {}) => ({ id, itemId: 'chai', size: '', note: '', state: 'waiting', quantity: 1, ...more });
const read = (lines: readonly ReturnType<typeof line>[]) => sameDishTogether(lines).map(({ quantity, lineIds }) => [quantity, lineIds]);

describe('one dish at two prices', () => {
  it('is one row for whoever makes it, since only the bill cares about the price', () => {
    expect(read([line('a'), line('b'), line('c', { itemId: 'samosa' }), line('d', { quantity: 2 })])).toEqual([
      [4, ['a', 'b', 'd']],
      [1, ['c']],
    ]);
  });

  it('stays apart when it is made differently, or is further along', () => {
    expect(read([line('a'), line('b', { note: 'No sugar' }), line('c', { size: 'Large' }), line('d', { state: 'done' })])).toHaveLength(4);
  });
});
