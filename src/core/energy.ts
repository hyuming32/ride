import type { EnergyLog, Tables, Vehicle, VehicleType } from '../data/model';
import { inPeriod, type PeriodRange } from './period';
import { fuelDiscount } from './discount';
import { afterMeterReset, mileageOrder } from './mileage';
import { DAY, recordTime, taipei } from './time';

export type Dataset = { [K in keyof Tables]: Tables[K][] };

export const automaticSwap = (row: EnergyLog) => row.chargeMode === 'swap' && row.note === '換電月租自動入帳';

/** 依儀表重置基準彙整車輛的所有有效里程紀錄，並按時間先後排序。 */
export function mileageRecords(data: Dataset, vehicle: Vehicle) {
  const initial = { odometer: vehicle.meterResetKm ?? vehicle.odometer, at: vehicle.meterResetAt || vehicle.purchasedOn || vehicle.createdAt };
  const records = [
    initial,
    ...data.energy_logs.filter(row => !row.deletedAt && !row.odometerMissing && !automaticSwap(row)),
    ...data.services.filter(row => !row.deletedAt),
    ...data.adv_checks.filter(row => !row.deletedAt),
    ...data.notes.filter(row => !row.deletedAt),
  ].filter(row => afterMeterReset(row, vehicle));
  return mileageOrder(records);
}

export type Mileage = { at: string; odometer: number; odometerMissing?: boolean };

export function mileageWarning(current: Mileage, previous: Mileage | undefined, type: VehicleType): string | undefined {
  if (!previous || current.odometerMissing || previous.odometerMissing) return;
  const delta = current.odometer - previous.odometer;
  if (delta < 0) return '里程低於上一筆，請確認總里程或儀表更換基準。';
  if (delta > (type === 'car' ? 2000 : 1000) && Math.abs(recordTime(current.at) - recordTime(previous.at)) < 3 * DAY) {
    return '三天內的里程增幅較大，請確認總里程。';
  }
}

export const chronological = <T extends { at: string }>(rows: readonly T[]) =>
  [...rows].sort((a, b) => recordTime(a.at) - recordTime(b.at));

export function recentPlaces(logs: readonly EnergyLog[], limit = 5) {
  const places = chronological(logs.filter(row => !row.deletedAt)).reverse()
    .map(row => row.place.trim()).filter(Boolean);
  return [...new Set(places)].slice(0, Math.max(0, limit));
}

export function latestFuel(logs: readonly EnergyLog[]) {
  return chronological(logs.filter(row => !row.deletedAt && row.kind === 'fuel')).at(-1);
}

export function lastFuelGrade(logs: readonly EnergyLog[], fallback: string) {
  return latestFuel(logs)?.fuel?.trim() || fallback;
}

export function lastUnitPrice(logs: readonly EnergyLog[], grade: string) {
  return latestFuel(logs.filter(row => row.fuel?.trim() === grade &&
    row.unitPrice !== undefined && Number.isFinite(row.unitPrice) && row.unitPrice > 0))?.unitPrice ?? 30;
}

export function previousMileage(rows: readonly (Mileage & { id?: string })[], at: string, excludeId?: string) {
  return chronological(rows.filter(row =>
    !row.odometerMissing && (excludeId === undefined || row.id !== excludeId) && recordTime(row.at) <= recordTime(at))).at(-1);
}

export function fuelSavings(logs: readonly EnergyLog[], range: string | PeriodRange) {
  let total = 0;
  let liters = 0;
  for (const row of logs) {
    if (row.deletedAt || row.kind !== 'fuel' || row.listPrice === undefined || !row.liters) continue;
    if (typeof range === 'string' ? !row.at.startsWith(range) : !inPeriod(row.at, range)) continue;
    const { discount } = fuelDiscount(row);
    if (discount === undefined) continue;
    total += discount;
    liters += row.liters;
  }
  return { total, perLiter: liters ? total / liters : undefined };
}

export function distance(rows: readonly Mileage[]): number {
  const ordered = mileageOrder(rows.filter(row => !row.odometerMissing));
  return ordered.slice(1).reduce((sum, row, i) => sum + Math.max(0, row.odometer - ordered[i].odometer), 0);
}

/**
 * 期間內行駛的距離（日期含頭含尾）。跨過期初或期末的那一段，依時間比例算進來，
 * 例如 12/20 到 1/10 跑了 420 km，新年度分到 1/1 之後那 9 天的部分。
 * 不往最後一筆紀錄之後外推。
 */
export function distanceInRange(rows: readonly Mileage[], start?: string, end?: string): number {
  if (!start && !end) return distance(rows);
  const from = start ? recordTime(start) : -Infinity;
  const to = end ? recordTime(end) + DAY : Infinity;
  const ordered = mileageOrder(rows.filter(row => !row.odometerMissing));
  let total = 0;
  for (let i = 1; i < ordered.length; i++) {
    const km = Math.max(0, ordered[i].odometer - ordered[i - 1].odometer);
    if (!km) continue;
    const a = recordTime(ordered[i - 1].at);
    const b = recordTime(ordered[i].at);
    if (!Number.isFinite(a) || !Number.isFinite(b)) continue;
    if (b <= a) {
      if (b >= from && b < to) total += km;
      continue;
    }
    const overlap = Math.min(b, to) - Math.max(a, from);
    if (overlap > 0) total += km * overlap / (b - a);
  }
  return Math.round(total);
}

/** 某一段算出的油耗／電耗是這台車其他區段中位數的幾倍以上，就視為中間漏記了補給。 */
export const MISSED_RATIO = 2;

const median = (values: readonly number[]) => {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
};

/** 數值超過「其他區段中位數 × 2」的區段結尾紀錄；至少要有另外兩段可以比較才判斷。 */
function outliers(segments: readonly { to: EnergyLog; value: number }[]) {
  const ids = new Set<string>();
  segments.forEach((segment, index) => {
    const others = segments.filter((_, other) => other !== index).map(other => other.value);
    if (others.length >= 2 && segment.value > median(others) * MISSED_RATIO) ids.add(segment.to.id);
  });
  return ids;
}

/**
 * 用整台車的全部紀錄找出「可能漏記」的區段：加滿到加滿的油耗、或充電到充電的電耗，
 * 是其他區段中位數的兩倍以上。漏記補給只會讓算出來的數字變大，所以只看偏高的一邊。
 */
export function missedSegments(logs: readonly EnergyLog[]) {
  const raw = summarizeEnergy(logs);
  return new Set([
    ...outliers(raw.fuelSegments.map(segment => ({ to: segment.to, value: segment.kmPerLiter }))),
    ...outliers(raw.chargeSegments.map(segment => ({ to: segment.to, value: segment.kmPerKwh }))),
  ]);
}

export function energyStats(logs: readonly EnergyLog[]) {
  return summarizeEnergy(logs, new Map(), missedSegments(logs));
}

export function energyStatsInRange(logs: readonly EnergyLog[], range: PeriodRange) {
  const missed = missedSegments(logs);
  const rows = chronological(logs.filter(row => !row.deletedAt));
  const selected = rows.filter(row => inPeriod(row.at, range));
  const anchors = new Map<EnergyLog, Anchor>();
  const starts = range.years?.filter(year => !range.years?.includes(year - 1))
    .map(year => year + '-01-01') ?? (range.start ? [range.start] : []);
  for (const [index, start] of starts.entries()) {
    const timestamp = recordTime(start);
    const next = starts[index + 1];
    const first = selected.find(row => recordTime(row.at) >= timestamp && (!next || recordTime(row.at) < recordTime(next)));
    if (!first) continue;
    const before = rows.filter(row => !row.odometerMissing && !automaticSwap(row) && recordTime(row.at) < timestamp);
    const anchor = [...before].reverse().find(row => row.kind === 'fuel' && row.full);
    const anchorIndex = anchor ? before.indexOf(anchor) : -1;
    const reset = anchor && before.slice(anchorIndex + 1).some((row, index) =>
      row.odometer < before[anchorIndex + index].odometer);
    // 期初前最後一次加滿之後、期初之前的未加滿補油，也要算進跨期間那一段的公升數。
    const carried = reset || !anchor ? [] : rows.filter(row => row.kind === 'fuel' && !automaticSwap(row) &&
      recordTime(row.at) > recordTime(anchor.at) && recordTime(row.at) < timestamp);
    const liters = carried.reduce((sum, row) => sum + (row.liters ?? 0), 0);
    // 期初前的起點到期間內第一次加滿若被判定為漏記，不拿它當起點，
    // 否則整段缺漏的里程會灌進本期的油耗與每公里花費。
    const closing = selected.find(row => row.kind === 'fuel' && row.full && !row.odometerMissing &&
      recordTime(row.at) >= timestamp && (!next || recordTime(row.at) < recordTime(next)));
    const gap = !!closing && missed.has(closing.id);
    anchors.set(first, {
      row: reset || gap ? undefined : anchor,
      liters: gap ? 0 : liters,
      missingLiters: !gap && carried.some(row => !row.liters),
    });
  }
  return summarizeEnergy(selected, anchors, missed);
}

type Anchor = { row: EnergyLog | undefined; liters: number; missingLiters: boolean };

/** 一段「上次加滿 → 這次加滿」：里程差 ÷ 這段期間加進去的全部公升數（含中途未加滿的補油）。 */
export type FullSegment = { from: EnergyLog; to: EnergyLog; km: number; liters: number; kmPerLiter: number; days: number };
export type ChargeSegment = { from: EnergyLog; to: EnergyLog; km: number; kwh: number; kmPerKwh: number };

function summarizeEnergy(logs: readonly EnergyLog[], anchors = new Map<EnergyLog, Anchor>(), missed = new Set<string>()) {
  const rows = chronological(logs.filter(row => !row.deletedAt));
  let anchor: EnergyLog | undefined;
  let liters = 0;
  let missingLiters = false;
  let chargeDistance = 0;
  let chargeKwh = 0;
  let pendingKwh = 0;
  let lastCharge: EnergyLog | undefined;
  let lastRow: EnergyLog | undefined;
  const segments: FullSegment[] = [];
  const chargeSegments: ChargeSegment[] = [];
  for (const record of rows) {
    if (anchors.has(record)) {
      const start = anchors.get(record);
      anchor = start?.row;
      lastRow = anchor;
      lastCharge = undefined;
      pendingKwh = 0;
      liters = start?.liters ?? 0;
      missingLiters = start?.missingLiters ?? false;
    }
    if (automaticSwap(record)) continue;
    if (record.odometerMissing) {
      // 沒填里程不能當加滿起訖點，但油／電確實加進去了，要算進這一段。
      if (record.kind === 'fuel') {
        liters += record.liters ?? 0;
        if (!record.liters) missingLiters = true;
      } else if (record.chargeMode === 'swap' || !record.kwh) {
        lastCharge = undefined;
      } else {
        pendingKwh += record.kwh;
      }
      continue;
    }
    if (lastRow && record.odometer < lastRow.odometer) {
      anchor = undefined;
      lastCharge = undefined;
      pendingKwh = 0;
      liters = 0;
      missingLiters = false;
    }
    lastRow = record;
    if (record.kind === 'charge') {
      if (record.chargeMode === 'swap' || !record.kwh) {
        // 換電或缺度數時無法得知補了多少電，這段不算電耗，從下一次充電重新起算。
        lastCharge = undefined;
        pendingKwh = 0;
        continue;
      }
      if (lastCharge && record.odometer > lastCharge.odometer && !missed.has(record.id)) {
        const km = record.odometer - lastCharge.odometer;
        const kwh = pendingKwh + record.kwh;
        chargeDistance += km;
        chargeKwh += kwh;
        chargeSegments.push({ from: lastCharge, to: record, km, kwh, kmPerKwh: km / kwh });
      }
      lastCharge = record;
      pendingKwh = 0;
      continue;
    }
    liters += record.liters ?? 0;
    if (!record.liters) missingLiters = true;
    // 未加滿：只把公升數累積到這一段，自己不算油耗。
    if (!record.full) continue;
    if (!missingLiters && anchor && record.odometer > anchor.odometer && liters > 0 && !missed.has(record.id)) {
      const km = record.odometer - anchor.odometer;
      segments.push({
        from: anchor, to: record, km, liters, kmPerLiter: km / liters,
        days: (recordTime(record.at) - recordTime(anchor.at)) / DAY,
      });
    }
    anchor = record;
    liters = 0;
    missingLiters = false;
  }
  const fullIntervals = segments.map(segment => segment.days);
  let km = 0;
  const cost = rows.reduce((sum, row) => sum + row.amount, 0);
  let baseline: EnergyLog | undefined;
  let pendingCost = 0;
  let intervalCost = 0;
  for (const row of rows) {
    if (anchors.has(row)) {
      baseline = anchors.get(row)?.row;
      pendingCost = 0;
    }
    if (baseline) pendingCost += row.amount;
    if (!automaticSwap(row) && !row.odometerMissing) {
      if (baseline) km += Math.max(0, row.odometer - baseline.odometer);
      baseline = row;
      intervalCost += pendingCost;
      pendingCost = 0;
    }
  }
  const dashAverage = (kind: EnergyLog['kind']) => {
    const values = rows.flatMap(row => !row.odometerMissing && row.kind === kind && row.dashEfficiency !== undefined ? [row.dashEfficiency] : []);
    return values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : undefined;
  };
  // 每段加滿到加滿各得一個油耗，平均油耗取這些數字的平均值。
  const kmPerLiter = segments.length
    ? segments.reduce((sum, segment) => sum + segment.kmPerLiter, 0) / segments.length : undefined;
  const kmPerKwh = chargeKwh ? chargeDistance / chargeKwh : undefined;
  const dashKmPerLiter = dashAverage('fuel');
  const dashKmPerKwh = dashAverage('charge');
  const dashDiff = (actual?: number, dash?: number) =>
    actual && dash !== undefined ? (dash / actual - 1) * 100 : undefined;
  const dashDiffPercent = dashDiff(kmPerLiter, dashKmPerLiter);
  const dashChargeDiffPercent = dashDiff(kmPerKwh, dashKmPerKwh);
  return {
    km, cost, kmPerLiter, kmPerKwh, dashKmPerLiter, dashKmPerKwh,
    dashDiffPercent: dashDiffPercent ?? dashChargeDiffPercent,
    dashFuelDiffPercent: dashDiffPercent, dashChargeDiffPercent,
    perKm: km ? intervalCost / km : undefined,
    fullIntervals, fuelSegments: segments, chargeSegments,
  };
}

export function nextFuel(logs: readonly EnergyLog[], odometer: number, tankLiters?: number, now = new Date()) {
  const rows = chronological(logs.filter(row => !row.deletedAt && !row.odometerMissing && !automaticSwap(row) && recordTime(row.at) <= now.getTime()));
  const lastReset = rows.reduce((last, row, i) => i > 0 && row.odometer < rows[i - 1].odometer ? i : last, 0);
  const segment = rows.slice(Math.max(0, lastReset));
  const stats = energyStats(segment);
  const intervals = stats.fullIntervals;
  const averageDays = intervals.length ? intervals.reduce((sum, days) => sum + days, 0) / intervals.length : undefined;
  const full = [...segment].reverse().find(row => row.kind === 'fuel' && row.full);
  if (!tankLiters || !full || !stats.kmPerLiter) return { averageDays };
  const refills = segment.slice(segment.indexOf(full) + 1)
    .reduce((sum, row) => sum + (row.kind === 'fuel' ? row.liters ?? 0 : 0), 0);
  const remainingKm = Math.round(Math.min(tankLiters * stats.kmPerLiter,
    Math.max(0, (tankLiters + refills) * stats.kmPerLiter - Math.max(0, odometer - full.odometer))));
  const elapsed = (now.getTime() - recordTime(segment[0].at)) / DAY;
  const perDay = elapsed > 0 ? Math.max(stats.km, odometer - segment[0].odometer) / elapsed : 0;
  const suggestedOn = perDay ? taipei(new Date(now.getTime() + remainingKm / perDay * DAY)).slice(0, 10) : undefined;
  return { averageDays, remainingKm, suggestedOn };
}

export function homeChargeKwh(kwh?: number, before?: number, after?: number, capacity?: number) {
  if (kwh !== undefined) return kwh;
  if (before === undefined || after === undefined || !capacity || after < before) return;
  return (after - before) * capacity / 100;
}

export type SinceLastFill = { km: number; missed: boolean };

/**
 * 每筆加油／充電距上一次同類補給的里程，以及這一段是否可能漏記
 * （算出的油耗或電耗是其他區段中位數的兩倍以上）。
 */
export function sinceLastFill(logs: readonly EnergyLog[]) {
  const missed = missedSegments(logs);
  const result = new Map<string, SinceLastFill>();
  for (const kind of ['fuel', 'charge'] as const) {
    const rows = chronological(logs.filter(row => !row.deletedAt && row.kind === kind && !row.odometerMissing && !automaticSwap(row)));
    rows.forEach((row, index) => {
      const previous = rows[index - 1];
      if (!previous || row.odometer < previous.odometer) return;
      result.set(row.id, { km: row.odometer - previous.odometer, missed: missed.has(row.id) });
    });
  }
  return result;
}
