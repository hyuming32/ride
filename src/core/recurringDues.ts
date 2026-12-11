import type { Due, DueSeries, Row } from '../data/model';
import { spreadMonths } from './cost';
import { addMonths } from './time';

export function seriesDueOn(series: DueSeries, year: number): string {
  return addMonths(year + '-' + series.monthDay, 0);
}

export function seriesRowId(seriesId: string, year: number): string {
  return `${seriesId}-${year}`;
}

const optionalFields = ['paidOn', 'months', 'startMonth', 'note', 'startsOn'] as const;
const fields = ['kind', 'amount', 'dueOn', 'seriesId', 'estimated', ...optionalFields] as const;

export function planSeries(
  series: readonly DueSeries[], existing: readonly Due[], vehicleId: string, today: string,
  make: { newRow: (vehicleId: string, id: string) => Row; touch: <T extends Row>(row: T) => T },
): Due[] {
  const byId = new Map(existing.map(row => [row.id, row]));
  const currentYear = Number(today.slice(0, 4));
  const writes: Due[] = [];
  for (const item of series) {
    const lastYear = Math.min(currentYear, item.untilYear ?? currentYear);
    const months = spreadMonths(item);
    for (let year = item.fromYear; year <= lastYear; year++) {
      const id = seriesRowId(item.id, year);
      const row = byId.get(id);
      if (row && (row.deletedAt || row.estimated !== true)) continue;

      const dueOn = seriesDueOn(item, year);
      const desired = {
        kind: item.kind, amount: item.amount, dueOn, seriesId: item.id, estimated: true,
        ...(dueOn <= today && { paidOn: dueOn }),
        ...(months > 1 && { months, startMonth: dueOn.slice(0, 7) }),
        ...(item.note && { note: item.note }),
        ...((item.kind === 'insurance' || item.kind === 'voluntary') && { startsOn: addMonths(dueOn, -12) }),
      };
      if (!row) {
        writes.push({ ...make.newRow(vehicleId, id), ...desired });
      } else if (fields.some(key => row[key] !== desired[key] || (key in row) !== (key in desired))) {
        const updated = { ...make.touch(row), ...desired };
        for (const key of optionalFields) {
          if (!(key in desired)) delete updated[key];
        }
        writes.push(updated);
      }
    }
  }
  return writes;
}

export function stopSeriesRows(seriesId: string, existing: readonly Due[], today: string): string[] {
  return existing.filter(row => row.seriesId === seriesId && row.estimated === true &&
    !row.deletedAt && !row.paidOn && row.dueOn > today).map(row => row.id);
}
