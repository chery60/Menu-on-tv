import { describe, expect, it } from 'vitest';
import { firstScreenPath, type PathFacts } from './path';

const NEW: PathFacts = { dishes: 0, look: null, screen: null, hasTv: false, takesOrders: false };
const at = (facts: Partial<PathFacts>) => firstScreenPath({ ...NEW, ...facts });
const PAPER = { layout: 'split', theme: 'paper' } as const;

describe('the first-screen path (MT-34)', () => {
  it('starts a new restaurant on its menu, with nothing else on Today', () => {
    expect(at({})).toMatchObject({ current: 'menu', place: 'alone' });
  });

  it('opens on the first step not done, wherever the others were done', () => {
    expect(at({ dishes: 12 }).current).toBe('look');
    expect(at({ dishes: 12, look: PAPER }).current).toBe('tv');
    expect(at({ look: PAPER }).current).toBe('menu');
  });

  it('says what each done step came to', () => {
    expect(at({ dishes: 1, look: { layout: 'board', theme: 'night' } }).steps.map(({ result }) => result)).toEqual(['1 dish', 'Full board, Night', '']);
  });

  it('counts the look as picked once there is a screen, and shows the screen’s own', () => {
    const path = at({ dishes: 3, look: { layout: 'board', theme: 'night' }, screen: PAPER });
    expect(path.steps[1]).toEqual({ id: 'look', done: true, result: 'Split, Paper' });
    expect(path).toMatchObject({ current: 'tv', place: 'first' });
  });

  it('goes once there are a menu and a TV', () => {
    expect(at({ dishes: 3, screen: PAPER, hasTv: true })).toMatchObject({ current: null, place: 'none' });
  });

  it('folds for a restaurant that takes orders and has no TV, once it has a menu to sell from', () => {
    expect(at({ dishes: 3, takesOrders: true }).place).toBe('folded');
    expect(at({ dishes: 3, takesOrders: true, screen: PAPER }).place).toBe('folded');
    expect(at({ takesOrders: true })).toMatchObject({ current: 'menu', place: 'first' });
  });

  it('comes back for a restaurant with a TV and an empty menu', () => {
    expect(at({ screen: PAPER, hasTv: true })).toMatchObject({ current: 'menu', place: 'first' });
  });
});
