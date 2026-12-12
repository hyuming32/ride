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

export const NEW_CAR_ANNUAL_RATES = [0.18, 0.12, 0.10, 0.09, 0.09, 0.08, 0.07, 0.07, 0.06, 0.06] as const;

export interface YearDepreciation {
  year: number;
  start: number;
  end: number;
  dep: number;
  ratePercent: number;
  usedValuation: boolean;
}

export type DepreciationEstimate =
  | { status: 'missing_info' }
  | { status: 'needs_condition'; price: number; purchasedOn: string }
  | {
      status: 'ready';
      mode: 'new' | 'used';
      price: number;
      purchasedOn: string;
      months: number;
      latestResale: number;
      sourceLabel: string;
      totalDep: number;
      periodDep: number;
      annualAvg: number;
      byYear: Record<number, YearDepreciation>;
      ownedYears: number[];
    };

/**
 * Dual-mode depreciation estimator:
 * - 'new' (新車購入): year-by-year actual value drop (uses recorded yearly valuations when present, otherwise standard diminishing curve).
 * - 'used' (中古車購入): even annual amortization of (purchasePrice - latestResale) across owned years.
 */
export function estimateDepreciation(
  vehicle: Pick<Vehicle, 'purchasePrice' | 'purchasedOn' | 'purchaseCondition' | 'valuations'>,
  on: string,
  year?: number,
): DepreciationEstimate {
  if (!vehicle.purchasePrice || !vehicle.purchasedOn) return { status: 'missing_info' };
  if (!vehicle.purchaseCondition) {
    return { status: 'needs_condition', price: vehicle.purchasePrice, purchasedOn: vehicle.purchasedOn };
  }

  const price = vehicle.purchasePrice;
  const months = ownedMonths(vehicle.purchasedOn, on);
  const purchaseYear = Number(vehicle.purchasedOn.slice(0, 4));
  const currentYear = Math.max(purchaseYear, Number(on.slice(0, 4)));
  const ownedYears = Array.from({ length: currentYear - purchaseYear + 1 }, (_, i) => purchaseYear + i);
  const sortedVals = [...(vehicle.valuations ?? [])].sort((a, b) => a.at.localeCompare(b.at));

  if (vehicle.purchaseCondition === 'new') {
    const byYear: Record<number, YearDepreciation> = {};
    let running = price;
    let totalDep = 0;
    let usedAnyValuation = false;

    for (let i = 0; i < ownedYears.length; i++) {
      const y = ownedYears[i];
      const start = running;
      const valInYear = sortedVals.filter(v => Number(v.at.slice(0, 4)) === y).at(-1);
      let end: number;
      let usedValuation = false;
      if (valInYear) {
        end = Math.min(start, Math.max(0, valInYear.amount));
        usedValuation = true;
        usedAnyValuation = true;
      } else {
        const rate = NEW_CAR_ANNUAL_RATES[i] ?? 0.05;
        end = Math.round(start * (1 - rate));
      }
      const dep = Math.max(0, start - end);
      const ratePercent = start > 0 ? (dep / start) * 100 : 0;
      byYear[y] = { year: y, start, end, dep, ratePercent, usedValuation };
      totalDep += dep;
      running = end;
    }

    const periodDep = year !== undefined ? (byYear[year]?.dep ?? 0) : totalDep;
    return {
      status: 'ready',
      mode: 'new',
      price,
      purchasedOn: vehicle.purchasedOn,
      months,
      latestResale: running,
      sourceLabel: usedAnyValuation ? '實記估值＋遞減曲線' : '新車遞減曲線估算',
      totalDep,
      periodDep,
      annualAvg: Math.round(totalDep / Math.max(1, months / 12)),
      byYear,
      ownedYears,
    };
  }

  // 'used' mode: even annual amortization
  const latestVal = sortedVals.at(-1);
  let latestResale: number;
  let sourceLabel: string;
  if (latestVal) {
    latestResale = Math.max(0, latestVal.amount);
    sourceLabel = latestVal.source === 'market' ? '中古行情估值' : '保險現值估值';
  } else {
    latestResale = Math.round(price * Math.pow(0.93, months / 12));
    sourceLabel = '預設曲線估算（年折約 7%）';
  }

  const totalDep = Math.max(0, price - latestResale);
  const yearsHeld = Math.max(1, months / 12);
  const annualAvg = Math.round(totalDep / yearsHeld);
  const byYear: Record<number, YearDepreciation> = {};
  for (const y of ownedYears) {
    byYear[y] = {
      year: y,
      start: price,
      end: latestResale,
      dep: annualAvg,
      ratePercent: price > 0 ? (annualAvg / price) * 100 : 0,
      usedValuation: !!latestVal,
    };
  }

  const periodDep = year !== undefined ? (byYear[year]?.dep ?? 0) : Math.round(totalDep);
  return {
    status: 'ready',
    mode: 'used',
    price,
    purchasedOn: vehicle.purchasedOn,
    months,
    latestResale,
    sourceLabel,
    totalDep: Math.round(totalDep),
    periodDep,
    annualAvg,
    byYear,
    ownedYears,
  };
}
