import type { EnergyLog, Vehicle } from '../data/model';
import { newRow, touch } from '../data/repo';
import { lastFuelGrade } from './energy';
import {
  convertImportRows, dateAliases, exampleNote, importDataRows, importKey, importRow, matchImportRows, odometerAliases,
  parseImportNumber, type DuplicateChoice, type ImportCell, type ImportRow, type ImportTable,
} from './importTable';
import { recordTime, taipei } from './time';

export { parseImportDate, parseImportNumber } from './importTable';

const aliases = [
  [...dateAliases, '加油日期'], odometerAliases, ['公升數', '公升', '油量', 'liters'],
  ['單價', '每公升單價', 'price'], ['金額', '總金額', '實付金額', 'amount'], ['是否加滿', '加滿', 'full'],
];

export const fuelTemplate: ImportTable = [
  ['日期', '里程', '公升數', '單價', '金額', '是否加滿', '備註'],
  ['20240315', 35210, 30.5, 29.8, 909, '是', exampleNote],
  ['20240402', 35620, '', 30.1, 1000, '否', exampleNote],
];

export interface FuelImportRow extends ImportRow {
  liters: number | undefined;
  unitPrice: number | undefined;
  amount: number | undefined;
  full: boolean | undefined;
  calculated?: 'liters' | 'unitPrice' | 'amount';
}

export function parseFull(value: ImportCell): boolean | undefined {
  const input = String(value).normalize('NFKC').trim().toLowerCase();
  if (['', '是', 'y', 'yes', '1', 'true', 'v', '✓', '○', '加滿'].includes(input)) return true;
  if (['否', 'n', 'no', '0', 'false', 'x', '未加滿'].includes(input)) return false;
}

export function buildImportRows(table: ImportTable, existing: readonly EnergyLog[], vehicle: Vehicle): FuelImportRow[] {
  const rows = importDataRows(table, aliases, [0, 1]).map(({ line, cells }) => {
    const row: FuelImportRow = {
      ...importRow(line, cells[0], cells[1]),
      liters: parseImportNumber(cells[2]), unitPrice: parseImportNumber(cells[3]),
      amount: parseImportNumber(cells[4]), full: parseFull(cells[5]),
    };
    if (row.full === undefined) row.errors.push('無法辨識是否加滿');
    const fields = ['liters', 'unitPrice', 'amount'] as const;
    const values = [row.liters, row.unitPrice, row.amount];
    const labels = ['公升數', '單價', '金額'];
    const filled = values.filter(value => value !== undefined).length;
    if (filled < 2) row.errors.push('公升數、單價、金額至少填兩項');
    const invalid = (value: number) => !Number.isFinite(value) || value <= 0;
    for (const [index, value] of values.entries()) {
      if (value !== undefined && invalid(value)) row.errors.push(labels[index] + '須為大於 0 的數字');
    }
    const { liters, unitPrice, amount } = row;
    if (filled === 2 && !values.some(value => value !== undefined && invalid(value))) {
      const missing = values.indexOf(undefined);
      const field = fields[missing];
      const computed = liters === undefined && amount !== undefined && unitPrice !== undefined ? Math.round(amount / unitPrice * 100) / 100 :
        unitPrice === undefined && amount !== undefined && liters !== undefined ? Math.round(amount / liters * 100) / 100 :
        Math.round((liters ?? 0) * (unitPrice ?? 0));
      if (invalid(computed)) row.errors.push('推算的' + labels[missing] + '須為大於 0 的有限數字');
      else {
        row[field] = computed;
        row.calculated = field;
      }
    }
    if (filled === 3 && liters !== undefined && unitPrice !== undefined && amount !== undefined &&
        ![liters, unitPrice, amount].some(invalid) &&
        Math.abs(liters * unitPrice - amount) > Math.max(3, amount * 0.02)) {
      row.warnings.push('金額與公升×單價不符');
    }
    return row;
  });
  const mileage = existing.flatMap(log => {
    const timestamp = recordTime(log.at);
    if (log.deletedAt || log.vehicleId !== vehicle.id || !Number.isFinite(timestamp) || !Number.isFinite(log.odometer)) return [];
    const date = taipei(new Date(timestamp)).slice(0, 10);
    return [{ id: log.id, date, odometer: log.odometer, key: log.kind === 'fuel' ? importKey(date, log.odometer) : undefined,
      odometerMissing: log.odometerMissing }];
  });
  matchImportRows(rows, mileage, row => importKey(row.date, row.odometer));
  return rows;
}

export function toEnergyLogs(rows: readonly FuelImportRow[], options: {
  vehicle: Vehicle; existing: readonly EnergyLog[]; fuel: string; duplicates: DuplicateChoice; now?: Date;
}) {
  const { vehicle, existing, fuel, duplicates, now = new Date() } = options;
  const dayCounts = new Map<string, number>();
  const ordered = [...rows].sort((a, b) => (a.date ?? '').localeCompare(b.date ?? '') || (a.odometer ?? 0) - (b.odometer ?? 0));
  const fields = (row: FuelImportRow) => ({
    odometer: row.odometer!, liters: row.liters!, unitPrice: row.unitPrice!, amount: row.amount!, full: row.full!,
  });
  return convertImportRows(ordered, existing.filter(log => log.vehicleId === vehicle.id && log.kind === 'fuel'), duplicates, (row): EnergyLog => {
    const date = row.date!;
    const offset = dayCounts.get(date) ?? 0;
    dayCounts.set(date, offset + 1);
    const noon = Date.parse(date + 'T12:00:00+08:00');
    // Keep unusually large batches on the entered date once the final minute is reached.
    const lastMinute = 12 * 60 - 1;
    const elapsed = Math.min(offset, lastMinute) * 60_000 + Math.min(Math.max(offset - lastMinute, 0), 59_999);
    const at = taipei(new Date(noon + elapsed));
    return {
      ...newRow(vehicle.id, undefined, now), ...fields(row), at, kind: 'fuel', fuel,
      place: '', note: '批次匯入', photoPaths: [],
    };
  }, (original, row) => ({
    ...touch(original, now), ...fields(row), odometerMissing: undefined, amountMissing: undefined,
  }));
}

export function importFuelGrade(existing: readonly EnergyLog[], vehicle: Vehicle) {
  return lastFuelGrade(existing, vehicle.defaultFuel || '95');
}
