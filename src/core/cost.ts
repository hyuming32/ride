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

type Include = Record<Expense['kind'], boolean>;
type CostGroup = 'energy'|'service'|'dues'|'extra';
interface CostEntry { at: string; value: number; group: CostGroup; kind: string; spread?: boolean }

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
  for (const r of data.dues ?? []) if (!r.deletedAt && r.paidOn) add('dues',r.kind,r.paidOn,r.amount ?? 0,r);
  for (const r of data.expenses ?? []) if (!r.deletedAt && include[r.kind]) add('extra',r.kind,r.at,r.amount,r);
  return result;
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
