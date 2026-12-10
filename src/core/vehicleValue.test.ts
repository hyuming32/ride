import { describe, expect, it } from 'vitest';
import { carValue, depreciation, monthsLabel, ownedMonths } from './vehicleValue';

describe('車價攤提', () => {
  it('counts whole months owned', () => {
    expect(ownedMonths('2024-03-15', '2026-12-11')).toBe(32);
    expect(ownedMonths('2024-03-15', '2026-12-15')).toBe(33);
    expect(ownedMonths('2026-12-01', '2026-12-05')).toBe(1);
    expect(monthsLabel(32)).toBe('2 年 8 個月');
    expect(monthsLabel(24)).toBe('2 年');
    expect(monthsLabel(5)).toBe('5 個月');
  });
  it('spreads the price and compares the latest insurance and market values', () => {
    const vehicle = {
      purchasePrice: 960000, purchasedOn: '2024-12-01', valuations: [
        { id: 'a', at: '2025-12-01', amount: 800000, source: 'insurance' as const },
        { id: 'b', at: '2026-12-01', amount: 672000, source: 'insurance' as const },
        { id: 'c', at: '2026-12-05', amount: 600000, source: 'market' as const },
      ],
    };
    const value = carValue(vehicle, '2026-12-11')!;
    expect(value.months).toBe(24);
    expect(value.perMonth).toBe(40000);
    expect(value.latest.map(row => [row.source, row.lost, row.perMonth])).toEqual([['insurance', 288000, 12000], ['market', 360000, 15000]]);
    expect(depreciation(vehicle, vehicle.valuations[0]).percent).toBeCloseTo(16.67, 2);
    expect(carValue({ purchasePrice: 1 }, '2026-12-11')).toBeUndefined();
  });
});
