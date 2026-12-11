import type { EnergyLog, Vehicle } from '../data/model';
import { newRow, touch } from '../data/repo';
import { lastFuelGrade } from './energy';
import {
  convertEnergyImportRows, dateAliases, exampleNote, importDataRows, importRow, matchEnergyImportRows, noteAliases,
  odometerAliases, optionalPositive, parseFull, parseImportNumber, timeAliases, yearAliases,
  type DuplicateChoice, type ImportCell, type ImportRow, type ImportTable,
} from './importTable';

export { parseFull, parseImportDate, parseImportNumber } from './importTable';

const aliases = [
  [...dateAliases, '加油日期'], yearAliases, timeAliases, odometerAliases, ['公升數', '公升', '油量', 'liters'],
  ['單價', '每公升單價', 'price'], ['金額', '總金額', '實付金額', 'amount'], ['油品', '油種', 'fuel'],
  ['是否加滿', '加滿', 'full'], ['地點', '加油站', 'place'], ['中油牌價', '牌價', 'listPrice'],
  ['加油機金額', 'pumpAmount'], ['車上顯示油耗', '儀表油耗', 'dashEfficiency'], noteAliases,
];

export const fuelTemplate: ImportTable = [
  ['日期', '年度', '時間', '里程', '公升數', '單價', '金額', '油品', '是否加滿', '地點', '中油牌價', '加油機金額', '車上顯示油耗', '備註'],
  ['20240315', '', '0830', 35210, 30.5, 29.8, 909, 95, '是', '中油 OO 站', '', '', '', exampleNote],
  ['0402', 2024, '', 35620, '', 30.1, 1000, '', '否', '', '', '', '', exampleNote],
];

export interface FuelImportRow extends ImportRow {
  liters: number | undefined;
  unitPrice: number | undefined;
  amount: number | undefined;
  full: boolean | undefined;
  fuel?: string;
  place?: string;
  listPrice?: number;
  pumpAmount?: number;
  dashEfficiency?: number;
  note?: string;
  calculated?: 'liters' | 'unitPrice' | 'amount';
}

function parseFuel(value: ImportCell) {
  switch (String(value).normalize('NFKC').trim().toLowerCase()) {
    case '92': case '92無鉛': case '九二': return '92';
    case '95': case '95無鉛': case '九五': return '95';
    case '98': case '98無鉛': case '九八': return '98';
    case '柴油': case '超級柴油': case 'diesel': return 'diesel';
  }
}

export function buildImportRows(table: ImportTable, existing: readonly EnergyLog[], vehicle: Vehicle, defaultYear?: number): FuelImportRow[] {
  const rows = importDataRows(table, aliases, [0, 3]).map(({ line, cells, entered }) => {
    const [date, year, time, odometer, litersCell, price, amountCell, fuel, full, place, listPrice, pumpAmount, dashEfficiency, note] = cells;
    const row: FuelImportRow = {
      ...importRow(line, date, odometer, { year, time, defaultYear }), entered,
      liters: parseImportNumber(litersCell), unitPrice: parseImportNumber(price),
      amount: parseImportNumber(amountCell), full: String(full).trim() ? parseFull(full) : undefined,
      fuel: parseFuel(fuel), place: String(place).trim() || undefined, note: String(note).trim() || undefined,
    };
    if (String(full).trim() && row.full === undefined) row.errors.push('無法辨識是否加滿');
    if (String(fuel).trim() && row.fuel === undefined) row.errors.push('油品請填 92、95、98 或柴油');
    row.listPrice = optionalPositive(row, listPrice, '中油牌價');
    row.pumpAmount = optionalPositive(row, pumpAmount, '加油機金額');
    row.dashEfficiency = optionalPositive(row, dashEfficiency, '車上顯示油耗');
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
  matchEnergyImportRows(rows, existing, vehicle, 'fuel');
  return rows;
}

export function toEnergyLogs(rows: readonly FuelImportRow[], options: {
  vehicle: Vehicle; existing: readonly EnergyLog[]; fuel: string; duplicates: DuplicateChoice; now?: Date;
}) {
  const { vehicle, existing, fuel, duplicates, now = new Date() } = options;
  const fields = (row: FuelImportRow) => ({
    odometer: row.odometer!, liters: row.liters!, unitPrice: row.unitPrice!, amount: row.amount!,
  });
  return convertEnergyImportRows(rows, existing, vehicle, 'fuel', duplicates, (row, at) => ({
    ...newRow(vehicle.id, undefined, now), ...fields(row), at, kind: 'fuel', fuel: row.fuel ?? fuel,
    full: row.full ?? true, place: row.place ?? '', note: row.note ?? '批次匯入', photoPaths: [],
    listPrice: row.listPrice, pumpAmount: row.pumpAmount, dashEfficiency: row.dashEfficiency,
  }), (original, row, at) => ({
    ...touch(original, now), ...fields(row), at, odometerMissing: undefined, amountMissing: undefined,
    full: row.full ?? original.full, fuel: row.fuel ?? original.fuel,
    place: row.place ?? original.place, note: row.note ?? original.note, listPrice: row.listPrice ?? original.listPrice,
    pumpAmount: row.pumpAmount ?? original.pumpAmount, dashEfficiency: row.dashEfficiency ?? original.dashEfficiency,
  }));
}

export function importFuelGrade(existing: readonly EnergyLog[], vehicle: Vehicle) {
  return lastFuelGrade(existing, vehicle.defaultFuel || '95');
}
