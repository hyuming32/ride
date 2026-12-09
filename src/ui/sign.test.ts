import { describe, expect, it } from 'vitest';
import { digitsValue, pushDigit, stepValue } from './sign';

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

describe('fuel keypad digits', () => {
  it('pushes digits in from the right at each field’s precision', () => {
    const liters = [...'4038'].reduce((digits, key) => pushDigit(digits, key, 4), '');
    const price = [...'347'].reduce((digits, key) => pushDigit(digits, key, 3), '');
    expect(digitsValue(liters, 2)).toBe(40.38);
    expect(digitsValue(price, 1)).toBe(34.7);
  });

  it('preserves leading zeros and displays an empty entry as zero', () => {
    expect(pushDigit('0', '5', 4)).toBe('05');
    expect(digitsValue('05', 2)).toBe(0.05);
    expect(digitsValue('', 2)).toBe(0);
  });

  it('deletes the last digit, including when the entry is already empty', () => {
    expect(pushDigit('4038', '⌫', 4)).toBe('403');
    expect(pushDigit('0', '⌫', 4)).toBe('');
    expect(pushDigit('', '⌫', 4)).toBe('');
  });

  it('ignores input beyond the field’s digit limit', () => {
    expect(pushDigit('4038', '5', 4)).toBe('4038');
    expect(pushDigit('347', '5', 3)).toBe('347');
  });
});
