import { describe, expect, it } from 'vitest';
import { readPreferences, resolvePreferences } from './profile';

describe('display preferences', () => {
  it('defaults existing installs to Traditional Chinese, metric and TWD', () => {
    const expected = {
      locale: 'zh-TW',
      units: { distance: 'km', fuelVolume: 'L', fuelEconomy: 'km/L' },
      newRecordCurrency: 'TWD',
    };
    expect(resolvePreferences(readPreferences(undefined), ['en-US'])).toEqual(expected);
    expect(resolvePreferences(readPreferences({ locale: 'invalid', newRecordCurrency: 'XXX', units: { distance: 'm' } }))).toEqual(expected);
  });

  it('uses locale defaults only for units with no explicit override', () => {
    expect(resolvePreferences(readPreferences({ locale: 'en-US' })).units)
      .toEqual({ distance: 'mi', fuelVolume: 'US gal', fuelEconomy: 'MPG (US)' });
    const preferences = readPreferences({
      locale: 'system', units: { distance: 'mi', fuelVolume: 'UK gal' }, newRecordCurrency: 'JPY',
    });
    expect(resolvePreferences(preferences, ['ja-JP'])).toEqual({
      locale: 'ja-JP',
      units: { distance: 'mi', fuelVolume: 'UK gal', fuelEconomy: 'km/L' },
      newRecordCurrency: 'JPY',
    });
    expect(resolvePreferences(preferences, ['en-US'])).toEqual({
      locale: 'en-US',
      units: { distance: 'mi', fuelVolume: 'UK gal', fuelEconomy: 'MPG (US)' },
      newRecordCurrency: 'JPY',
    });
  });
});
