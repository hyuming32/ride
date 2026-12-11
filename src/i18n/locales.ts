export const localeNames = {
  'zh-TW': '繁體中文',
  'en-US': 'English',
  'ja-JP': '日本語',
} as const;

export type Locale = keyof typeof localeNames;
export type LocalePreference = Locale | 'system';

export const defaultLocale: Locale = 'zh-TW';

export function isLocale(value: unknown): value is Locale {
  return typeof value === 'string' && Object.hasOwn(localeNames, value);
}

// Try a known region first, then another variant of the same language.
export function resolveLocale(preference: LocalePreference, requested: readonly string[] = []): Locale {
  if (preference !== 'system') return preference;
  for (const tag of requested) {
    try {
      const locale = new Intl.Locale(tag);
      if (isLocale(locale.baseName)) return locale.baseName;
      const supported = (Object.keys(localeNames) as Locale[]).find(key => key.split('-')[0] === locale.language);
      if (supported) return supported;
    } catch (error) {
      if (!(error instanceof RangeError)) throw error;
    }
  }
  return defaultLocale;
}
