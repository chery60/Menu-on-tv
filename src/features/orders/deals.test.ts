import { describe, expect, it } from 'vitest';
import { applyDeals, shareDeal, type Deal, type DealLine } from './deals';

const line = (itemId: string, paise: number, quantity = 1, size = ''): DealLine => ({ itemId, size, paise, quantity });
const combo: Deal = { id: 'combo', name: 'Morning combo', dishes: [{ itemId: 'dosa', size: '' }, { itemId: 'chai', size: '' }], dealPaise: 13_000 };
const happy: Deal = { id: 'happy', name: 'Happy hour', dishes: [{ itemId: 'chai', size: '' }], dealPaise: 2_000 };
const total = (parts: ReturnType<typeof applyDeals>): number => parts.flat().reduce((sum, part) => sum + part.paise * part.quantity, 0);
const brief = (parts: ReturnType<typeof applyDeals>) => parts.map((entry) => entry.map(({ paise, quantity, deal }) => [quantity, paise, deal?.id ?? null]));

describe('shareDeal', () => {
  it.each([
    [[12_000, 4_000], 13_000],
    [[12_050, 3_950], 13_001],
    [[100, 100, 100], 299],
    [[3_333, 3_333, 3_333, 1], 9_998],
    [[10_000], 7_500],
  ])('splits %j at %i to the paise, and no dish costs more than on the menu', (prices, deal) => {
    const shares = shareDeal(prices, deal);
    expect(shares.reduce((sum, share) => sum + share, 0)).toBe(deal);
    expect(shares.every((share, index) => share >= 0 && share <= prices[index])).toBe(true);
  });

  it('keeps to whole rupees when the menu does', () => {
    expect(shareDeal([12_000, 4_000], 13_000)).toEqual([9_800, 3_200]);
  });
});

describe('applyDeals', () => {
  it('charges a combo as often as it fits, and the menu price for the rest', () => {
    const parts = applyDeals([line('dosa', 12_000, 3), line('chai', 4_000, 2), line('idli', 6_000)], [combo]);
    expect(brief(parts)).toEqual([[[2, 9_800, 'combo'], [1, 12_000, null]], [[2, 3_200, 'combo']], [[1, 6_000, null]]]);
    expect(total(parts)).toBe(2 * 13_000 + 12_000 + 6_000);
  });

  it('takes the dish from any of its lines, so a note doesn’t lose the price', () => {
    expect(total(applyDeals([line('dosa', 12_000), line('dosa', 12_000), line('chai', 4_000), line('chai', 4_000)], [combo]))).toBe(26_000);
  });

  it('counts happy hours first, then the combo that saves the most on those prices, and never covers one dish twice', () => {
    const parts = applyDeals([line('dosa', 12_000), line('chai', 4_000, 2)], [happy, combo]);
    expect(brief(parts)).toEqual([[[1, 11_200, 'combo']], [[1, 1_800, 'combo'], [1, 2_000, 'happy']]]);
    const better: Deal = { ...combo, id: 'better', dishes: [{ itemId: 'dosa', size: '' }, { itemId: 'idli', size: '' }], dealPaise: 16_000 };
    // On the menu `combo` saves ₹30 and `better` ₹20. In the happy hour it's ₹10 and ₹20.
    expect(brief(applyDeals([line('dosa', 12_000), line('chai', 4_000), line('idli', 6_000)], [happy, combo, better])).map((entry) => entry[0]?.[2])).toEqual(['better', 'happy', 'better']);
  });

  it('leaves out a combo that costs more than its dishes in a happy hour', () => {
    const lassi: Deal = { id: 'lassi', name: 'Lassi hour', dishes: [{ itemId: 'lassi', size: '' }], dealPaise: 6_000 };
    const pair: Deal = { ...combo, dishes: [{ itemId: 'lassi', size: '' }, { itemId: 'chai', size: '' }], dealPaise: 8_500 };
    const lines = [line('lassi', 7_000), line('chai', 3_000)];
    expect(brief(applyDeals(lines, [pair, lassi, happy]))).toEqual([[[1, 6_000, 'lassi']], [[1, 2_000, 'happy']]]);
    expect(total(applyDeals(lines, [pair]))).toBe(8_500);
    expect(total(applyDeals(lines, [{ ...pair, dealPaise: 7_900 }, lassi, happy]))).toBe(7_900);
  });

  it('leaves menu prices when a dish is missing, in another size, or the deal isn’t lower', () => {
    expect(brief(applyDeals([line('dosa', 12_000)], [combo]))).toEqual([[[1, 12_000, null]]]);
    expect(brief(applyDeals([line('dosa', 12_000, 1, 'Half'), line('chai', 4_000)], [combo]))[0]).toEqual([[1, 12_000, null]]);
    expect(brief(applyDeals([line('chai', 2_000)], [happy]))).toEqual([[[1, 2_000, null]]]);
  });
});
