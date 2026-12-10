import type { Service, Vehicle } from '../data/model';
import { newRow, touch } from '../data/repo';
import {
  convertImportRows, dateAliases, exampleNote, importDataRows, importKey, importRow, matchImportRows, odometerAliases,
  parseImportNumber, type DuplicateChoice, type ImportRow, type ImportTable,
} from './importTable';

const aliases = [
  [...dateAliases, '保養日期', '維修日期'], odometerAliases, ['項目', '保養項目', '維修項目', '內容', 'title'],
  ['金額', '花費', '費用', 'amount'], ['店家', '保養廠', '車行', 'shop'], ['備註', '說明', 'note'],
];

export const serviceTemplate: ImportTable = [
  ['日期', '里程', '項目', '金額', '店家', '備註'],
  ['20240310', 35000, '機油、機油芯', 1800, '某某車業', exampleNote],
  ['20240620', 40100, '輪胎x4', 12000, '', exampleNote],
];

export interface ServiceImportRow extends ImportRow {
  title: string;
  amount: number;
  shop: string;
  note: string;
}

export function normalizeServiceTitle(value: string) {
  return value.split(/[、,，/／;；]/).map(item => item.trim()).filter(Boolean).join('、');
}

function serviceKey(date: string | undefined, odometer: number | undefined, title: string) {
  const normalized = normalizeServiceTitle(title).replace(/\s/g, '');
  return normalized ? importKey(date, odometer, normalized) : undefined;
}

export function buildServiceImportRows(table: ImportTable, existing: readonly Service[], vehicle: Vehicle): ServiceImportRow[] {
  const rows = importDataRows(table, aliases, [0, 1]).map(({ line, cells }) => {
    const row = {
      ...importRow(line, cells[0], cells[1]), title: normalizeServiceTitle(String(cells[2])),
      amount: parseImportNumber(cells[3]) ?? 0, shop: String(cells[4]).trim(), note: String(cells[5]).trim(),
    };
    if (!row.title) row.errors.push('請填寫保養項目');
    if (!Number.isFinite(row.amount) || row.amount < 0) row.errors.push('金額須為大於或等於 0 的數字');
    return row;
  });
  const mileage = existing.filter(log => !log.deletedAt && log.vehicleId === vehicle.id && Number.isFinite(log.odometer)).map(log => ({
    id: log.id, date: log.at.slice(0, 10), odometer: log.odometer,
    key: serviceKey(log.at.slice(0, 10), log.odometer, log.title),
  }));
  matchImportRows(rows, mileage, row => serviceKey(row.date, row.odometer, row.title));
  return rows;
}

export function toServices(rows: readonly ServiceImportRow[], options: {
  vehicle: Vehicle; existing: readonly Service[]; duplicates: DuplicateChoice; now?: Date;
}) {
  const { vehicle, existing, duplicates, now = new Date() } = options;
  return convertImportRows(rows, existing.filter(log => log.vehicleId === vehicle.id), duplicates, row => ({
    ...newRow(vehicle.id, undefined, now), at: row.date!, odometer: row.odometer!, title: row.title,
    amount: row.amount, shop: row.shop, note: row.note || '批次匯入',
  }), (original, row) => ({
    ...touch(original, now), amount: row.amount, shop: row.shop, note: row.note || original.note,
  }));
}
