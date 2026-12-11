import { describe, expect, it } from 'vitest';
import {
  distanceFromKm, distanceToKm, economyFromKmPerLiter, economyToKmPerLiter,
  priceFromPerLiter, priceToPerLiter, volumeFromLiters, volumeToLiters,
} from './units';

describe('base-unit conversions', () => {
  it('keeps metric and converts miles in both directions', () => {
    expect(distanceFromKm(100, 'km')).toBe(100);
    expect(distanceToKm(100, 'km')).toBe(100);
    expect(distanceFromKm(100, 'mi')).toBeCloseTo(62.1371192237, 9);
    expect(distanceToKm(distanceFromKm(100, 'mi'), 'mi')).toBeCloseTo(100, 12);
  });

  it.each([
    ['L', 1, 10],
    ['US gal', 3.785411784, 2.6417205236],
    ['UK gal', 4.54609, 2.1996924830],
  ] as const)('converts fuel volumes and reciprocal prices for %s', (unit, liters, volume) => {
    expect(volumeToLiters(1, unit)).toBe(liters);
    expect(volumeFromLiters(10, unit)).toBeCloseTo(volume, 9);
    expect(volumeToLiters(volumeFromLiters(10, unit), unit)).toBeCloseTo(10, 12);
    expect(priceFromPerLiter(31.2, unit) * volumeFromLiters(10, unit)).toBeCloseTo(312, 10);
    expect(priceToPerLiter(priceFromPerLiter(31.2, unit), unit)).toBeCloseTo(31.2, 12);
  });

  it.each([
    ['km/L', 10],
    ['L/100km', 10],
    ['MPG (US)', 23.5214583333],
    ['MPG (UK)', 28.2480936300],
  ] as const)('converts base fuel economy to %s and back', (unit, result) => {
    expect(economyFromKmPerLiter(10, unit)).toBeCloseTo(result, 8);
    const displayed = economyFromKmPerLiter(14.8, unit);
    expect(economyToKmPerLiter(displayed, unit)).toBeCloseTo(14.8, 12);
  });

  it('reverses the direction of the L/100km scale', () => {
    expect(economyFromKmPerLiter(20, 'L/100km')).toBe(5);
    expect(economyToKmPerLiter(5, 'L/100km')).toBe(20);
  });

  it('renders missing and unrepresentable economy without infinities', () => {
    for (const value of [undefined, 0, -3, Infinity, NaN, Number.MIN_VALUE]) {
      expect(economyFromKmPerLiter(value, 'L/100km')).toBeUndefined();
      expect(economyToKmPerLiter(value, 'L/100km')).toBeUndefined();
    }
    expect(volumeFromLiters(0, 'US gal')).toBe(0);
  });
});
