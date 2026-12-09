import { addMonths, DAY, recordTime, taipei } from './time';

export const periods = {
  month: '本月', quarter: '本季', half: '近半年', year: '今年', years: '選年份', total: '累計',
} as const;

export type PeriodKind = keyof typeof periods;
export type PeriodRange = { start?: string; end?: string; label: string; years?: readonly number[] };

function dayBefore(day: string, days = 1) {
  return taipei(new Date(recordTime(day) - days * DAY)).slice(0, 10);
}

export function periodRange(kind: PeriodKind, today: string, years?: readonly number[]): PeriodRange {
  const year = Number(today.slice(0, 4));
  const january = today.slice(0, 4) + '-01-01';
  const month = today.slice(0, 7) + '-01';
  const label = periods[kind];
  switch (kind) {
    case 'month':
      return { start: month, end: dayBefore(addMonths(month, 1)), label };
    case 'quarter': {
      const start = addMonths(january, Math.floor((Number(today.slice(5, 7)) - 1) / 3) * 3);
      return { start, end: dayBefore(addMonths(start, 3)), label };
    }
    case 'half':
      return { start: dayBefore(today, 182), end: today, label };
    case 'year':
      return { start: january, end: year + '-12-31', label: year + ' 年' };
    case 'years': {
      const selected = [...new Set(years ?? [year - 1, year])].sort((a, b) => a - b);
      return {
        start: selected.length ? selected[0] + '-01-01' : undefined,
        end: selected.length ? selected.at(-1) + '-12-31' : undefined,
        label: selected.length === 1 ? selected[0] + ' 年' : selected.join(' + ') || label,
        years: selected,
      };
    }
    case 'total':
      return { start: undefined, end: undefined, label };
  }
}

export function inPeriod(at: string, range: PeriodRange): boolean {
  const timestamp = recordTime(at);
  if (!Number.isFinite(timestamp)) return false;
  const day = taipei(new Date(timestamp)).slice(0, 10);
  return (!range.start || day >= range.start) && (!range.end || day <= range.end) &&
    (!range.years || range.years.includes(Number(day.slice(0, 4))));
}
