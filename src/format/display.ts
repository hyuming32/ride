import type { Locale } from '../i18n/locales';

export const currencyFractionDigits = { TWD: 0, USD: 2, JPY: 0 } as const;
export type Currency = keyof typeof currencyFractionDigits;
export const defaultCurrency: Currency = 'TWD';

export function isCurrency(value: unknown): value is Currency {
  return typeof value === 'string' && Object.hasOwn(currencyFractionDigits, value);
}

export function formatNumber(
  value: number | undefined,
  locale: Locale,
  options?: Intl.NumberFormatOptions,
): string {
  return value === undefined || !Number.isFinite(value) ? '—' : new Intl.NumberFormat(locale, options).format(value);
}

function formatCurrency(
  value: number | undefined, locale: Locale, currency: Currency, minimumFractionDigits: number, maximumFractionDigits: number,
): string {
  if (value === undefined || !Number.isFinite(value)) return '—';
  const formatter = new Intl.NumberFormat(locale, {
    style: 'currency', currency, minimumFractionDigits, maximumFractionDigits,
  });
  // Keep the familiar RideWell currency marker when the locale uses a bare dollar sign.
  if (locale !== 'zh-TW' || currency !== 'TWD') return formatter.format(value);
  return formatter.formatToParts(value).map(part => part.type === 'currency' ? 'NT$' : part.value).join('');
}

export function formatMoney(value: number | undefined, locale: Locale, currency: Currency = defaultCurrency): string {
  const digits = currencyFractionDigits[currency];
  return formatCurrency(value, locale, currency, digits, digits);
}

export function formatUnitPrice(value: number | undefined, locale: Locale, currency: Currency = defaultCurrency): string {
  return formatCurrency(value, locale, currency, 1, 3);
}

export function parseDateOnly(value: string): Date | undefined {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return;
  const date = new Date(value + 'T00:00:00Z');
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value ? date : undefined;
}

export function formatDateOnly(value: string, locale: Locale): string {
  const date = parseDateOnly(value);
  if (!date) return '—';
  return new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeZone: 'UTC' }).format(date);
}

export function formatInstant(value: string, locale: Locale, displayTimeZone = 'Asia/Taipei'): string {
  if (!/^\d{4}-\d{2}-\d{2}T.+(?:Z|[+-]\d{2}:\d{2})$/.test(value)) return '—';
  const date = new Date(value);
  if (!Number.isFinite(date.getTime()) || !parseDateOnly(value.slice(0, 10))) return '—';
  return new Intl.DateTimeFormat(locale, {
    dateStyle: 'medium', timeStyle: 'short', timeZone: displayTimeZone,
  }).format(date);
}
