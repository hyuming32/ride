import type { EnergyLog } from '../data/model';
import { automaticSwap } from './energy';
import { recordTime, taipei } from './time';

export type ComparisonTotals = { km: number; quantity: number; amount: number };

const empty = (): ComparisonTotals => ({ km: 0, quantity: 0, amount: 0 });

export function comparisonTotals(
  logs: readonly EnergyLog[], kind: EnergyLog['kind'], meterResetAt?: string,
) {
  const months = new Map<string, ComparisonTotals>();
  const years = new Map<number, ComparisonTotals>();
  const reset = meterResetAt ? recordTime(meterResetAt) : -Infinity;
  const ordered = logs.map(log => ({ log, time: recordTime(log.at) }))
    .filter(({ log, time }) => !log.deletedAt && Number.isFinite(time))
    .sort((a, b) => a.time - b.time);
  let previous: number | undefined;
  for (const { log, time } of ordered) {
    const month = taipei(new Date(time)).slice(0, 7);
    const year = Number(month.slice(0, 4));
    const monthly = months.get(month) ?? empty();
    const yearly = years.get(year) ?? empty();
    let km = 0;
    if (time >= reset && !log.odometerMissing && !automaticSwap(log) && Number.isFinite(log.odometer)) {
      if (previous !== undefined) km = Math.max(0, log.odometer - previous);
      previous = log.odometer;
    }
    const quantity = log.kind === kind ? (kind === 'fuel' ? log.liters : log.kwh) : undefined;
    const amount = log.kind === kind && !log.amountMissing ? log.amount : undefined;
    for (const totals of [monthly, yearly]) {
      totals.km += km;
      if (quantity !== undefined && Number.isFinite(quantity)) totals.quantity += quantity;
      if (amount !== undefined && Number.isFinite(amount)) totals.amount += amount;
    }
    months.set(month, monthly);
    years.set(year, yearly);
  }
  return { months, years };
}
