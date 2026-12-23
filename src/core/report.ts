import {
  costBreakdown, costCategoryMeta, costRecords, toRange,
  type CostCategoryKey, type CostRange,
} from './cost';
import {
  chronological, distanceInRange, energyStatsInRange, mileageRecords, type Dataset,
} from './energy';
import { maintenanceReminders } from './maintenance';
import { inPeriod, type PeriodRange } from './period';
import { addMonths, DAY, recordTime, taipei } from './time';
import {
  actions, dueTypes, expenseTypes,
  type Coverage, type Expense, type Powertrain, type Settings, type Vehicle, type VehicleType,
} from '../data/model';

export interface BuildReportInput {
  vehicle: Vehicle;
  data: Dataset;
  include: Settings['include'];
  period: number | CostRange | undefined;
  today: string;
  settings?: Pick<Settings, 'oilKm' | 'reminderDays'>;
  odometer?: number;
}

export type ReportGroupKey = 'service' | 'energy' | 'dues' | 'other';

export interface ReportCostGroup {
  key: ReportGroupKey;
  label: string;
  color: string;
  amount: number;
  count: number;
  pct: number;
  prevAmount?: number;
  diffPct?: number;
}

export interface ReportMonthlyEntry {
  key: string;
  label: string;
  categories: Record<CostCategoryKey, number>;
  total: number;
}

export interface ReportEnergyPoint {
  label: string;
  value: number | undefined;
}

export interface ReportFuelStats {
  kmPerLiter: number | undefined;
  liters: number;
  count: number;
  amount: number;
  avgPrice: number | undefined;
  perKm: number | undefined;
  monthly: ReportEnergyPoint[];
}

export interface ReportChargeStats {
  kmPerKwh: number | undefined;
  kwh: number;
  count: number;
  amount: number;
  avgPrice: number | undefined;
  perKm: number | undefined;
  monthly: ReportEnergyPoint[];
}

export interface ReportServiceItem {
  system: string;
  item: string;
  action: string;
  actionKey: keyof typeof actions;
}

export interface ReportServiceRow {
  at: string;
  odometer: number;
  title: string;
  shop: string;
  amount: number;
  note: string;
  items?: ReportServiceItem[];
}

export interface ReportDueRow {
  kind: string;
  paidOn: string;
  insurer: string;
  policyNo: string;
  coverages: string;
  note: string;
  amount: number;
}

export interface ReportExpenseSummary {
  kind: string;
  kindKey: Expense['kind'];
  count: number;
  amount: number;
  included: boolean;
}

export interface ReportData {
  header: {
    vehicleName: string;
    plate: string;
    type: VehicleType;
    powertrain: Powertrain;
    displacementCc?: number;
    manufactureMonth?: string;
    firstRegisteredOn?: string;
    warrantyEndsOn?: string;
    warrantyEndsKm?: number;
    batteryWarrantyEndsOn?: string;
    batteryWarrantyEndsKm?: number;
    recallNote?: string;
    start: string;
    end: string;
    today: string;
    periodLabel: string;
    isYear: boolean;
    year?: number;
    startOdometer?: number;
    endOdometer?: number;
    counts: {
      energy: number;
      services: number;
      dues: number;
      expenses: number;
      total: number;
    };
  };
  cost: {
    categories: Record<CostCategoryKey, { amount: number; count: number }>;
    total: number;
    fixedTotal: number;
    variableTotal: number;
    distance: number;
    perKm: number | undefined;
    months: number;
    perMonth: number;
    previous?: {
      year: number;
      total: number;
      distance: number;
      perKm: number | undefined;
      categories: Record<CostCategoryKey, { amount: number; count: number }>;
    };
  };
  monthly: ReportMonthlyEntry[];
  monthlyGranularity: 'month' | 'year';
  energy: {
    km: number;
    totalAmount: number;
    perKm: number | undefined;
    fuel?: ReportFuelStats;
    charge?: ReportChargeStats;
  };
  services: ReportServiceRow[];
  upcoming: string[];
  dues: ReportDueRow[];
  expenses: ReportExpenseSummary[];
}

/** 報告成本四分組固定設定與色盲友善配色。 */
export const REPORT_COST_GROUPS: readonly {
  key: ReportGroupKey;
  label: string;
  color: string;
  sources: readonly CostCategoryKey[];
}[] = [
  { key: 'service', label: '保養維修', color: '#2563eb', sources: ['service'] },
  { key: 'energy', label: '加油／充電', color: '#0ea5a4', sources: ['energy'] },
  { key: 'dues', label: '稅金與保險', color: '#d97706', sources: ['dues'] },
  { key: 'other', label: '停車與其他', color: '#ec4899', sources: ['monthlyParking', 'loanInterest', 'tollParking', 'other'] },
];

/** 將細項成本分類合併為報告四組，並計算占比與年度比較差幅。 */
export function reportCostGroups(
  categories: Record<CostCategoryKey, { amount: number; count: number }>,
  total: number,
  previousCategories?: Record<CostCategoryKey, { amount: number; count: number }>,
): ReportCostGroup[] {
  return REPORT_COST_GROUPS.map(group => {
    const amount = group.sources.reduce((sum, key) => sum + categories[key].amount, 0);
    const count = group.sources.reduce((sum, key) => sum + categories[key].count, 0);
    const pct = total > 0 ? Math.round((amount / total) * 1000) / 10 : 0;
    const prevAmount = previousCategories
      ? group.sources.reduce((sum, key) => sum + previousCategories[key].amount, 0)
      : undefined;
    const diffPct = prevAmount !== undefined && prevAmount > 0
      ? ((amount - prevAmount) / prevAmount) * 100
      : undefined;
    return { key: group.key, label: group.label, color: group.color, amount, count, pct, prevAmount, diffPct };
  });
}

function dayOf(at: string): string {
  const timestamp = recordTime(at);
  return Number.isFinite(timestamp) ? taipei(new Date(timestamp)).slice(0, 10) : at.slice(0, 10);
}

function earliestRecordDate(data: Dataset, fallback: string): string {
  const dates: string[] = [];
  for (const r of data.energy_logs) if (!r.deletedAt && r.at) dates.push(dayOf(r.at));
  for (const r of data.services) if (!r.deletedAt && r.at) dates.push(dayOf(r.at));
  for (const r of data.adv_checks) if (!r.deletedAt && r.at) dates.push(dayOf(r.at));
  for (const r of data.dues) if (!r.deletedAt && r.paidOn) dates.push(dayOf(r.paidOn));
  for (const r of data.expenses) if (!r.deletedAt && r.at) dates.push(dayOf(r.at));
  for (const r of data.notes) if (!r.deletedAt && r.at) dates.push(dayOf(r.at));
  for (const r of data.note_entries) if (!r.deletedAt && r.inCost && r.at) dates.push(dayOf(r.at));
  return dates.length ? dates.sort()[0] : fallback;
}

function lastDayOfMonth(month: string): string {
  const days = new Date(Date.UTC(+month.slice(0, 4), +month.slice(5, 7), 0)).getUTCDate();
  return `${month}-${String(days).padStart(2, '0')}`;
}

function formatCoverages(coverages?: readonly Coverage[]): string {
  if (!coverages?.length) return '';
  return coverages
    .map(item => [item.item, item.limit].filter(Boolean).join(' '))
    .filter(Boolean)
    .join('、');
}

function calcMonths(start: string, end: string): number {
  const from = recordTime(start);
  const to = recordTime(end);
  if (!Number.isFinite(from) || !Number.isFinite(to) || to < from) return 1;
  const days = (to - from) / DAY + 1;
  return Math.max(1, Math.round(days / (365.25 / 12) * 10) / 10);
}

/** 根據車輛、資料集與選擇期間產生養車報告純資料物件。 */
export function buildReport(input: BuildReportInput): ReportData {
  const { vehicle, data, include, period, settings } = input;
  const todayDay = input.today.slice(0, 10);
  const range = toRange(period);

  // 決定報告起迄日：
  // - 年度模式：選今年時結束日截到 today（歷史年度維持 12-31）
  // - 自訂區間：結束日若晚於 today 也截到 today
  // - 全部累計：start 取購車日（未填則取最早紀錄日），end 取 today
  const start = range
    ? range.start.slice(0, 10)
    : (vehicle.purchasedOn?.trim().slice(0, 10) || earliestRecordDate(data, vehicle.createdAt.slice(0, 10) || todayDay));
  const rawEnd = range ? range.end.slice(0, 10) : todayDay;
  const end = rawEnd > todayDay ? todayDay : rawEnd;
  const periodLabel = typeof period === 'number'
    ? `${period} 年度`
    : range
      ? `${start.replaceAll('-', '/')}–${end.replaceAll('-', '/')}`
      : '全部累計';

  const periodCheckRange: PeriodRange = { start, end, label: periodLabel };

  // 里程與期初／期末里程
  const mileage = mileageRecords(data, vehicle);
  const inRangeMileage = mileage.filter(row => inPeriod(row.at, periodCheckRange));
  const startOdometer = inRangeMileage[0]?.odometer;
  const endOdometer = inRangeMileage.at(-1)?.odometer;

  // 成本總覽與去年同期比較（年度模式仍用完整年度 costBreakdown(year)，自訂區間則依截斷後區間）
  const costPeriod: number | CostRange | undefined = typeof period === 'number'
    ? period
    : range
      ? { start, end }
      : undefined;
  const breakdown = costBreakdown(data, include, costPeriod);
  const rideDistance = distanceInRange(mileage, range ? start : undefined, range ? end : undefined);
  const perKm = rideDistance > 0 ? breakdown.total / rideDistance : undefined;
  const months = calcMonths(start, end);
  const perMonth = Math.round(breakdown.total / months);

  let previous: ReportData['cost']['previous'];
  if (typeof period === 'number') {
    const prevYear = period - 1;
    const prevMonths = new Set(
      costRecords(data, include, prevYear)
        .filter(item => item.included)
        .map(item => item.at.slice(0, 7)),
    );
    // 前一年成本紀錄須分布在至少 6 個不同月份才進行比較，避免資料不全時出現極端百分比。
    if (prevMonths.size >= 6) {
      const prevRange = toRange(prevYear)!;
      const prevBreakdown = costBreakdown(data, include, prevYear);
      const prevDistance = distanceInRange(mileage, prevRange.start, prevRange.end);
      previous = {
        year: prevYear,
        total: prevBreakdown.total,
        distance: prevDistance,
        perKm: prevDistance > 0 ? prevBreakdown.total / prevDistance : undefined,
        categories: prevBreakdown.categories,
      };
    }
  }

  // 每月（或超過 24 個月時改為每年）各分類金額
  // 年度模式涵蓋該年 12 個月、全部累計涵蓋跨期攤提月份，確保加總與 cost.total 一致。
  const breakdownMonths = Object.keys(breakdown.monthly).sort();
  const bucketRangeStart = !range && breakdownMonths[0] && `${breakdownMonths[0]}-01` < start
    ? `${breakdownMonths[0]}-01`
    : start;
  const lastBreakdownMonth = breakdownMonths.at(-1);
  const bucketRangeEnd = typeof period === 'number'
    ? range!.end.slice(0, 10)
    : !range && lastBreakdownMonth && lastDayOfMonth(lastBreakdownMonth) > end
      ? lastDayOfMonth(lastBreakdownMonth)
      : (!range ? lastDayOfMonth(end.slice(0, 7)) : end);

  const monthKeys: string[] = [];
  if (bucketRangeStart <= bucketRangeEnd) {
    for (let m = bucketRangeStart.slice(0, 7); m <= bucketRangeEnd.slice(0, 7) && monthKeys.length < 120; m = addMonths(m + '-01', 1).slice(0, 7)) {
      monthKeys.push(m);
    }
  }
  const categoryKeys = Object.keys(costCategoryMeta) as CostCategoryKey[];
  const useYearlyBuckets = monthKeys.length > 24;
  const buckets: { key: string; label: string; start: string; end: string }[] = [];

  if (useYearlyBuckets) {
    const startYear = Number(bucketRangeStart.slice(0, 4));
    const endYear = Number(bucketRangeEnd.slice(0, 4));
    for (let y = startYear; y <= endYear; y++) {
      const yStart = `${y}-01-01`;
      const yEnd = `${y}-12-31`;
      buckets.push({
        key: String(y),
        label: `${y}年`,
        start: yStart < bucketRangeStart ? bucketRangeStart : yStart,
        end: yEnd > bucketRangeEnd ? bucketRangeEnd : yEnd,
      });
    }
  } else {
    const singleYear = monthKeys.length > 0 && monthKeys[0].slice(0, 4) === monthKeys.at(-1)!.slice(0, 4);
    for (const m of monthKeys) {
      const mStart = `${m}-01`;
      const mEnd = lastDayOfMonth(m);
      buckets.push({
        key: m,
        label: singleYear ? `${Number(m.slice(5))}月` : `${m.slice(0, 4)}/${m.slice(5)}`,
        start: mStart < bucketRangeStart ? bucketRangeStart : mStart,
        end: mEnd > bucketRangeEnd ? bucketRangeEnd : mEnd,
      });
    }
  }

  const monthly: ReportMonthlyEntry[] = buckets.map(bucket => {
    const bd = costBreakdown(data, include, { start: bucket.start, end: bucket.end });
    const cats = Object.fromEntries(
      categoryKeys.map(k => [k, bd.categories[k].amount]),
    ) as Record<CostCategoryKey, number>;
    return { key: bucket.key, label: bucket.label, categories: cats, total: bd.total };
  });

  // 能源統計（依動力類型區分油車／電車／插電油電）
  const activeLogs = data.energy_logs.filter(log =>
    !log.deletedAt && (!vehicle.meterResetAt || recordTime(log.at) >= recordTime(vehicle.meterResetAt)),
  );
  const energyRange: PeriodRange = period === undefined
    ? { start: undefined, end: undefined, label: periodLabel }
    : periodCheckRange;
  const energyStats = energyStatsInRange(activeLogs, energyRange);
  const periodEnergyLogs = activeLogs.filter(row => inPeriod(row.at, periodCheckRange));

  const bucketEnergyStats = buckets.map(bucket => ({
    label: bucket.label,
    stats: energyStatsInRange(activeLogs, { start: bucket.start, end: bucket.end, label: bucket.label }),
  }));

  let fuel: ReportFuelStats | undefined;
  if (vehicle.powertrain !== 'ev') {
    const fuelLogs = periodEnergyLogs.filter(row => row.kind === 'fuel');
    const liters = fuelLogs.reduce((sum, row) => sum + (row.liters ?? 0), 0);
    const amount = fuelLogs.reduce((sum, row) => sum + (row.amountMissing ? 0 : row.amount), 0);
    const priced = fuelLogs.filter(row => !row.amountMissing && (row.liters ?? 0) > 0);
    const pricedLiters = priced.reduce((sum, row) => sum + (row.liters ?? 0), 0);
    const pricedAmount = priced.reduce((sum, row) => sum + row.amount, 0);
    fuel = {
      kmPerLiter: energyStats.kmPerLiter,
      liters,
      count: fuelLogs.length,
      amount,
      avgPrice: pricedLiters > 0 ? pricedAmount / pricedLiters : undefined,
      perKm: vehicle.powertrain === 'phev'
        ? (energyStats.km > 0 && fuelLogs.length > 0 ? amount / energyStats.km : undefined)
        : energyStats.perKm,
      monthly: bucketEnergyStats.map(b => ({ label: b.label, value: b.stats.kmPerLiter })),
    };
  }

  let charge: ReportChargeStats | undefined;
  if (vehicle.powertrain !== 'gas') {
    const chargeLogs = periodEnergyLogs.filter(row => row.kind === 'charge');
    const kwh = chargeLogs.reduce((sum, row) => sum + (row.kwh ?? 0), 0);
    const amount = chargeLogs.reduce((sum, row) => sum + (row.amountMissing ? 0 : row.amount), 0);
    const priced = chargeLogs.filter(row => !row.amountMissing && (row.kwh ?? 0) > 0);
    const pricedKwh = priced.reduce((sum, row) => sum + (row.kwh ?? 0), 0);
    const pricedAmount = priced.reduce((sum, row) => sum + row.amount, 0);
    charge = {
      kmPerKwh: energyStats.kmPerKwh,
      kwh,
      count: chargeLogs.length,
      amount,
      avgPrice: pricedKwh > 0 ? pricedAmount / pricedKwh : undefined,
      perKm: vehicle.powertrain === 'phev'
        ? (energyStats.km > 0 && chargeLogs.length > 0 ? amount / energyStats.km : undefined)
        : energyStats.perKm,
      monthly: bucketEnergyStats.map(b => ({ label: b.label, value: b.stats.kmPerKwh })),
    };
  }

  // 保養維修與進階保養明細
  const activeServices = data.services.filter(row => !row.deletedAt);
  const activeChecks = data.adv_checks.filter(row => !row.deletedAt);
  const activeItems = data.adv_items.filter(row => !row.deletedAt);
  const itemsByCheck = new Map<string, ReportServiceItem[]>();
  for (const item of activeItems) {
    const list = itemsByCheck.get(item.checkId) ?? [];
    list.push({
      system: item.system,
      item: item.item,
      action: actions[item.action] ?? item.action,
      actionKey: item.action,
    });
    itemsByCheck.set(item.checkId, list);
  }

  const combinedServices = chronological([
    ...activeServices.filter(row => inPeriod(row.at, periodCheckRange)).map(row => ({ row, isCheck: false })),
    ...activeChecks.filter(row => inPeriod(row.at, periodCheckRange)).map(row => ({ row, isCheck: true })),
  ].map(entry => ({ ...entry, at: entry.row.at })));

  // 計入成本的車況筆記金額也算在保養維修，要列進明細，合計才對得上
  const noteRows: ReportServiceRow[] = costRecords(data, include, period)
    .filter(item => item.source === 'note' && item.included)
    .map(item => ({
      at: item.at,
      odometer: data.notes.find(note => note.id === item.noteId)!.odometer,
      title: item.title,
      shop: '',
      amount: item.periodAmount,
      note: item.note,
    }));

  const services: ReportServiceRow[] = chronological([...combinedServices.map(({ row, isCheck }) => ({
    at: dayOf(row.at),
    odometer: row.odometer,
    title: row.title || (isCheck ? '進階保養' : '保養維修'),
    shop: row.shop,
    amount: row.amount,
    note: row.note,
    ...(isCheck ? { items: itemsByCheck.get(row.id) ?? [] } : {}),
  })), ...noteRows]);

  // 接下來要做（最多 6 條）
  const currentOdometer = input.odometer ?? mileage.at(-1)?.odometer ?? vehicle.odometer;
  const upcoming = maintenanceReminders(
    vehicle,
    activeServices,
    activeLogs,
    todayDay,
    currentOdometer,
    settings,
    activeChecks,
    activeItems,
  ).reminders.slice(0, 6);

  // 已繳規費／保險／驗車
  const dues: ReportDueRow[] = data.dues
    .filter(row => !row.deletedAt && !!row.paidOn && inPeriod(row.paidOn, periodCheckRange))
    .sort((a, b) => a.paidOn!.localeCompare(b.paidOn!))
    .map(row => ({
      kind: dueTypes[row.kind] ?? row.kind,
      paidOn: dayOf(row.paidOn!),
      insurer: row.insurer ?? '',
      policyNo: row.policyNo ?? '',
      coverages: formatCoverages(row.coverages),
      note: row.note ?? '',
      amount: row.amount ?? 0,
    }));

  // 其他支出（依 expenseTypes 彙總，保留是否計入成本狀態）
  const expenseRecords = costRecords(data, include, period).filter(item => item.source === 'expense');
  const expenseMap = new Map<Expense['kind'], { count: number; amount: number; included: boolean }>();
  for (const item of expenseRecords) {
    const kindKey = item.rawExpense?.kind ?? 'other';
    const current = expenseMap.get(kindKey) ?? { count: 0, amount: 0, included: item.included };
    current.count += 1;
    current.amount += item.periodAmount;
    expenseMap.set(kindKey, current);
  }
  const expenses: ReportExpenseSummary[] = (Object.keys(expenseTypes) as Expense['kind'][])
    .filter(kindKey => expenseMap.has(kindKey))
    .map(kindKey => {
      const row = expenseMap.get(kindKey)!;
      return {
        kind: expenseTypes[kindKey],
        kindKey,
        count: row.count,
        amount: row.amount,
        included: row.included,
      };
    });

  const energyCount = periodEnergyLogs.length;
  const expenseCount = expenseRecords.length;

  return {
    header: {
      vehicleName: vehicle.name,
      plate: vehicle.plate,
      type: vehicle.type,
      powertrain: vehicle.powertrain,
      displacementCc: vehicle.displacementCc,
      manufactureMonth: vehicle.manufactureMonth,
      firstRegisteredOn: vehicle.firstRegisteredOn,
      warrantyEndsOn: vehicle.warrantyEndsOn,
      warrantyEndsKm: vehicle.warrantyEndsKm,
      batteryWarrantyEndsOn: vehicle.batteryWarrantyEndsOn,
      batteryWarrantyEndsKm: vehicle.batteryWarrantyEndsKm,
      recallNote: vehicle.recallNote,
      start,
      end,
      today: todayDay,
      periodLabel,
      isYear: typeof period === 'number',
      year: typeof period === 'number' ? period : undefined,
      startOdometer,
      endOdometer,
      counts: {
        energy: energyCount,
        services: services.length,
        dues: dues.length,
        expenses: expenseCount,
        total: energyCount + services.length + dues.length + expenseCount,
      },
    },
    cost: {
      categories: breakdown.categories,
      total: breakdown.total,
      fixedTotal: breakdown.fixedTotal,
      variableTotal: breakdown.variableTotal,
      distance: rideDistance,
      perKm,
      months,
      perMonth,
      previous,
    },
    monthly,
    monthlyGranularity: useYearlyBuckets ? 'year' : 'month',
    energy: {
      km: energyStats.km,
      totalAmount: energyStats.cost,
      perKm: energyStats.perKm,
      fuel,
      charge,
    },
    services,
    upcoming,
    dues,
    expenses,
  };
}
