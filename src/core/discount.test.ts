import { describe, expect, it } from 'vitest';
import { fuelDiscount } from './discount';

describe('加油折扣', () => {
  it('用中油牌價與單據單價計算折扣及單據總額', () => {
    const result = fuelDiscount({ listPrice: 35.5, unitPrice: 34.7, liters: 40.38, amount: 1401 });
    expect(result).toMatchObject({ receiptTotal: 1401, mismatch: false, discount: 32 });
    expect(result.perLiter).toBeCloseTo(0.8);
  });

  it('沒有中油牌價仍核對實付，且雙向檢查差額', () => {
    expect(fuelDiscount({ unitPrice: 34.7, liters: 40.38, amount: 1437 })).toEqual({
      receiptTotal: 1401, mismatch: true, discount: undefined, perLiter: undefined,
    });
    expect(fuelDiscount({ unitPrice: 30.1, liters: 10, amount: 300 }).mismatch).toBe(false);
    expect(fuelDiscount({ unitPrice: 30.14, liters: 10, amount: 300 }).mismatch).toBe(true);
  });

  it('差額每公升不超過 0.05 元時折扣為零', () => {
    expect(fuelDiscount({ listPrice: 30.05, unitPrice: 30, liters: 40 }).discount).toBe(0);
    expect(fuelDiscount({ listPrice: 29.9, unitPrice: 30, liters: 40 }).discount).toBe(0);
  });

  it('缺公升或單據單價時沒有試算結果', () => {
    expect(fuelDiscount({ listPrice: 35.5, liters: 0 })).toEqual({
      receiptTotal: undefined, mismatch: false, discount: undefined, perLiter: undefined,
    });
    expect(fuelDiscount({ listPrice: 35.5, liters: 20 }).discount).toBeUndefined();
  });
});
