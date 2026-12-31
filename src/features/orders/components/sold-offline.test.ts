import { describe, expect, it } from 'vitest';
import { soldOfflineText } from './sold-offline';

const ZONE = 'Asia/Kolkata';
const at = (time: string): string => new Date(`${time}+05:30`).toISOString();
const plain = (text: string): string => text.replaceAll('\u00a0', ' ');

describe('what an owner is told about a sale made without internet', () => {
  it('says nothing about an ordinary one', () => {
    expect(plain(soldOfflineText({ soldAt: at('2026-12-30T13:00'), receivedAt: at('2026-12-30T14:59'), pricesDiffer: false }, ZONE))).toBe('');
    expect(plain(soldOfflineText({ soldAt: at('2026-12-30T13:00') }, ZONE))).toBe('');
  });

  it('says when it arrived, if that was over two hours later or on another ordering day', () => {
    expect(plain(soldOfflineText({ soldAt: at('2026-12-30T13:00'), receivedAt: at('2026-12-30T15:01') }, ZONE))).toBe('Arrived 30 Dec, 3:01 pm.');
    expect(plain(soldOfflineText({ soldAt: at('2026-12-31T03:50'), receivedAt: at('2026-12-31T04:10') }, ZONE))).toBe('Arrived 31 Dec, 4:10 am.');
    // Past midnight is still the same evening's trade.
    expect(plain(soldOfflineText({ soldAt: at('2026-12-30T23:40'), receivedAt: at('2026-12-31T00:20') }, ZONE))).toBe('');
    expect(plain(soldOfflineText({ soldAt: at('2026-12-30T18:40'), receivedAt: at('2026-12-31T09:10') }, ZONE, true))).toBe('Sold 30 Dec, 6:40 pm. Arrived 31 Dec, 9:10 am.');
  });

  it('names another price, and whether a cancelled order had reached the kitchen', () => {
    expect(plain(soldOfflineText({ soldAt: at('2026-12-30T13:00'), pricesDiffer: true }, ZONE))).toBe('A price or a name differs from your menu now.');
    expect(plain(soldOfflineText({ soldAt: at('2026-12-30T13:00'), told: true }, ZONE))).toBe('The kitchen had been told.');
    expect(plain(soldOfflineText({ soldAt: at('2026-12-30T13:00'), told: false }, ZONE))).toBe('The kitchen hadn’t been told.');
  });
});
