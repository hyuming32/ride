import type { EnergyLog, Vehicle } from '../data/model';
import { newRow, touch } from '../data/repo';
import { homeChargeKwh } from './energy';
import {
  convertEnergyImportRows, dateAliases, energyImportMeasurements, energyImportRow, exampleNote, importDataRows, matchEnergyImportRows, noteAliases,
  odometerAliases, optionalPositive, timeAliases, yearAliases,
  type DuplicateChoice, type ImportCell, type ImportRow, type ImportTable,
} from './importTable';

const aliases = [
  [...dateAliases, '充電日期'], yearAliases, timeAliases, odometerAliases, ['度數', 'kwh', '度'],
  ['每度單價', '單價', '每度'], ['金額', '總金額', '實付金額'], ['充電方式', '方式', 'chargeMode'],
  ['充電前電量', '充電前', '充電前%', 'socBefore'], ['充電後電量', '充電後', '充電後%', 'socAfter'],
  ['地點', '充電站', 'place'], ['車上顯示電耗', '儀表電耗', 'dashEfficiency'], noteAliases,
];

export const chargeTemplate: ImportTable = [
  ['日期', '年度', '時間', '里程', '度數', '每度單價', '金額', '充電方式', '充電前電量', '充電後電量', '地點', '車上顯示電耗', '備註'],
  ['20240315', '', '0830', 35210, 40, 8, 320, '快充', '20%', '80%', '某某充電站', '', exampleNote],
  ['0402', 2024, '', 35620, 25, 3, '', '家用', '50%', '90%', '', '', exampleNote],
];

type ChargeField = 'kwh' | 'unitPrice' | 'amount';

export interface ChargeImportRow extends ImportRow {
  kwh?: number;
  unitPrice?: number;
  amount?: number;
  chargeMode?: EnergyLog['chargeMode'];
  socBefore?: number;
  socAfter?: number;
  place?: string;
  dashEfficiency?: number;
  note?: string;
  calculated: ChargeField[];
}

function parseMode(value: ImportCell): EnergyLog['chargeMode'] {
  switch (String(value).normalize('NFKC').trim().toLowerCase()) {
    case '快充': case 'dc': return 'dc';
    case '慢充': case 'ac': return 'ac';
    case '家用': case '家用充電': case '在家': return 'home';
    case '換電': case '換電月租': return 'swap';
  }
}

function parseSoc(row: ImportRow, value: ImportCell, label: string) {
  const input = String(value).normalize('NFKC').trim();
  if (!input) return;
  const parsed = /^(?:\d+(?:\.\d+)?|\.\d+)\s*%?$/.test(input)
    ? Number(input.replace('%', '').trim()) : NaN;
  if (!Number.isFinite(parsed) || parsed < 0 || parsed > 100) {
    row.warnings.push(label + '無法辨識，已略過');
    return undefined;
  }
  return parsed;
}

const socOrderWarning = '充電後電量低於充電前電量，已略過電量欄位';
function conflictingSoc(row: ChargeImportRow, original: EnergyLog) {
  const before = row.socBefore ?? original.socBefore;
  const after = row.socAfter ?? original.socAfter;
  return before !== undefined && after !== undefined && after < before &&
    (row.socBefore !== undefined || row.socAfter !== undefined);
}

const roundTwo = (value: number) => Math.round(value * 100) / 100;

export function buildChargeImportRows(
  table: ImportTable, existing: readonly EnergyLog[], vehicle: Vehicle, defaultYear?: number,
): ChargeImportRow[] {
  const rows = importDataRows(table, aliases, [0]).map(({ line, cells, entered }) => {
    const [date, year, time, odometer, kwh, price, amount, mode, before, after, place, dashEfficiency, note] = cells;
    const row: ChargeImportRow = {
      ...energyImportRow(line, date, odometer, entered, { year, time, defaultYear }),
      chargeMode: parseMode(mode), place: String(place).trim() || undefined, note: String(note).trim() || undefined,
      calculated: [],
    };
    if (String(mode).trim() && row.chargeMode === undefined) row.warnings.push('充電方式無法辨識，已略過');
    row.socBefore = parseSoc(row, before, '充電前電量');
    row.socAfter = parseSoc(row, after, '充電後電量');
    if (row.socBefore !== undefined && row.socAfter !== undefined && row.socAfter < row.socBefore) {
      row.warnings.push(socOrderWarning);
      row.socBefore = row.socAfter = undefined;
    }
    row.dashEfficiency = optionalPositive(row, dashEfficiency, '車上顯示電耗');

    row.kwh = optionalPositive(row, kwh, '度數', true);
    row.unitPrice = optionalPositive(row, price, '每度單價', true);
    row.amount = optionalPositive(row, amount, '金額', true);
    const labels = { kwh: '度數', unitPrice: '每度單價', amount: '金額' };
    if (row.errors.length) return row;

    function calculate(field: ChargeField, value: number) {
      if (!Number.isFinite(value) || value < 0) {
        row.warnings.push('無法推算' + labels[field]);
      } else {
        row[field] = value;
        row.calculated.push(field);
      }
    }

    if (row.kwh === undefined && row.amount !== undefined && row.unitPrice !== undefined && row.unitPrice > 0) {
      calculate('kwh', roundTwo(row.amount / row.unitPrice));
    }
    if (row.kwh === undefined && vehicle.batteryKwh !== undefined && vehicle.batteryKwh > 0) {
      const estimate = homeChargeKwh(undefined, row.socBefore, row.socAfter, vehicle.batteryKwh);
      if (estimate !== undefined) calculate('kwh', roundTwo(estimate));
    }
    const { kwh: quantity, unitPrice, amount: paid } = row;
    if (quantity !== undefined && unitPrice !== undefined && paid === undefined) {
      calculate('amount', Math.round(quantity * unitPrice));
    }
    if (quantity !== undefined && quantity > 0 && paid !== undefined && unitPrice === undefined) {
      calculate('unitPrice', roundTwo(paid / quantity));
    }
    if (quantity !== undefined && unitPrice !== undefined && paid !== undefined && !row.calculated.includes('kwh') &&
        Math.abs(quantity * unitPrice - paid) > Math.max(3, paid * 0.02)) {
      row.warnings.push('金額與度數×每度單價不符');
    }
    if (row.kwh === undefined) row.warnings.push('缺度數，不算電耗');
    if (row.amount === undefined) row.warnings.push('缺金額');
    return row;
  });

  matchEnergyImportRows(rows, existing, vehicle, 'charge');
  const byId = new Map(existing.map(log => [log.id, log]));
  for (const row of rows) {
    if (row.errors.length || row.duplicateOf === undefined) continue;
    const original = byId.get(row.duplicateOf);
    if (original && conflictingSoc(row, original)) row.warnings.push(socOrderWarning);
  }
  return rows;
}

export function toChargeLogs(rows: readonly ChargeImportRow[], options: {
  vehicle: Vehicle; existing: readonly EnergyLog[]; duplicates: DuplicateChoice; now?: Date;
}) {
  const { vehicle, existing, duplicates, now = new Date() } = options;
  return convertEnergyImportRows(rows, existing, vehicle, 'charge', duplicates, (row, at) => ({
    ...newRow(vehicle.id, undefined, now), at, kind: 'charge', ...energyImportMeasurements(row),
    chargeMode: row.chargeMode ?? 'ac', kwh: row.kwh, socBefore: row.socBefore, socAfter: row.socAfter,
    place: row.place ?? '', note: row.note ?? '批次匯入', dashEfficiency: row.dashEfficiency, photoPaths: [],
  }), (original, row, at) => {
    const updated = touch(original, now);
    const ignoreSoc = conflictingSoc(row, original);
    return {
      ...updated, at, ...energyImportMeasurements(row, original),
      chargeMode: row.chargeMode ?? original.chargeMode,
      kwh: row.calculated.includes('kwh') ? original.kwh ?? row.kwh : row.kwh ?? original.kwh,
      socBefore: ignoreSoc ? original.socBefore : row.socBefore ?? original.socBefore,
      socAfter: ignoreSoc ? original.socAfter : row.socAfter ?? original.socAfter,
      place: row.place ?? original.place, note: row.note ?? original.note, dashEfficiency: row.dashEfficiency ?? original.dashEfficiency,
    };
  });
}
