import type { Valuation, Vehicle } from '../data/model';

/** Whole months owned from the purchase day up to `on`, at least 1. */
export function ownedMonths(purchasedOn: string, on: string): number {
  const [y1, m1, d1] = purchasedOn.slice(0, 10).split('-').map(Number);
  const [y2, m2, d2] = on.slice(0, 10).split('-').map(Number);
  return Math.max(1, (y2 - y1) * 12 + (m2 - m1) - (d2 < d1 ? 1 : 0));
}

export function monthsLabel(months: number): string {
  const years = Math.floor(months / 12);
  const rest = months % 12;
  return [years ? years + ' 年' : '', rest || !years ? rest + ' 個月' : ''].filter(Boolean).join(' ');
}

export function latestValuation(rows: readonly Valuation[] | undefined, source: Valuation['source']): Valuation | undefined {
  return [...(rows ?? [])].filter(row => row.source === source).sort((a, b) => a.at.localeCompare(b.at)).at(-1);
}

/** Depreciation of a valuation against the purchase price, spread over the months owned up to the valuation day. */
export function depreciation(vehicle: Pick<Vehicle, 'purchasePrice' | 'purchasedOn'>, valuation: Pick<Valuation, 'at' | 'amount'>) {
  const price = vehicle.purchasePrice ?? 0;
  const lost = price - valuation.amount;
  const months = vehicle.purchasedOn ? ownedMonths(vehicle.purchasedOn, valuation.at) : undefined;
  return { lost, percent: price ? lost / price * 100 : undefined, months, perMonth: months ? lost / months : undefined };
}

export function carValue(vehicle: Pick<Vehicle, 'purchasePrice' | 'purchasedOn' | 'valuations'>, on: string) {
  if (!vehicle.purchasePrice || !vehicle.purchasedOn) return undefined;
  const months = ownedMonths(vehicle.purchasedOn, on);
  const latest = (['insurance', 'market'] as const).flatMap(source => {
    const row = latestValuation(vehicle.valuations, source);
    return row ? [{ ...row, ...depreciation(vehicle, row) }] : [];
  });
  return { price: vehicle.purchasePrice, months, perMonth: vehicle.purchasePrice / months, latest };
}
