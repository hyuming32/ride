import type { Bundle, Expense } from '../data/model';
import { addMonths } from './time';

export const maxSpreadMonths = 120;

export function spreadMonths(row: Pick<Expense, 'months'>): number {
  const months = Math.round(Number(row.months) || 1);
  return Math.min(maxSpreadMonths, Math.max(1, months));
}

/** Splits an expense evenly over its payment period. Whole yuan go to every month, the remainder to the first months, so the parts always add up to the amount. */
export function expenseShares(row: Pick<Expense, 'amount' | 'at' | 'months' | 'startMonth'>): { month: string; value: number }[] {
  const months = spreadMonths(row);
  const start = (/^\d{4}-\d{2}$/.test(row.startMonth ?? '') ? row.startMonth! : row.at.slice(0, 7)) + '-01';
  const base = Math.floor(row.amount / months);
  const rest = row.amount - base * months;
  const whole = Math.floor(rest);
  return Array.from({ length: months }, (_, index) => ({
    month: addMonths(start, index).slice(0, 7),
    value: base + (index < whole ? 1 : 0) + (index === 0 ? rest - whole : 0),
  }));
}

type Include = Partial<Record<Expense['kind'], boolean>>;
type CostGroup = 'energy'|'service'|'dues'|'extra';
interface CostEntry { at: string; value: number; group: CostGroup; kind: string; spread?: boolean }

function isIncluded(include: Include, kind: Expense['kind']): boolean {
  return include[kind] !== false;
}

/** 有填金額的車況筆記；所屬主題已刪除的不算。 */
function noteCosts(data: Bundle) {
  const topics = new Map((data.notes ?? []).filter(row => !row.deletedAt).map(row => [row.id, row]));
  return (data.note_entries ?? []).flatMap(row => {
    const topic = topics.get(row.noteId);
    return topic && !row.deletedAt && row.amount ? [{ entry: { ...row, amount: row.amount }, topic }] : [];
  });
}

function costEntries(data: Bundle, include: Include): CostEntry[] {
  const result: CostEntry[] = [];
  function add(group: CostGroup, kind: string, at: string, amount: number, row?: Pick<Expense,'months'|'startMonth'>) {
    if (!row || spreadMonths(row) === 1) {
      result.push({group,kind,at:at.slice(0,10),value:amount});
      return;
    }
    for (const part of expenseShares({...row,at,amount})) {
      result.push({group,kind,at:part.month+'-01',value:part.value,spread:true});
    }
  }
  for (const r of data.energy_logs ?? []) if (!r.deletedAt) add('energy',r.kind,r.at,r.amount);
  for (const r of data.services ?? []) if (!r.deletedAt) add('service','services',r.at,r.amount);
  for (const r of data.adv_checks ?? []) if (!r.deletedAt) add('service','advanced',r.at,r.amount);
  for (const { entry } of noteCosts(data)) if (entry.inCost) add('service','notes',entry.at,entry.amount);
  for (const r of data.dues ?? []) if (!r.deletedAt && r.paidOn) add('dues',r.kind,r.paidOn,r.amount ?? 0,r);
  for (const r of data.expenses ?? []) if (!r.deletedAt && isIncluded(include, r.kind)) add('extra',r.kind,r.at,r.amount,r);
  return result;
}

export interface CostRange { start: string; end: string }

/** Turns a year or a date range into an inclusive day range; undefined means all time. */
export function toRange(period?: number | CostRange): CostRange | undefined {
  if (period === undefined) return undefined;
  if (typeof period === 'number') return { start: period + '-01-01', end: period + '-12-31' };
  return period;
}

/** Part of one month's spread share that falls inside [start, end], prorated by day. */
function monthShareInRange(month: string, value: number, start: string, end: string): number {
  if (month < start.slice(0, 7) || month > end.slice(0, 7)) return 0;
  const days = new Date(Date.UTC(+month.slice(0, 4), +month.slice(5, 7), 0)).getUTCDate();
  const first = month === start.slice(0, 7) ? +start.slice(8, 10) : 1;
  const last = month === end.slice(0, 7) ? Math.min(days, +end.slice(8, 10)) : days;
  if (last < first) return 0;
  // Round cumulative shares so adjacent ranges sum to the full month.
  const cents = (day: number) => Math.round(value * 100 * day / days);
  return (cents(last) - cents(first - 1)) / 100;
}

function entryInRange(entry: CostEntry, range?: CostRange): number | undefined {
  if (!range) return entry.value;
  if (entry.spread) {
    const month = entry.at.slice(0, 7);
    if (month < range.start.slice(0, 7) || month > range.end.slice(0, 7)) return undefined;
    return monthShareInRange(month, entry.value, range.start, range.end);
  }
  return entry.at >= range.start && entry.at <= range.end ? entry.value : undefined;
}

export function costSummary(data: Bundle, include: Include, start='', end='9999-12-31') {
  const groups = { energy: 0, service: 0, dues: 0, extra: 0 };
  const details: Record<CostGroup,Record<string,number>> = {energy:{},service:{},dues:{},extra:{}};
  const years = new Set<string>();
  for (const row of costEntries(data,include)) {
    const {at,group,kind} = row;
    years.add(at.slice(0,4));
    if (at>end) continue;
    let value=row.value;
    if (row.spread) {
      const month=at.slice(0,7);
      if (month<start.slice(0,7)) continue;
      const days=new Date(Date.UTC(+at.slice(0,4),+at.slice(5,7),0)).getUTCDate();
      const first=month===start.slice(0,7) ? +start.slice(8) : 1;
      const last=month===end.slice(0,7) ? +end.slice(8) : days;
      // Round cumulative shares so adjacent ranges sum to the full month.
      const cents=(day:number)=>Math.round(row.value*100*day/days);
      value=(cents(last)-cents(first-1))/100;
    } else if (at<start) continue;
    groups[group]+=value;
    details[group][kind]=(details[group][kind]??0)+value;
  }
  const total=Object.values(groups).reduce((a,b)=>a+b,0);
  return {groups,details,total,years:[...years].sort().reverse()};
}

export function costs(data: Bundle, include: Include, year?: number) {
  const entries=costEntries(data,include);
  const groups = { energy: 0, service: 0, dues: 0, extra: 0 };
  const history: Record<number, number> = {};
  const monthly: Record<string, number> = {};
  for (const entry of entries) {
    const entryYear = Number(entry.at.slice(0, 4));
    const month = entry.at.slice(0, 7);
    history[entryYear] = (history[entryYear] ?? 0) + entry.value;
    monthly[month] = (monthly[month] ?? 0) + entry.value;
    if (year === undefined || year === entryYear) groups[entry.group] += entry.value;
  }
  return { groups, total: Object.values(groups).reduce((sum, value) => sum + value, 0), history, monthly };
}

export type CostCategoryKey = 'monthlyParking' | 'dues' | 'loanInterest' | 'energy' | 'service' | 'tollParking' | 'other';

export const costCategoryMeta: Record<CostCategoryKey, { label: string; nature: 'fixed' | 'variable'; color: string }> = {
  monthlyParking: { label: '月租車位', nature: 'fixed', color: '#d97706' },
  dues:           { label: '稅金與保險', nature: 'fixed', color: '#4964ce' },
  loanInterest:   { label: '車貸利息', nature: 'fixed', color: '#8b5cf6' },
  energy:         { label: '加油／充電', nature: 'variable', color: '#0ea5a4' },
  service:        { label: '保養維修', nature: 'variable', color: '#2563eb' },
  tollParking:    { label: '臨停與過路', nature: 'variable', color: '#ec4899' },
  other:          { label: '洗車與其他', nature: 'variable', color: '#64748b' },
};

export function toCostCategory(group: CostGroup, kind: string): CostCategoryKey {
  if (group === 'energy') return 'energy';
  if (group === 'service') return 'service';
  if (group === 'dues') return 'dues';
  if (kind === 'monthlyParking') return 'monthlyParking';
  if (kind === 'loanInterest') return 'loanInterest';
  if (kind === 'parking' || kind === 'etc') return 'tollParking';
  return 'other';
}

export interface CostBreakdown {
  categories: Record<CostCategoryKey, { amount: number; count: number }>;
  fixedTotal: number;
  variableTotal: number;
  total: number;
  monthly: Record<string, number>;
  yearly: Record<number, number>;
  years: number[];
}

export function costBreakdown(data: Bundle, include: Include, period?: number | CostRange): CostBreakdown {
  const range = toRange(period);
  const categories = Object.fromEntries(
    (Object.keys(costCategoryMeta) as CostCategoryKey[]).map(k => [k, { amount: 0, count: 0 }])
  ) as Record<CostCategoryKey, { amount: number; count: number }>;
  const monthly: Record<string, number> = {};
  const yearly: Record<number, number> = {};
  const yearSet = new Set<number>();

  for (const entry of costEntries(data, include)) {
    const entryYear = Number(entry.at.slice(0, 4));
    if (!Number.isFinite(entryYear)) continue;
    yearSet.add(entryYear);
    yearly[entryYear] = (yearly[entryYear] ?? 0) + entry.value;
    const month = entry.at.slice(0, 7);
    monthly[month] = (monthly[month] ?? 0) + entry.value;
    const value = entryInRange(entry, range);
    if (value !== undefined) {
      const cat = toCostCategory(entry.group, entry.kind);
      categories[cat].amount += value;
      categories[cat].count += 1;
    }
  }

  // 自訂區間會把攤提支出依天數拆分，顯示時取整數元。
  if (range) for (const key of Object.keys(categories) as CostCategoryKey[]) categories[key].amount = Math.round(categories[key].amount);

  let fixedTotal = 0;
  let variableTotal = 0;
  for (const key of Object.keys(costCategoryMeta) as CostCategoryKey[]) {
    if (costCategoryMeta[key].nature === 'fixed') fixedTotal += categories[key].amount;
    else variableTotal += categories[key].amount;
  }

  return {
    categories,
    fixedTotal,
    variableTotal,
    total: fixedTotal + variableTotal,
    monthly,
    yearly,
    years: [...yearSet].sort((a, b) => a - b),
  };
}

export interface CostRecordItem {
  id: string;
  source: 'energy' | 'service' | 'adv_check' | 'note' | 'due' | 'expense';
  category: CostCategoryKey;
  at: string;
  title: string;
  note: string;
  amount: number;
  periodAmount: number;
  spread?: number;
  included: boolean;
  rawExpense?: Expense;
  noteId?: string;
}

const dueNames: Record<string, string> = {
  license: '牌照稅', road: '公路使用養護安全管理費', insurance: '強制險',
  voluntary: '任意車險', inspection: '定期驗車', emission: '排氣檢驗', other: '其他規費',
};
const expNames: Record<string, string> = {
  monthlyParking: '月租車位', loanInterest: '車貸利息', parking: '臨停', etc: 'ETC', fine: '罰單', other: '自訂項目',
};

function amountInRange(row: Pick<Expense, 'amount' | 'at' | 'months' | 'startMonth'>, range?: CostRange): number | undefined {
  if (spreadMonths(row) === 1) {
    const at = row.at.slice(0, 10);
    if (range && (at < range.start || at > range.end)) return undefined;
    return row.amount;
  }
  const shares = expenseShares(row);
  if (!range) return shares.reduce((s, p) => s + p.value, 0);
  const matching = shares.filter(p => p.month >= range.start.slice(0, 7) && p.month <= range.end.slice(0, 7));
  if (!matching.length) return undefined;
  return Math.round(matching.reduce((s, p) => s + monthShareInRange(p.month, p.value, range.start, range.end), 0));
}

const inRange = (at: string, range?: CostRange) => !range || (at.slice(0, 10) >= range.start && at.slice(0, 10) <= range.end);

export function costRecords(data: Bundle, include: Include, period?: number | CostRange): CostRecordItem[] {
  const range = toRange(period);
  const items: CostRecordItem[] = [];

  for (const r of data.energy_logs ?? []) {
    if (r.deletedAt) continue;
    if (!inRange(r.at, range)) continue;
    items.push({
      id: 'energy:' + r.id, source: 'energy', category: 'energy', at: r.at.slice(0, 10),
      title: r.kind === 'charge' ? '充電' : '加油',
      note: [r.place, r.note].filter(Boolean).join('・'),
      amount: r.amount, periodAmount: r.amount, included: true,
    });
  }

  for (const r of data.services ?? []) {
    if (r.deletedAt) continue;
    if (!inRange(r.at, range)) continue;
    items.push({
      id: 'service:' + r.id, source: 'service', category: 'service', at: r.at.slice(0, 10),
      title: r.title || '保養維修',
      note: [r.shop, r.note].filter(Boolean).join('・'),
      amount: r.amount, periodAmount: r.amount, included: true,
    });
  }

  for (const r of data.adv_checks ?? []) {
    if (r.deletedAt) continue;
    if (!inRange(r.at, range)) continue;
    items.push({
      id: 'adv:' + r.id, source: 'adv_check', category: 'service', at: r.at.slice(0, 10),
      title: r.title || '進階保養',
      note: [r.shop, r.note].filter(Boolean).join('・'),
      amount: r.amount, periodAmount: r.amount, included: true,
    });
  }

  for (const { entry: r, topic } of noteCosts(data)) {
    if (!inRange(r.at, range)) continue;
    items.push({
      id: 'note:' + r.id, source: 'note', category: 'service', at: r.at.slice(0, 10),
      title: topic.title, note: r.content,
      amount: r.amount, periodAmount: r.amount, included: !!r.inCost, noteId: topic.id,
    });
  }

  for (const r of data.dues ?? []) {
    if (r.deletedAt || !r.paidOn) continue;
    const amt = r.amount ?? 0;
    const periodAmt = amountInRange({ amount: amt, at: r.paidOn, months: r.months, startMonth: r.startMonth }, range);
    if (periodAmt === undefined) continue;
    const sp = spreadMonths(r);
    items.push({
      id: 'due:' + r.id, source: 'due', category: 'dues', at: r.paidOn.slice(0, 10),
      title: dueNames[r.kind] ?? r.kind,
      note: [r.insurer, r.note].filter(Boolean).join('・'),
      amount: amt, periodAmount: periodAmt, spread: sp > 1 ? sp : undefined, included: true,
    });
  }

  for (const r of data.expenses ?? []) {
    if (r.deletedAt) continue;
    const periodAmt = amountInRange(r, range);
    if (periodAmt === undefined) continue;
    const sp = spreadMonths(r);
    items.push({
      id: 'expense:' + r.id, source: 'expense', category: toCostCategory('extra', r.kind), at: r.at.slice(0, 10),
      title: r.title || expNames[r.kind] || r.kind,
      note: r.note,
      amount: r.amount, periodAmount: periodAmt, spread: sp > 1 ? sp : undefined,
      included: isIncluded(include, r.kind), rawExpense: r,
    });
  }

  return items.sort((a, b) => b.at.localeCompare(a.at));
}
