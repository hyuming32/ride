import type { Units } from '../core/units';
import { defaultCurrency, isCurrency, type Currency } from '../format/display';
import { defaultLocale, isLocale, resolveLocale, type Locale, type LocalePreference } from '../i18n/locales';

export interface Preferences {
  locale: LocalePreference;
  units: Partial<Units>;
  newRecordCurrency: Currency;
}

const metric: Units = { distance: 'km', fuelVolume: 'L', fuelEconomy: 'km/L' };
const localeUnits: Record<Locale, Units> = {
  'zh-TW': metric,
  'en-US': { distance: 'mi', fuelVolume: 'US gal', fuelEconomy: 'MPG (US)' },
  'ja-JP': metric,
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Decode local preferences without changing any vehicle records. */
export function readPreferences(stored: unknown): Preferences {
  const input = isRecord(stored) ? stored : {};
  const units = isRecord(input.units) ? input.units : {};
  const { distance, fuelVolume, fuelEconomy } = units;
  return {
    locale: isLocale(input.locale) || input.locale === 'system' ? input.locale : defaultLocale,
    newRecordCurrency: isCurrency(input.newRecordCurrency) ? input.newRecordCurrency : defaultCurrency,
    units: {
      ...(distance === 'km' || distance === 'mi' ? { distance } : {}),
      ...(fuelVolume === 'L' || fuelVolume === 'US gal' || fuelVolume === 'UK gal' ? { fuelVolume } : {}),
      ...(fuelEconomy === 'km/L' || fuelEconomy === 'L/100km' || fuelEconomy === 'MPG (US)' || fuelEconomy === 'MPG (UK)'
        ? { fuelEconomy } : {}),
    },
  };
}

export function resolvePreferences(preferences: Preferences, systemLanguages: readonly string[] = []) {
  const locale = resolveLocale(preferences.locale, systemLanguages);
  return {
    locale,
    units: { ...localeUnits[locale], ...preferences.units },
    newRecordCurrency: preferences.newRecordCurrency,
  };
}
