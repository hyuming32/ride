import { describe, expect, it } from 'vitest';
import {
  formatDateOnly, formatInstant, formatMoney, formatNumber, formatUnitPrice, isCurrency,
} from './display';
import { convertForDisplay, type DisplayRate } from './exchangeRate';

describe('localized display formats', () => {
  it('uses the currency precision for a total and retains three decimals for a fuel price', () => {
    expect(formatMoney(320.4, 'zh-TW')).toBe('NT$320');
    expect(formatMoney(320.4, 'en-US', 'USD')).toBe('$320.40');
    expect(formatMoney(320.4, 'ja-JP', 'JPY')).toBe('￥320');
    expect(formatUnitPrice(31.2, 'zh-TW', 'TWD')).toBe('NT$31.2');
    expect(formatUnitPrice(3.459, 'en-US', 'USD')).toBe('$3.459');
    expect(formatUnitPrice(175, 'ja-JP', 'JPY')).toBe('￥175.0');
  });

  it('formats thousands and distinguishes missing numbers from zero', () => {
    expect(formatNumber(42800, 'en-US')).toBe('42,800');
    expect(formatNumber(0, 'zh-TW')).toBe('0');
    expect(formatNumber(undefined, 'ja-JP')).toBe('—');
    expect(formatMoney(Infinity, 'en-US', 'USD')).toBe('—');
    expect(isCurrency('TWD')).toBe(true);
    expect(isCurrency('constructor')).toBe(false);
  });

  it('preserves the calendar day and formats timestamp offsets explicitly', () => {
    expect(formatDateOnly('2024-02-29', 'en-US')).toBe('Feb 29, 2024');
    expect(formatDateOnly('2026-02-29', 'en-US')).toBe('—');
    expect(formatDateOnly('2026-12-12', 'ja-JP')).toBe('2026/12/12');
    const at = '2026-12-12T00:30:00+08:00';
    expect(formatInstant(at, 'en-US')).toContain('Dec 12, 2026');
    expect(formatInstant(at, 'en-US', 'America/Los_Angeles')).toContain('Dec 11, 2026');
    expect(formatInstant('2026-12-12T00:30', 'en-US')).toBe('—');
  });
});

describe('optional currency conversion for display', () => {
  const original = { amount: 320, currency: 'TWD' } as const;
  const quote: DisplayRate = { from: 'TWD', to: 'USD', rate: 0.03125, date: '2026-12-12' };

  it('returns a separate reference amount with the date of the rate', () => {
    expect(convertForDisplay(original, quote)).toEqual({ amount: 10, currency: 'USD', rateDate: '2026-12-12' });
    expect(original).toEqual({ amount: 320, currency: 'TWD' });
  });

  it('rejects mismatched currencies and unusable rates', () => {
    expect(convertForDisplay(original, { ...quote, from: 'JPY' })).toBeUndefined();
    expect(convertForDisplay(original, { ...quote, to: 'TWD' })).toBeUndefined();
    for (const rate of [0, -1, Infinity, NaN]) {
      expect(convertForDisplay(original, { ...quote, rate })).toBeUndefined();
    }
    expect(convertForDisplay(original, { ...quote, date: '2026-12-32' })).toBeUndefined();
  });
});
