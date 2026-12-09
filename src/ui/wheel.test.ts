import { describe, expect, it } from 'vitest';
import { joinDecimal, normalizeWheelValue, splitDecimal } from './wheel';

describe('數字滾輪', () => {
  it('拆分並組合兩位小數的公升數', () => {
    expect(splitDecimal(42.38, [2, 1, 1])).toEqual([42, 3, 8]);
    expect(splitDecimal(0.06, [2, 1, 1])).toEqual([0, 0, 6]);
    expect(joinDecimal([42, 3, 8], [2, 1, 1])).toBe(42.38);
  });

  it('拆分並組合一位小數的牌價', () => {
    expect(splitDecimal(30.2, [2, 1])).toEqual([30, 2]);
    expect(joinDecimal([30, 2], [2, 1])).toBe(30.2);
    expect(splitDecimal(29.98, [2, 1])).toEqual([30, 0]);
  });

  it('依欄位精度四捨五入並限制在滾輪範圍', () => {
    expect(normalizeWheelValue(42.386, 0, 99, 2)).toBe(42.39);
    expect(normalizeWheelValue(100, 0, 99, 2)).toBe(99.99);
    expect(normalizeWheelValue(10, 15, 45, 1)).toBe(15);
    expect(normalizeWheelValue(46, 15, 45, 1)).toBe(45.9);
  });
});
