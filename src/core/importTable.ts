import type { Row } from '../data/model';
import { readCsv } from './csv';
import { DAY, today } from './time';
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
}

export function parseImportDate(value: ImportCell): string | undefined {
  const input = String(value).normalize('NFKC').trim();
  const compact = /^(\d{3,4})(\d{2})(\d{2})$/.exec(input);
  const parts = compact ?? /^(\d{3,4})([/.-])(\d{1,2})\2(\d{1,2})$/.exec(input);
  if (parts) {
    const year = Number(parts[1]) + (parts[1].length === 3 ? 1911 : 0);
    if (!year || Number(parts[1]) === 0) return;
    const date = [String(year).padStart(4, '0'), (parts[compact ? 2 : 3]).padStart(2, '0'),
      (parts[compact ? 3 : 4]).padStart(2, '0')].join('-');
    const time = Date.parse(date + 'T00:00:00Z');
    if (Number.isFinite(time) && new Date(time).toISOString().slice(0, 10) === date) return date;
    return;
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

export const dateAliases = ['日期', 'date'];
export const odometerAliases = ['里程', '總里程', '公里數', 'odometer'];

export function importDataRows(table: ImportTable, aliases: readonly (readonly string[])[], required: readonly number[]) {
  const clean = (value: ImportCell) => String(value).normalize('NFKC').replace(/\([^)]*\)|\s/g, '').toLowerCase();
  const headings = table.slice(0, 5).map(row => {
    const cells = Array.from(row, clean);
    return aliases.map(names => cells.findIndex(cell => names.includes(cell)));
  });
  const header = headings.findIndex(columns => required.every(field => columns[field] >= 0));
  const columns = headings[header] ?? aliases.map((_, index) => index);
  return table.flatMap((row, index) => {
    if (index <= header || row.every(cell => !String(cell).trim()) ||
        String(row[0] ?? '').trim().startsWith('範例') || row.some(cell => String(cell).trim() === exampleNote)) return [];
    return [{ line: index + 1, cells: columns.map(column => row[column] ?? '') }];
  });
}

export function importRow(line: number, dateCell: ImportCell, odometerCell: ImportCell, currentDay = today()): ImportRow {
  const date = parseImportDate(dateCell);
  const odometer = parseImportNumber(odometerCell);
  const errors: string[] = [];
  if (!date) errors.push('日期格式錯誤');
  else if (date > currentDay) errors.push('日期不能在未來');
  if (odometer === undefined || !Number.isFinite(odometer) || odometer <= 0) errors.push('里程須為大於 0 的數字');
  return { line, date, odometer, errors, warnings: [] };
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
      logs.push(overwrite(original, row));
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
