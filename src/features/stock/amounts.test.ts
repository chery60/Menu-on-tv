import { describe, expect, it } from 'vitest';
import { amountText, readAmount, sameName } from './amounts';
import type { StockUnit } from './contract';

const amount = (typed: string, unit: StockUnit = 'kg', least?: 0 | 1): number | string => {
  const read = readAmount(typed, unit, least);
  return read.ok ? read.amount : read.message;
};

describe('an amount as it was typed', () => {
  it('is whole grams, millilitres or pieces', () => {
    expect(['2.5 kg', '400 g', '2.5', '2.3kg', '1,200 g', '1,00,000 g', '.5 kg', '3 KG', '250 gms', '1.001 kg'].map((typed) => amount(typed))).toEqual([2_500, 400, 2_500, 2_300, 1_200, 100_000, 500, 3_000, 250, 1_001]);
    expect(['1.5 litres', '750 ml', '2 L', '3 ltr'].map((typed) => amount(typed, 'litre'))).toEqual([1_500, 750, 2_000, 3_000]);
    expect(['12', '1 piece', '6 pcs', '1.0'].map((typed) => amount(typed, 'piece'))).toEqual([12, 1, 6, 1]);
  });

  it('is refused below one gram or for part of a piece, with what to type instead', () => {
    expect(amount('0.5 g')).toBe('Use whole grams: type 1 g.');
    expect(amount('0.0004 kg')).toBe('Use whole grams: type 1 g.');
    expect(amount('1.0005 kg')).toBe('Use whole grams: type 1,000 or 1,001 g.');
    expect(amount('0.5', 'piece')).toBe('Count whole pieces: type 1.');
    expect(amount('2.5', 'piece')).toBe('Count whole pieces: type 2 or 3.');
  });

  it('can be zero only for a count', () => {
    expect([amount('0 kg', 'kg', 0), amount('0', 'piece', 0)]).toEqual([0, 0]);
    expect(amount('0')).toBe('Type more than zero.');
  });

  it('is refused when it isn’t one, or names another unit', () => {
    for (const typed of ['', ' ', 'kg', '-2 kg', '2,5 kg', '1.2.3', '2 litres', 'two', '1e3', '2 kg 300 g', '∞', '.', ',']) expect(amount(typed), typed).toBe('Type it like 2.5 kg or 400 g.');
    expect(amount('400 g', 'piece')).toBe('Type it like 12.');
    expect(amount('99999999 kg')).toMatch(/more than we can keep/);
  });
});

it('writes an amount as people say it, and reads back what it wrote', () => {
  const kg = [1_200, 400, -400, 0, 1_000, -2_500, 1_234, 12_345_000].map((value) => amountText(value, 'kg'));
  expect(kg).toEqual(['1.2 kg', '400 g', '−400 g', '0 g', '1 kg', '−2.5 kg', '1.234 kg', '12,345 kg']);
  expect([1_000, 1_500, 90].map((value) => amountText(value, 'litre'))).toEqual(['1 litre', '1.5 litres', '90 ml']);
  expect([1, 12, 0, -3].map((value) => amountText(value, 'piece'))).toEqual(['1 piece', '12 pieces', '0 pieces', '−3 pieces']);
  for (const unit of ['kg', 'litre', 'piece'] as const) for (const value of [1, 999, 1_000, 1_001, 123_456]) expect(amount(amountText(value, unit), unit)).toBe(value);
});

it('knows the same name whatever its capitals and spaces', () => {
  expect(sameName('Paneer', ' paneer ')).toBe(true);
  expect(sameName('Amul  butter', 'amul butter')).toBe(true);
  expect(sameName('पनीर', 'पनीर')).toBe(true);
  expect(sameName('Paneer', 'Panir')).toBe(false);
});
