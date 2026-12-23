import { columns, decodeRow, encodeRow } from '../data/exchange';
import type { Bundle, Row, TableName } from '../data/model';

type SheetName = Exclude<TableName, 'photos'>;
export interface SheetTab {
  title: SheetName;
  values: string[][];
  protectedColumns: readonly number[];
}
export interface SheetVehicle {
  vehicleId: string;
  title: string;
  tabs: SheetTab[];
}
export interface SheetConflict { table: SheetName; local: Row; remote: Row }
export interface SheetsSync {
  pull(vehicleId: string): Promise<SheetVehicle | undefined>;
  push(sheet: SheetVehicle): Promise<void>;
}

export const googleClientId = import.meta.env.VITE_GOOGLE_CLIENT_ID?.trim();
const sheetNames = (Object.keys(columns) as TableName[]).filter((name): name is SheetName => name !== 'photos');

export function toSheets(vehicleId: string, name: string, data: Bundle): SheetVehicle {
  return {
    title: name, vehicleId,
    tabs: sheetNames.map(title => ({
      title,
      values: [columns[title].map(field => field[0]), ...(data[title] ?? [])
        .filter(row => row.vehicleId === vehicleId)
        .map(row => encodeRow(row, columns[title]))],
      protectedColumns: columns[title].flatMap(([key], i) => /^(id|updatedAt|deletedAt)$/.test(key) ? [i] : []),
    })),
  };
}

// Columns added later; older sheets end before them.
const laterKeys: Partial<Record<string, readonly string[]>> = {
  energy_logs: ['listPrice'], vehicles: ['purchasePrice', 'valuations', 'purchaseCondition'], expenses: ['title', 'months', 'startMonth'],
  services: ['photoPaths'], notes: ['note'], note_entries: ['photoPaths', 'endAt', 'amount', 'inCost', 'inReport'],
  dues: ['insurer', 'policyNo', 'startsOn', 'coverages', 'note', 'months', 'startMonth', 'seriesId', 'estimated'],
  settings: ['dueSeries'],
};

export function fromSheets(sheet: SheetVehicle): Bundle {
  return Object.fromEntries(sheet.tabs.filter(tab => sheetNames.includes(tab.title)).map(tab => {
    const [heading, ...body] = tab.values;
    const fields = columns[tab.title];
    if (!heading || fields.some(([key], i) => key !== heading[i] &&
      !(laterKeys[tab.title]?.includes(key) && i >= heading.length))) throw new Error('試算表欄位格式不符');
    const rows = body.map(cells => decodeRow(cells, fields)).filter(row => row?.vehicleId === sheet.vehicleId);
    return [tab.title, rows];
  }));
}

export function sheetConflicts(local: Bundle, remote: Bundle): SheetConflict[] {
  return sheetNames.flatMap(table => {
    const byId = new Map((remote[table] ?? []).map(row => [row.id, row]));
    return (local[table] ?? []).flatMap(row => {
      const other = byId.get(row.id);
      return row.syncState === 'dirty' && other &&
        Date.parse(other.updatedAt) > (row.lastSyncedAt ? Date.parse(row.lastSyncedAt) : -Infinity) &&
        other.updatedAt !== row.updatedAt ? [{ table, local: row, remote: other }] : [];
    });
  });
}
