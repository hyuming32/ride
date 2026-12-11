import type { EnergyLog, Row, Vehicle } from '../data/model';
import { readCsv } from './csv';
import { DAY, recordTime, taipei, today } from './time';
import { readXlsx } from './xlsx';

export type ImportCell = string | number;
export type ImportTable = readonly (readonly ImportCell[])[];
export type DuplicateChoice = 'skip' | 'overwrite';
export const exampleNote = '範例，可刪除';

export interface ImportRow {
  line: number;
  date: string | undefined;
  odometer: number | undefined;
  errors: string[];
  warnings: string[];
  duplicateOf?: string;
  overwriteErrors?: string[];
  year?: number;
  time?: string;
  entered?: Readonly<Record<string, ImportCell>>;
}

function calendarDate(year: number, month: string, day: string): string | undefined {
  const date = [String(year).padStart(4, '0'), month.padStart(2, '0'), day.padStart(2, '0')].join('-');
  const time = Date.parse(date + 'T00:00:00Z');
  if (Number.isFinite(time) && new Date(time).toISOString().slice(0, 10) === date) return date;
}

function monthDay(value: string) {
  const separated = /^(\d{1,2})[/.-](\d{1,2})$/.exec(value);
  if (separated) return [separated[1], separated[2]];
  return /^(\d{1,2})(\d{2})$/.exec(value)?.slice(1);
}

export function parseImportDate(value: ImportCell, defaultYear?: number): string | undefined {
  const input = String(value).normalize('NFKC').trim();
  const compact = /^(\d{3,4})(\d{2})(\d{2})$/.exec(input);
  const parts = compact ?? /^(\d{3,4})([/.-])(\d{1,2})\2(\d{1,2})$/.exec(input);
  if (parts) {
    const year = Number(parts[1]) + (parts[1].length === 3 ? 1911 : 0);
    if (!year || Number(parts[1]) === 0) return;
    return calendarDate(year, parts[compact ? 2 : 3], parts[compact ? 3 : 4]);
  }
  const short = monthDay(input);
  if (short) {
    const [month, day] = short;
    if (calendarDate(2000, month, day)) return defaultYear ? calendarDate(defaultYear, month, day) : undefined;
    if (typeof value === 'string' && (/[/.-]/.test(input) || input.startsWith('0'))) return;
  }
  if (!/^\d+(?:\.\d+)?$/.test(input)) return;
  const serial = Number(input);
  const day = Math.floor(serial);
  if (day < 1 || serial >= 100000 || day === 60) return;
  return new Date(Date.UTC(1899, 11, 31) + (day - (day > 60 ? 1 : 0)) * DAY).toISOString().slice(0, 10);
}

export function parseImportNumber(value: ImportCell): number | undefined {
  if (typeof value === 'number') return Number.isFinite(value) ? value : NaN;
  const input = value.normalize('NFKC').replace(/\s/g, '');
  if (!input) return;
  const cleaned = input.replace(/,/g, '').replace(/^(?:NT\$|\$)/i, '')
    .replace(/(?:公里|km|公升|L|元|NT\$|\$)$/i, '');
  return /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.test(cleaned) && Number.isFinite(Number(cleaned))
    ? Number(cleaned) : NaN;
}

export function parseImportTime(value: ImportCell): string | undefined {
  const input = String(value).normalize('NFKC').trim();
  const parts = /^(\d{1,2}):([0-5]\d)$/.exec(input) ?? /^(\d{1,2})([0-5]\d)$/.exec(input);
  let minutes: number;
  if (parts) minutes = Number(parts[1]) * 60 + Number(parts[2]);
  else if (/^(?:0?(?:\.\d+)|0)$/.test(input)) {
    minutes = Math.min(1439, Math.round(Number(input) * 1440));
  } else return;
  if (minutes >= 1440) return;
  return String(Math.floor(minutes / 60)).padStart(2, '0') + ':' + String(minutes % 60).padStart(2, '0');
}

export function parseFull(value: ImportCell): boolean | undefined {
  const input = String(value).normalize('NFKC').trim().toLowerCase();
  if (['', '是', 'y', 'yes', '1', 'true', 'v', '✓', '○', '加滿'].includes(input)) return true;
  if (['否', 'n', 'no', '0', 'false', 'x', '未加滿'].includes(input)) return false;
}

export const yearAliases = ['年度', '年份', '年', 'year'];
export const timeAliases = ['時間', 'time'];
export const noteAliases = ['備註', '說明', 'note'];
export const dateAliases = ['日期', 'date'];
export const odometerAliases = ['里程', '總里程', '公里數', 'odometer'];

export function importDataRows(table: ImportTable, aliases: readonly (readonly string[])[], required: readonly number[]) {
  const clean = (value: ImportCell) => String(value).normalize('NFKC').replace(/\([^)]*\)|\s/g, '').toLowerCase();
  const headings = table.slice(0, 5).map(row => {
    const cells = Array.from(row, clean);
    return aliases.map(names => cells.findIndex(cell => names.some(name => name.toLowerCase() === cell)));
  });
  const header = headings.findIndex(columns => required.every(field => columns[field] >= 0));
  const columns = headings[header] ?? aliases.map((_, index) => index);
  return table.flatMap((row, index) => {
    if (index <= header || row.every(cell => !String(cell).trim()) ||
        String(row[0] ?? '').trim().startsWith('範例') || row.some(cell => String(cell).trim() === exampleNote)) return [];
    const cells = columns.map(column => row[column] ?? '');
    const entered: Record<string, ImportCell> = Object.fromEntries(cells.flatMap((cell, field) =>
      String(cell).trim() ? [[aliases[field][0], cell] as const] : []));
    return [{ line: index + 1, cells, entered }];
  });
}

export function importRow(
  line: number, dateCell: ImportCell, odometerCell: ImportCell,
  { year: yearCell = '', time: timeCell = '', defaultYear, currentDay = today() }: {
    year?: ImportCell; time?: ImportCell; defaultYear?: number; currentDay?: string;
  } = {},
  partialEnergy = false,
): ImportRow {
  const input = String(yearCell).normalize('NFKC').trim();
  const suppliedYear = /^\d{1,4}$/.test(input) ? Number(input) : 0;
  const year = suppliedYear > 0
    ? suppliedYear + (input.length === 3 || suppliedYear <= 200 ? 1911 : 0)
    : undefined;
  const date = parseImportDate(dateCell, year ?? defaultYear ?? Number(currentDay.slice(0, 4)));
  const time = parseImportTime(timeCell);
  const row: ImportRow = { line, date, year, time, odometer: undefined, errors: [], warnings: [] };
  const optionalIssues = partialEnergy ? row.warnings : row.errors;
  if (input && year === undefined && (partialEnergy || !parseImportDate(dateCell))) optionalIssues.push('年度格式錯誤');
  if (!date) row.errors.push(partialEnergy && !String(dateCell).trim() ? '沒有日期，這列略過' : '日期格式錯誤');
  else if (date > currentDay) row.errors.push('日期不能在未來');
  if (String(timeCell).trim() && time === undefined) optionalIssues.push('時間格式錯誤');
  if (partialEnergy) {
    row.odometer = optionalPositive(row, odometerCell, '里程');
    if (row.odometer === undefined) row.warnings.push('缺里程，不算油耗');
  } else {
    row.odometer = parseImportNumber(odometerCell);
    if (row.odometer === undefined || !Number.isFinite(row.odometer) || row.odometer <= 0) {
      row.errors.push('里程須為大於 0 的數字');
    }
  }
  return row;
}

export function energyImportRow(
  line: number, date: ImportCell, odometer: ImportCell, entered: NonNullable<ImportRow['entered']>,
  options: Parameters<typeof importRow>[3],
): ImportRow {
  const row = importRow(line, date, odometer, options, true);
  row.entered = entered;
  if (!row.errors.length && Object.keys(entered).every(field => field === '日期')) {
    row.errors.push('只有日期，沒有其他資料');
  }
  return row;
}

export function energyImportMeasurements(
  row: Pick<ImportRow, 'odometer'> & { amount?: number }, original?: EnergyLog,
) {
  return {
    odometer: row.odometer ?? original?.odometer ?? 0,
    odometerMissing: row.odometer === undefined ? (original ? original.odometerMissing : true) : undefined,
    amount: row.amount ?? original?.amount ?? 0,
    amountMissing: row.amount === undefined ? (original ? original.amountMissing : true) : undefined,
  };
}

export function optionalPositive(row: ImportRow, value: ImportCell, label: string, allowZero = false) {
  const parsed = parseImportNumber(value);
  if (parsed !== undefined && (!Number.isFinite(parsed) || parsed < 0 || (!allowZero && parsed === 0))) {
    row.warnings.push(label + '無法辨識，已略過');
    return undefined;
  }
  return parsed;
}

export function matchEnergyImportRows<T extends ImportRow & { amount?: number; liters?: number; kwh?: number }>(
  rows: readonly T[], existing: readonly EnergyLog[], vehicle: Vehicle, kind: EnergyLog['kind'],
) {
  const partial = new Map<string, string>();
  const partialKey = (date: string, field: string, value: number) => JSON.stringify([date, field, value]);
  const mileage = existing.flatMap(log => {
    const timestamp = recordTime(log.at);
    if (log.deletedAt || log.vehicleId !== vehicle.id || !Number.isFinite(timestamp)) return [];
    const date = taipei(new Date(timestamp)).slice(0, 10);
    if (log.kind === kind && log.odometerMissing) {
      for (const [field, value] of [
        ['amount', log.amountMissing ? undefined : log.amount],
        ['quantity', kind === 'fuel' ? log.liters : log.kwh],
      ] as const) {
        if (value === undefined) continue;
        const key = partialKey(date, field, value);
        if (!partial.has(key)) partial.set(key, log.id);
      }
    }
    if (!Number.isFinite(log.odometer)) return [];
    return [{ id: log.id, date, odometer: log.odometer, key: log.kind === kind ? importKey(date, log.odometer) : undefined,
      odometerMissing: log.odometerMissing }];
  });
  matchImportRows(rows, mileage, row => importKey(row.date, row.odometer));
  const seen = new Map<string, number>();
  for (const row of rows) {
    if (row.errors.length || !row.date || row.odometer !== undefined) continue;
    const quantity = kind === 'fuel' ? row.liters : row.kwh;
    const { date, amount } = row;
    if (amount === undefined && quantity === undefined) continue;
    const key = JSON.stringify([date, amount, quantity]);
    const line = seen.get(key);
    if (line !== undefined) row.errors.push('與第 ' + line + ' 列重複');
    else seen.set(key, row.line);
    row.duplicateOf = (amount === undefined ? undefined : partial.get(partialKey(date, 'amount', amount))) ??
      (quantity === undefined ? undefined : partial.get(partialKey(date, 'quantity', quantity)));
  }
}

export function convertEnergyImportRows<T extends ImportRow>(
  rows: readonly T[], existing: readonly EnergyLog[], vehicle: Vehicle, kind: EnergyLog['kind'],
  duplicates: DuplicateChoice, create: (row: T, at: string) => EnergyLog,
  overwrite: (original: EnergyLog, row: T, at: string) => EnergyLog,
) {
  const dayCounts = new Map<string, number>();
  const ordered = [...rows].sort((a, b) => (a.date ?? '').localeCompare(b.date ?? '') || (a.odometer ?? 0) - (b.odometer ?? 0));
  const explicitAt = (row: T) => row.time && row.date + 'T' + row.time + ':00.000+08:00';
  return convertImportRows(ordered, existing.filter(log => log.vehicleId === vehicle.id && log.kind === kind),
    duplicates, row => {
      const entered = explicitAt(row);
      if (entered) return create(row, entered);
      const date = row.date!;
      const offset = dayCounts.get(date) ?? 0;
      dayCounts.set(date, offset + 1);
      const noon = Date.parse(date + 'T12:00:00+08:00');
      // Keep unusually large batches on the entered date.
      const lastMinute = 12 * 60 - 1;
      const elapsed = Math.min(offset, lastMinute) * 60_000 + Math.min(Math.max(offset - lastMinute, 0), 59_999);
      return create(row, taipei(new Date(noon + elapsed)));
    }, (original, row) => overwrite(original, row, explicitAt(row) ?? original.at));
}

type ExistingMileage = { id: string; date: string; odometer: number; key?: string; odometerMissing?: boolean };

export function matchImportRows<T extends ImportRow>(
  rows: readonly T[], existing: readonly ExistingMileage[], keyFor: (row: T) => string | undefined,
) {
  const stored = new Map<string, string>();
  const seen = new Map<string, number>();
  for (const entry of existing) {
    if (entry.key !== undefined && !stored.has(entry.key)) stored.set(entry.key, entry.id);
  }
  for (const row of rows) {
    const key = keyFor(row);
    if (key === undefined) continue;
    const line = seen.get(key);
    if (line !== undefined) row.errors.push('與第 ' + line + ' 列重複');
    else seen.set(key, row.line);
    row.duplicateOf = stored.get(key);
  }

  const mileage = [
    ...existing.filter(entry => !entry.odometerMissing),
    ...rows.flatMap(row => !row.errors.length && row.date && row.odometer !== undefined
      ? [{ date: row.date, odometer: row.odometer, row }] : []),
  ].sort((a, b) => a.date.localeCompare(b.date) || a.odometer - b.odometer);
  for (const [index, entry] of mileage.entries()) {
    if ('row' in entry && index > 0 && entry.odometer < mileage[index - 1].odometer) {
      entry.row.warnings.push('里程低於上一筆，請確認總里程或儀表更換基準。');
    }
  }
}

export const importKey = (date: string | undefined, odometer: number | undefined, title = '') =>
  date && odometer !== undefined && Number.isFinite(odometer) && odometer > 0
    ? JSON.stringify([date, odometer, title]) : undefined;

export function convertImportRows<T extends ImportRow, R extends Row>(
  rows: readonly T[], existing: readonly R[], duplicates: DuplicateChoice,
  create: (row: T) => R, overwrite: (original: R, row: T) => R,
) {
  const byId = new Map(existing.filter(row => !row.deletedAt).map(row => [row.id, row]));
  const logs: R[] = [];
  let added = 0;
  let overwritten = 0;
  let skipped = 0;
  for (const row of rows) {
    if (row.errors.length) continue;
    if (row.duplicateOf !== undefined) {
      const original = byId.get(row.duplicateOf);
      if (duplicates === 'skip' || !original) { skipped++; continue; }
      const updated = overwrite(original, row);
      byId.set(original.id, updated);
      logs.push(updated);
      overwritten++;
    } else {
      logs.push(create(row));
      added++;
    }
  }
  return { logs, added, overwritten, skipped };
}

export const xlsxMime = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

export async function readImportFile(file: File): Promise<ImportTable> {
  const extension = file.name.split('.').pop()?.toLowerCase();
  if (extension === 'xls') throw new Error('請另存成 .xlsx 或 CSV');
  if (extension !== 'xlsx' && extension !== 'csv' && extension !== 'txt') {
    throw new Error('請選擇 .xlsx、.csv 或 .txt 檔案');
  }
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (!bytes.length) throw new Error('檔案是空的');
  if (extension === 'xlsx') return readXlsx(bytes);
  const utf8 = new TextDecoder().decode(bytes);
  return readCsv(utf8.includes('\uFFFD') ? new TextDecoder('big5').decode(bytes) : utf8);
}
