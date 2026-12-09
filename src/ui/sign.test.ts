import { describe, expect, it } from 'vitest';
import { stepValue } from './sign';

describe('stepValue', () => {
  it('steps whole numbers while preserving the decimal part', () => {
    expect(stepValue(34.7, 1, 1, 15, 45.9)).toBe(35.7);
    expect(stepValue(40.38, -1, 2, 0, 99.99)).toBe(39.38);
  });

  it('steps decimal digits without floating-point drift', () => {
    expect(stepValue(34.7, 0.1 * 3, 1, 15, 45.9)).toBe(35);
    expect(stepValue(0.28, 0.01, 2, 0, 99.99)).toBe(0.29);
    expect(stepValue(40.01, -0.02, 2, 0, 99.99)).toBe(39.99);
  });

  it('clamps both signs to their inclusive limits', () => {
    expect(stepValue(15, -0.1, 1, 15, 45.9)).toBe(15);
    expect(stepValue(45.8, 1, 1, 15, 45.9)).toBe(45.9);
    expect(stepValue(0, -0.01, 2, 0, 99.99)).toBe(0);
    expect(stepValue(99.98, 1, 2, 0, 99.99)).toBe(99.99);
  });
});
