import { describe, expect, it } from 'vitest';
import { carValue, depreciation, estimateDepreciation, monthsLabel, ownedMonths } from './vehicleValue';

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

  it('prompts for condition when unset and computes new vs used depreciation accurately', () => {
    expect(estimateDepreciation({}, '2026-12-01').status).toBe('missing_info');
    expect(estimateDepreciation({ purchasePrice: 900000, purchasedOn: '2024-01-01' }, '2026-12-01').status).toBe('needs_condition');

    const newCar = estimateDepreciation({
      purchasePrice: 1000000, purchasedOn: '2024-01-01', purchaseCondition: 'new',
    }, '2026-12-01');
    expect(newCar.status).toBe('ready');
    if (newCar.status === 'ready') {
      expect(newCar.mode).toBe('new');
      // Year 1: -18% (180,000), Year 2: -12% of 820,000 (98,400), Year 3: -10% of 721,600 (72,160)
      expect(newCar.byYear[2024].dep).toBe(180000);
      expect(newCar.byYear[2025].dep).toBe(98400);
      expect(newCar.byYear[2026].dep).toBe(72160);
      expect(newCar.byYear[2024].dep).toBeGreaterThan(newCar.byYear[2025].dep);
    }

    const usedCar = estimateDepreciation({
      purchasePrice: 520000, purchasedOn: '2024-01-01', purchaseCondition: 'used',
      valuations: [{ id: 'm1', at: '2026-12-01', amount: 400000, source: 'market' }],
    }, '2026-12-01', 2025);
    expect(usedCar.status).toBe('ready');
    if (usedCar.status === 'ready') {
      expect(usedCar.mode).toBe('used');
      expect(usedCar.totalDep).toBe(120000);
      expect(usedCar.byYear[2024].dep).toBe(usedCar.byYear[2025].dep);
      expect(usedCar.periodDep).toBe(usedCar.annualAvg);
    }
  });
});
