import type { Bundle, Expense } from '../data/model';

export function costs(data: Bundle, include: Record<Expense['kind'], boolean>, year?: number) {
  const entries = [
    ...(data.energy_logs ?? []).filter(row => !row.deletedAt).map(row => ({ at: row.at, value: row.amount, group: 'energy' as const })),
    ...[...(data.services ?? []), ...(data.adv_checks ?? [])].filter(row => !row.deletedAt).map(row => ({ at: row.at, value: row.amount, group: 'service' as const })),
    ...(data.dues ?? []).flatMap(row => !row.deletedAt && row.paidOn ? [{ at: row.paidOn, value: row.amount ?? 0, group: 'dues' as const }] : []),
    ...(data.expenses ?? []).filter(row => !row.deletedAt && include[row.kind]).map(row => ({ at: row.at, value: row.amount, group: 'extra' as const })),
  ];
  const groups = { energy: 0, service: 0, dues: 0, extra: 0 };
  const history: Record<number, number> = {};
  for (const entry of entries) {
    const entryYear = Number(entry.at.slice(0, 4));
    history[entryYear] = (history[entryYear] ?? 0) + entry.value;
    if (year === undefined || year === entryYear) groups[entry.group] += entry.value;
  }
  return { groups, total: Object.values(groups).reduce((sum, value) => sum + value, 0), history };
}
