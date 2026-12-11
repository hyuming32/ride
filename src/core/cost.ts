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

export function costs(data: Bundle, include: Record<Expense['kind'], boolean>, year?: number) {
  const entries = [
    ...(data.energy_logs ?? []).filter(row => !row.deletedAt).map(row => ({ at: row.at, value: row.amount, group: 'energy' as const })),
    ...[...(data.services ?? []), ...(data.adv_checks ?? [])].filter(row => !row.deletedAt).map(row => ({ at: row.at, value: row.amount, group: 'service' as const })),
    ...(data.dues ?? []).flatMap(row => !row.deletedAt && row.paidOn
      ? expenseShares({ ...row, amount: row.amount ?? 0, at: row.paidOn, startMonth: spreadMonths(row) > 1 ? row.startMonth : undefined })
        .map(share => ({ at: share.month, value: share.value, group: 'dues' as const }))
      : []),
    ...(data.expenses ?? []).filter(row => !row.deletedAt && include[row.kind]).flatMap(row =>
      expenseShares(row).map(share => ({ at: share.month, value: share.value, group: 'extra' as const }))),
  ];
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
