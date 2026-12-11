import type { EnergyLog, Powertrain, VehicleType } from '../data/model';
import { inPeriod, type PeriodRange } from './period';
import { fuelDiscount } from './discount';
import { DAY, recordTime, taipei } from './time';

export const automaticSwap = (row: EnergyLog) => row.chargeMode === 'swap' && row.note === '換電月租自動入帳';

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
  const ordered = chronological(rows.filter(row => !row.odometerMissing));
  return ordered.slice(1).reduce((sum, row, i) => sum + Math.max(0, row.odometer - ordered[i].odometer), 0);
}

/**
 * 一段加滿到加滿的油耗超過這個值，物理上不可能，代表中間有加油沒記到（例如只匯入部分歷史紀錄），
 * 這段不列入平均油耗。
 */
export type EnergyProfile = { type?: VehicleType; powertrain?: Powertrain; tankLiters?: number; batteryKwh?: number };

/**
 * 插電油電有一部分里程是用電跑的，只看油的 km/L 本來就會偏高，所以不設油耗上限。
 */
export function maxKmPerLiter(profile: EnergyProfile = {}) {
  if (profile.powertrain === 'phev') return Infinity;
  return profile.type === 'car' ? 40 : profile.type === 'moto' ? 80 : 60;
}

/** 電耗上限：一顆滿電電池最多能跑「電池容量 × 這個值」公里，超過就是中間漏記充電／換電。 */
export function maxKmPerKwh(profile: EnergyProfile = {}) {
  return profile.type === 'car' ? 12 : profile.type === 'moto' ? 50 : 30;
}

/** 距上次充電的里程若超過一顆滿電電池能跑的距離，代表中間漏記；沒填電池容量就不判斷。 */
const chargeGap = (km: number, profile: EnergyProfile) =>
  profile.powertrain !== 'phev' && !!profile.batteryKwh && km > profile.batteryKwh * maxKmPerKwh(profile);

export function energyStats(logs: readonly EnergyLog[], profile: EnergyProfile = {}) {
  return summarizeEnergy(logs, new Map(), profile);
}

export function energyStatsInRange(logs: readonly EnergyLog[], range: PeriodRange, profile: EnergyProfile = {}) {
  const limit = maxKmPerLiter(profile);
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
    // 期初前的起點到期間內第一次加滿若算出不可能的油耗，代表中間缺紀錄，不拿它當起點，
    // 否則整段缺漏的里程會灌進本期的油耗與每公里花費。
    const closing = selected.find(row => row.kind === 'fuel' && row.full && !row.odometerMissing &&
      recordTime(row.at) >= timestamp && (!next || recordTime(row.at) < recordTime(next)));
    const bridged = closing && anchor && !reset ? liters + selected
      .filter(row => row.kind === 'fuel' && !automaticSwap(row) &&
        recordTime(row.at) >= timestamp && recordTime(row.at) <= recordTime(closing.at))
      .reduce((sum, row) => sum + (row.liters ?? 0), 0) : 0;
    const gap = anchor && closing && bridged > 0 && (closing.odometer - anchor.odometer) / bridged > limit;
    anchors.set(first, {
      row: reset || gap ? undefined : anchor,
      liters: gap ? 0 : liters,
      missingLiters: !gap && carried.some(row => !row.liters),
    });
  }
  return summarizeEnergy(selected, anchors, profile);
}

type Anchor = { row: EnergyLog | undefined; liters: number; missingLiters: boolean };

/** 一段「上次加滿 → 這次加滿」：里程差 ÷ 這段期間加進去的全部公升數（含中途未加滿的補油）。 */
export type FullSegment = { from: EnergyLog; to: EnergyLog; km: number; liters: number; kmPerLiter: number; days: number };

function summarizeEnergy(logs: readonly EnergyLog[], anchors = new Map<EnergyLog, Anchor>(), profile: EnergyProfile = {}) {
  const limit = maxKmPerLiter(profile);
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
      if (lastCharge && record.odometer > lastCharge.odometer && !chargeGap(record.odometer - lastCharge.odometer, profile)) {
        chargeDistance += record.odometer - lastCharge.odometer;
        chargeKwh += pendingKwh + record.kwh;
      }
      lastCharge = record;
      pendingKwh = 0;
      continue;
    }
    liters += record.liters ?? 0;
    if (!record.liters) missingLiters = true;
    // 未加滿：只把公升數累積到這一段，自己不算油耗。
    if (!record.full) continue;
    if (!missingLiters && anchor && record.odometer > anchor.odometer && liters > 0 &&
      (record.odometer - anchor.odometer) / liters <= limit) {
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
    fullIntervals, fuelSegments: segments,
  };
}

export function nextFuel(logs: readonly EnergyLog[], odometer: number, tankLiters?: number, now = new Date(), profile: EnergyProfile = {}) {
  const rows = chronological(logs.filter(row => !row.deletedAt && !row.odometerMissing && !automaticSwap(row) && recordTime(row.at) <= now.getTime()));
  const lastReset = rows.reduce((last, row, i) => i > 0 && row.odometer < rows[i - 1].odometer ? i : last, 0);
  const segment = rows.slice(Math.max(0, lastReset));
  const stats = energyStats(segment, profile);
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
 * 每筆加油／充電距上一次同類補給的里程，並判斷中間是否可能漏記。
 * 加滿：加進去的公升數一定 ≥ 這段消耗的油，所以「里程 ÷ 公升數」超過合理上限就是漏記。
 * 未加滿：有油箱容量時，以「油箱容量 × 上限」當作一箱油最多能跑的里程來判斷。
 * 充電／換電：有電池容量時，以「電池容量 × 電耗上限」當作一顆滿電最多能跑的里程來判斷。
 * 插電油電兩種能源互相補，單看其中一種無法判斷漏記，只顯示里程。
 */
export function sinceLastFill(logs: readonly EnergyLog[], profile: EnergyProfile = {}) {
  const limit = maxKmPerLiter(profile);
  const result = new Map<string, SinceLastFill>();
  for (const kind of ['fuel', 'charge'] as const) {
    const rows = chronological(logs.filter(row => !row.deletedAt && row.kind === kind && !row.odometerMissing && !automaticSwap(row)));
    rows.forEach((row, index) => {
      const previous = rows[index - 1];
      if (!previous || row.odometer < previous.odometer) return;
      const km = row.odometer - previous.odometer;
      const missed = kind === 'charge' ? chargeGap(km, profile)
        : row.full && row.liters ? km / row.liters > limit
          : profile.tankLiters ? km > profile.tankLiters * limit : false;
      result.set(row.id, { km, missed });
    });
  }
  return result;
}
