import type { Row } from '../data/model';

export function mergeRows<T extends Row>(local: readonly T[], incoming: readonly T[]): T[] {
  const rows = new Map(local.map(row => [row.id, row]));
  for (const row of incoming) {
    const prior = rows.get(row.id);
    const stamp = Date.parse(row.updatedAt);
    const previousStamp = prior ? Date.parse(prior.updatedAt) : -Infinity;
    if (stamp > previousStamp || (stamp === previousStamp && row.deletedAt && !prior?.deletedAt)) {
      rows.set(row.id, row);
    }
  }
  return [...rows.values()];
}
