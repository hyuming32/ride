import { describe, expect, it } from 'vitest';
import { displayFormats, kmPerMile, litersPerGallon, oilDistanceOptions, pressureKpa, unitPresets } from './displayUnits';

describe('regional input and display units', () => {
  it('converts mileage and fuel in both directions', () => {
    const { measures } = displayFormats({ ...unitPresets.US, rate: 0.032 }, 'en');
    expect(measures.distance.store(100)).toBe(160.9344);
    expect(measures.volume.store(1)).toBeCloseTo(litersPerGallon, 8);
    expect(measures.distance.show(measures.distance.store(100))).toBeCloseTo(100, 8);
    expect(oilDistanceOptions('US')[0]).toBeCloseTo(3000 * kmPerMile, 8);
  });
  it('preserves three-digit USD fuel pricing while using TWD internally', () => {
    const { measures, money, perFuelVolume } = displayFormats({ ...unitPresets.US, rate: 0.032 }, 'en');
    expect(measures.money.store(32)).toBe(1000);
    const canonical = measures.unitPrice.store(3.459);
    expect(measures.unitPrice.show(canonical)).toBeCloseTo(3.459, 8);
    expect(perFuelVolume(canonical)).toBe('USD 3.459/US gal');
    expect(money(1000)).toBe('USD 32.00');
  });
  it('handles inverse fuel economy and separately chosen tire pressure', () => {
    const { measures } = displayFormats({ ...unitPresets.TW, economy: 'L/100km', pressure: 'bar' }, 'zh-TW');
    expect(measures.economy.store(8)).toBe(12.5);
    expect(measures.economy.show(12.5)).toBe(8);
    expect(measures.pressure.store(2.4)).toBe(240);
    expect(pressureKpa('34 psi')).toBeCloseTo(234.42175, 4);
    expect(pressureKpa('front 34 / rear 32')).toBeUndefined();
  });
});
