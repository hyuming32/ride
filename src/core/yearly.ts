import type { EnergyLog } from '../data/model';
import { automaticSwap } from './energy';
import { DAY, recordTime, taipei } from './time';

/** 兩筆有里程的紀錄相隔超過這麼多天，這段里程不歸到任何月份（中間可能整段沒記）。 */
export const MAX_GAP_DAYS = 92;
/** 單段里程超過中位數的這麼多倍，視為中間漏記。 */
export const OUTLIER_RATIO = 4;

function median(values: readonly number[]) {
  if (values.length < 3) return undefined;
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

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
  // 先算出每一段（前一筆有里程的紀錄 → 這一筆）的里程差，再排除不合理的段落。
  const segments = new Map<EnergyLog, number>();
  const valid: { km: number; days: number; log: EnergyLog }[] = [];
  let previous: { odometer: number; time: number } | undefined;
  for (const { log, time } of ordered) {
    if (time < reset || log.odometerMissing || automaticSwap(log) || !Number.isFinite(log.odometer)) continue;
    if (previous) valid.push({ km: Math.max(0, log.odometer - previous.odometer), days: (time - previous.time) / DAY, log });
    previous = { odometer: log.odometer, time };
  }
  const typical = median(valid.filter(segment => segment.km > 0 && segment.days <= MAX_GAP_DAYS).map(segment => segment.km));
  for (const { km, days, log } of valid) {
    // 兩筆相隔太久（中間沒有紀錄的年份）或單段里程遠超過平常，代表中間漏記，不算進任何月份。
    if (days > MAX_GAP_DAYS) continue;
    if (typical !== undefined && km > typical * OUTLIER_RATIO) continue;
    segments.set(log, km);
  }
  for (const { log, time } of ordered) {
    const month = taipei(new Date(time)).slice(0, 7);
    const year = Number(month.slice(0, 4));
    const monthly = months.get(month) ?? empty();
    const yearly = years.get(year) ?? empty();
    const km = segments.get(log) ?? 0;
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
