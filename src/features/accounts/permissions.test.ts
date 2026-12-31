import { describe, expect, it } from 'vitest';
import { may, PERMISSIONS, type Permission } from './permissions';

describe('who may do what (MT-118)', () => {
  const names = Object.keys(PERMISSIONS) as Permission[];

  it('lets an owner do everything, and staff all but what is an owner’s', () => {
    expect(names.filter((name) => !may('owner', name))).toEqual([]);
    expect(names.filter((name) => !may('staff', name)).sort()).toEqual(['bills.discount', 'bills.who', 'offline.sort-out', 'orders.set-up', 'promos.change', 'restaurant.change', 'sales.see', 'shifts.see-all', 'stock.set-up', 'tvs.change', 'tvs.plays']);
  });

  it('refuses what has no line, also to an owner', () => {
    for (const name of ['sales.delete', '', 'constructor']) expect(may('owner', name as Permission)).toBe(false);
  });
});
