import { describe, expect, it } from 'vitest';
import { fuelDiscount } from './discount';

describe('自助加油折扣', () => {
  it('優先使用加油機金額，計算折扣和實際單價', () => {
    expect(fuelDiscount({ unitPrice: 34.7, liters: 42.5, pumpAmount: 1475, amount: 1441 })).toEqual({
      pumpAmount: 1475, discount: 34, perLiter: 0.8, effectiveUnitPrice: 33.91, warning: false,
    });
  });

  it('缺加油機金額時，牌價乘公升四捨五入到元', () => {
    expect(fuelDiscount({ unitPrice: 32.5, liters: 25, amount: 793 })).toEqual({
      pumpAmount: 813, discount: 20, perLiter: 0.8, effectiveUnitPrice: 31.72, warning: false,
    });
  });

  it('實付超過加油機金額時回傳零折扣和警告', () => {
    expect(fuelDiscount({ liters: 20, pumpAmount: 600, amount: 610 })).toEqual({
      pumpAmount: 600, discount: 0, perLiter: 0, effectiveUnitPrice: 30.5, warning: true,
    });
  });

  it('資料不足時只回傳可算出的欄位', () => {
    expect(fuelDiscount({ liters: 0, amount: 600 })).toEqual({
      pumpAmount: undefined, discount: undefined, perLiter: undefined, effectiveUnitPrice: undefined, warning: false,
    });
    expect(fuelDiscount({ liters: 20, amount: 600 }).effectiveUnitPrice).toBe(30);
  });
});
