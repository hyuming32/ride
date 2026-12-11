import { parseDateOnly, type Currency } from './display';

export interface DisplayRate {
  from: Currency;
  to: Currency;
  rate: number;
  date: string;
}

export function convertForDisplay(
  original: { amount: number; currency: Currency },
  quote: DisplayRate,
): { amount: number; currency: Currency; rateDate: string } | undefined {
  if (quote.from !== original.currency || quote.from === quote.to ||
      !Number.isFinite(quote.rate) || quote.rate <= 0 || !parseDateOnly(quote.date)) return;
  const amount = original.amount * quote.rate;
  if (!Number.isFinite(amount)) return;
  return { amount, currency: quote.to, rateDate: quote.date };
}
