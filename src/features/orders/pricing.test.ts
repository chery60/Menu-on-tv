import { describe, expect, it } from 'vitest';
import { localClock } from '@/lib/local-date';
import { businessDay, capRefusal, dayStart, nextNumber } from './day';
import { orderIdOf, priceCart } from './pricing';
import { dish, menuOf, NOW } from './test-fixtures';

const INDIA = 'Asia/Kolkata';
const clock = localClock(NOW, INDIA);
const menu = menuOf(
  { id: 'mains', name: 'Mains', nameHi: '', items: [dish('dosa', { name: 'Masala dosa', prices: [{ label: 'Half', paise: 8_050 }, { label: 'Full', paise: 12_000 }] }), dish('gone', { name: 'Vada', soldOutOn: '2026-12-29' }), dish('hidden', { hidden: true }), dish('labelled', { prices: [{ label: 'Plate', paise: 5_000 }] })] },
  { id: 'breakfast', name: 'Breakfast', nameHi: '', daypart: { from: 7 * 60, to: 11 * 60, days: [0, 1, 2, 3, 4, 5, 6] }, items: [dish('poha', { name: 'Poha' })] },
);
const want = (itemId: string, size = '', quantity = 1) => ({ itemId, size, quantity, note: '' });

describe('priceCart', () => {
  it('prices from the menu in paise and ignores anything the phone says it costs', () => {
    const cart = [{ ...want('dosa', 'Half', 3), paise: 1 }, want('labelled')];
    const priced = priceCart(menu, cart, clock, 'order-1');
    expect(priced).toMatchObject({ ok: true, totalPaise: 29_150 });
    if (!priced.ok) return;
    expect(priced.lines.map(({ id, paise, size, categoryId }) => ({ id, paise, size, categoryId }))).toEqual([
      { id: 'order-1:1', paise: 8_050, size: 'Half', categoryId: 'mains' },
      { id: 'order-1:2', paise: 5_000, size: '', categoryId: 'mains' },
    ]);
    expect(orderIdOf(priced.lines[1].id)).toBe('order-1');
  });

  it('refuses more than one payment can be', () => {
    const items = Array.from({ length: 11 }, (_, index) => dish(`gold-${index}`, { prices: [{ label: '', paise: 10_000_000 }] }));
    const golden = menuOf({ id: 'gold', name: 'Gold', nameHi: '', items });
    const all = items.map((item) => want(item.id, '', 20));
    expect(priceCart(golden, all.slice(1), clock, 'order-1')).toMatchObject({ ok: true, totalPaise: 2_000_000_000 });
    expect(priceCart(golden, all, clock, 'order-1')).toMatchObject({ ok: false, refusal: { message: expect.stringContaining('comes to too much') } });
  });

  it.each([
    ['sold out today', want('gone'), /Vada just sold out/],
    ['hidden', want('hidden'), /no longer on the menu/],
    ['not on the menu', want('nope'), /no longer on the menu/],
    ['outside its hours', want('poha'), /Poha isn’t served right now/],
    ['in a size it doesn’t have', want('dosa', 'Jumbo'), /doesn’t come in that size/],
    ['without its size', want('dosa'), /doesn’t come in that size/],
  ])('refuses a dish %s, by name', (_why, wanted, message) => {
    expect(priceCart(menu, [wanted], clock, 'o')).toMatchObject({ ok: false, refusal: { kind: 'dish', itemId: wanted.itemId, message: expect.stringMatching(message) } });
  });

  it('counts one dish across lines and sizes', () => {
    expect(priceCart(menu, [want('dosa', 'Half', 11), want('dosa', 'Full', 10)], clock, 'o')).toMatchObject({ ok: false, refusal: { message: expect.stringMatching(/up to 20/) } });
  });
});

describe('the ordering day', () => {
  it('turns over at 04:00 outlet time', () => {
    expect(businessDay(new Date('2026-12-29T22:29:00Z'), INDIA)).toBe('2026-12-29');
    expect(businessDay(new Date('2026-12-29T22:30:00Z'), INDIA)).toBe('2026-12-30');
    expect(businessDay(new Date('2026-12-31T20:00:00Z'), INDIA)).toBe('2026-12-31');
  });

  it('starts at 04:00 outlet time, the night before for the small hours', () => {
    expect(dayStart(new Date('2026-12-29T22:29:00Z'), INDIA).toISOString()).toBe('2026-12-28T22:30:00.000Z');
    expect(dayStart(new Date('2026-12-29T22:30:00Z'), INDIA).toISOString()).toBe('2026-12-29T22:30:00.000Z');
  });

  it('numbers from the start number, up by one, past any still open from before', () => {
    expect(nextNumber(501, 0, [])).toBe(501);
    expect(nextNumber(501, 507, [])).toBe(508);
    expect(nextNumber(501, 0, [501, 502])).toBe(503);
  });

  it('caps orders nobody has started, by where they came from and in all', () => {
    expect(capRefusal('table', { here: 9, restaurant: 59, recent: 9 }, 60)).toBeNull();
    expect(capRefusal('table', { here: 10, restaurant: 10, recent: 10 }, 60)?.kind).toBe('busy');
    expect(capRefusal('reception', { here: 39, restaurant: 39, recent: 39 }, 60)).toBeNull();
    expect(capRefusal('kiosk', { here: 40, restaurant: 40, recent: 40 }, 60)?.kind).toBe('busy');
    expect(capRefusal('table', { here: 0, restaurant: 60, recent: 0 }, 60)?.kind).toBe('busy');
    expect(capRefusal('table', { here: 0, restaurant: 5, recent: 0 }, 5)?.kind).toBe('busy');
    expect(capRefusal('table', { here: 0, restaurant: 60, recent: 0 }, 200)).toBeNull();
  });

  it('caps how many one place can order in 10 minutes', () => {
    expect(capRefusal('table', { here: 0, restaurant: 0, recent: 19 }, 60)).toBeNull();
    expect(capRefusal('table', { here: 0, restaurant: 0, recent: 20 }, 60)?.kind).toBe('busy');
    expect(capRefusal('kiosk', { here: 0, restaurant: 0, recent: 60 }, 60)?.kind).toBe('busy');
  });
});
