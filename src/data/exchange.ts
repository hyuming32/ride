import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { readCsv, writeCsv } from '../core/csv';
import { mergeRows } from '../core/merge';
import { taipei } from '../core/time';
import { SHARED, type Bundle, type Photo, type Row, type TableName, type Vehicle } from './model';
import { recordPhotoPaths } from './photos';
import type { Repository } from './repo';

type CellType = 'text' | 'optional' | 'number' | 'bool' | 'json' | 'nullable';
type Column = readonly [key: string, heading: string, type?: CellType];
const common: Column[] = [
  ['id', '識別碼'], ['vehicleId', '車輛識別碼'], ['createdAt', '建立時間'], ['updatedAt', '更新時間'],
  ['deletedAt', '刪除時間', 'nullable'], ['recordedBy', '紀錄人'], ['deviceId', '裝置識別碼'],
  ['syncState', '同步狀態'], ['lastSyncedAt', '上次同步時間'],
];
const service: Column[] = [
  ['at', '保養日期'], ['odometer', '里程', 'number'], ['title', '項目'], ['amount', '金額', 'number'],
  ['shop', '店家'], ['note', '備註'], ['photoPath', '單據照片'], ['preTrip', '行前檢查', 'bool'],
];
const entries: Column[] = [['noteId', '主題識別碼'], ['kind', '筆記類型'], ['content', '內容'],
  ['at', '時間'], ['photoPath', '照片路徑'], ['serviceId', '保養紀錄識別碼'], ['photoPaths', '照片清單', 'json'],
  ['endAt', '結束時間', 'optional'], ['amount', '金額', 'number'], ['inCost', '計入成本', 'bool'], ['inReport', '納入保養報告', 'bool']];
const items: Column[] = [['checkId', '保養主檔識別碼'], ['ruleId', '規則識別碼'], ['system', '系統'], ['item', '項目'],
  ['action', '動作'], ['note', '備註'], ['metrics', '量測值', 'json']];
export const columns = {
  vehicles: [
    ...common, ['name', '名稱'], ['plate', '車牌'], ['type', '車種'], ['powertrain', '動力'],
    ['odometer', '建檔里程', 'number'], ['displacementCc', '排氣量', 'number'],
    ['manufactureMonth', '出廠年月'], ['firstRegisteredOn', '初領牌日'], ['purchasedOn', '購車日'],
    ['defaultFuel', '預設油品'], ['photoPath', '照片路徑'], ['specs', '自訂規格', 'json'],
    ['tankLiters', '油箱容量', 'number'], ['batteryKwh', '電池容量', 'number'],
    ['horsepower', '最大馬力', 'number'], ['weightKg', '車重', 'number'],
    ['warrantyEndsOn', '整車保固到期日'], ['warrantyEndsKm', '整車保固到期里程', 'number'],
    ['batteryWarrantyEndsOn', '電池保固到期日'], ['batteryWarrantyEndsKm', '電池保固到期里程', 'number'],
    ['recallNote', '召回備註'], ['meterResetAt', '儀表基準時間'], ['meterResetKm', '儀表基準里程', 'number'],
    ['purchasePrice', '購車價格', 'number'], ['valuations', '車價估值', 'json'], ['purchaseCondition', '購入車況'],
  ],
  energy_logs: [
    ...common, ['at', '補給時間'], ['odometer', '總里程', 'number'], ['amount', '總金額', 'number'],
    ['place', '地點'], ['gps', '定位', 'json'], ['note', '備註'], ['kind', '補給類型'],
    ['photoPath', '主照片'], ['photoPaths', '照片清單', 'json'], ['fuel', '油品'],
    ['liters', '公升', 'number'], ['unitPrice', '單據單價', 'number'], ['full', '加滿', 'bool'],
    ['chargeMode', '充電方式'], ['kwh', '度數', 'number'], ['socBefore', '充電前百分比', 'number'],
    ['socAfter', '充電後百分比', 'number'],
    ['pumpAmount', '加油機金額', 'number'], ['dashEfficiency', '車上顯示油耗', 'number'],
    ['odometerMissing', '缺里程', 'bool'], ['amountMissing', '缺金額', 'bool'], ['listPrice', '中油牌價', 'number'],
  ],
  services: [...common, ...service, ['photoPaths', '照片清單', 'json']],
  adv_checks: [...common, ...service],
  adv_items: [...common, ...items],
  notes: [...common, ['title', '主題'], ['at', '發生時間'], ['odometer', '里程', 'number'], ['resolved', '已解決', 'bool'], ['note', '備註', 'optional']],
  note_entries: [...common, ...entries],
  dues: [...common, ['kind', '類型'], ['amount', '金額', 'number'], ['dueOn', '到期日'], ['paidOn', '完成日', 'optional'],
    ['insurer', '保險公司', 'optional'], ['policyNo', '保單號碼', 'optional'], ['startsOn', '保期起', 'optional'],
    ['coverages', '保障項目', 'json'], ['note', '備註', 'optional'], ['months', '攤提月數', 'number'], ['startMonth', '攤提起始月', 'optional'],
    ['seriesId', '每年固定識別碼', 'optional'], ['estimated', '預估', 'bool']],
  expenses: [...common, ['kind', '類型'], ['amount', '金額', 'number'], ['at', '支出日期'], ['note', '備註'],
    ['title', '項目名稱'], ['months', '攤提月數', 'number'], ['startMonth', '攤提起始月']],
  reminders: [...common, ['title', '標題'], ['on', '日期'], ['leadDays', '提前天數', 'number'], ['note', '備註'],
    ['yearly', '每年重複', 'bool'], ['doneThrough', '完成至']],
  settings: [
    ...common, ['advanced', '進階保養', 'bool'], ['colors', '方塊顏色', 'json'], ['palette', '色票', 'json'],
    ['include', '成本選項', 'json'], ['learning', '辨識學習', 'bool'], ['reminders', '提醒開關', 'bool'],
    ['reminderDays', '提前天數', 'json'], ['oilKm', '機油提醒里程', 'number'],
    ['homeRate', '家用電價', 'number'], ['monthlySwapAmount', '換電月租金額', 'number'],
    ['monthlySwapDay', '換電入帳日', 'number'], ['customChecks', '自訂保養項目', 'json'], ['dueSeries', '每年固定費用', 'json'],
  ],
  ocr_samples: [
    ...common, ['photoPath', '照片路徑'], ['source', '來源'], ['engine', '辨識引擎'],
    ['width', '圖片寬度', 'number'], ['height', '圖片高度', 'number'], ['blocks', 'OCR 文字框', 'json'],
    ['parsed', '解析結果', 'json'], ['corrected', '修正值', 'json'],
  ],
  photos: [...common, ['path', '相對路徑']],
} satisfies Record<TableName, readonly Column[]>;

export const files = {
  vehicles: 'vehicle.csv', energy_logs: 'energy.csv', services: 'services.csv',
  adv_checks: 'adv_checks.csv', notes: 'notes.csv', dues: 'dues.csv',
  expenses: 'expenses.csv', settings: 'settings.csv', photos: 'photos.csv', reminders: 'reminders.csv',
} as const;

export function encodeRow(row: Row | undefined, fields: readonly Column[]): string[] {
  const values = row as unknown as Record<string, unknown> | undefined;
  return fields.map(([key, , type]) => {
    const value = values?.[key];
    return value == null ? '' : type === 'json' ? JSON.stringify(value) : String(value);
  });
}

export function decodeRow(cells: string[], fields: readonly Column[]): Row | undefined {
  const values: Record<string, unknown> = {};
  fields.forEach(([key, , type], index) => {
    const value = cells[index] ?? '';
    if (type === 'nullable') values[key] = value || null;
    else if (type === 'number' && value !== '') {
      if (!Number.isFinite(Number(value))) throw new Error('CSV 數值格式錯誤');
      values[key] = Number(value);
    } else if (type === 'bool' && value !== '') {
      if (value !== 'true' && value !== 'false') throw new Error('CSV 開關格式錯誤');
      values[key] = value === 'true';
    } else if (type === 'json' && value !== '') values[key] = JSON.parse(value);
    else if (type === undefined || type === 'text' || (type === 'optional' && value !== '')) values[key] = value;
  });
  if (!values.id) return;
  if (!validRow(values)) throw new Error('紀錄識別碼、時間或車輛識別碼無效');
  return values as unknown as Row;
}

function validRow(value: Record<string, unknown>) {
  return typeof value.id === 'string' && !!value.id &&
    typeof value.vehicleId === 'string' && !!value.vehicleId &&
    typeof value.createdAt === 'string' && Number.isFinite(Date.parse(value.createdAt)) &&
    typeof value.updatedAt === 'string' && Number.isFinite(Date.parse(value.updatedAt)) &&
    (value.deletedAt === null || (typeof value.deletedAt === 'string' && Number.isFinite(Date.parse(value.deletedAt))));
}

function configure(name: keyof typeof files): { parent: readonly Column[]; child?: 'adv_items' | 'note_entries' } {
  return { parent: columns[name], child: name === 'adv_checks' ? 'adv_items' : name === 'notes' ? 'note_entries' : undefined };
}

export function archiveCsv(name: keyof typeof files, data: Bundle): string {
  const { parent, child } = configure(name);
  const heading = [...parent.map(column => column[1]), ...(child ? columns[child].map(column => '明細－' + column[1]) : [])];
  const details = child ? data[child] ?? [] : [];
  const foreignKey = (row: typeof details[number]) => 'checkId' in row ? row.checkId : row.noteId;
  const parents = data[name] ?? [];
  const rows = parents.flatMap(row => {
    const matches = details.filter(item => foreignKey(item) === row.id);
    return (matches.length ? matches : [undefined]).map(item => [
      ...encodeRow(row, parent), ...(child ? encodeRow(item, columns[child]) : []),
    ]);
  });
  if (child) for (const item of details) {
    if (!parents.some(row => row.id === foreignKey(item))) rows.push([...encodeRow(undefined, parent), ...encodeRow(item, columns[child])]);
  }
  return writeCsv([heading, ...rows]);
}

export const sampleJsonl = (rows: Bundle['ocr_samples']) => (rows ?? []).map(row => JSON.stringify(row)).join('\n') + ((rows?.length ?? 0) ? '\n' : '');

export async function vehicleBundle(repo: Repository, vehicleId: string): Promise<Bundle> {
  const keys = [...Object.keys(columns)] as TableName[];
  return Object.fromEntries(await Promise.all(keys.map(async key =>
    [key, await repo.list(key, key === 'reminders' ? SHARED : vehicleId, true)])));
}

function safePhoto(path: string) {
  return /^(?:photos|learning)\/\d{4}-\d{2}\/[\w-]+\.jpg$/.test(path);
}

/** 車況筆記的照片只留在本機；雲端備份要先排除 */
function withoutNotePhotos(data: Bundle): Bundle {
  const local = new Set((data.note_entries ?? []).flatMap(recordPhotoPaths));
  return { ...data, photos: data.photos?.filter(photo => !local.has(photo.path)) };
}

export async function exportZip(repo: Repository, vehicleId: string, { cloud = false } = {}) {
  const bundle = await vehicleBundle(repo, vehicleId);
  const data = cloud ? withoutNotePhotos(bundle) : bundle;
  const folder = 'ride-' + vehicleId;
  const archived: Record<string, Uint8Array> = {};
  for (const name of Object.keys(files) as (keyof typeof files)[]) {
    archived[folder + '/' + files[name]] = strToU8(archiveCsv(name, data));
  }
  archived[folder + '/ocr_samples.jsonl'] = strToU8(sampleJsonl(data.ocr_samples));
  for (const photo of data.photos ?? []) {
    if (!photo.deletedAt && safePhoto(photo.path)) archived[folder + '/' + photo.path] = new Uint8Array(await photo.blob.arrayBuffer());
  }
  return zipSync(archived, { level: 3 });
}

// Columns added after the first release; older backups may lack them at the end.
const laterColumns: Partial<Record<keyof typeof files, number>> = { vehicles: 2, energy_logs: 5, services: 1, notes: 5, expenses: 3, dues: 9, settings: 1 };

/** 主題備註是後來才加的，欄位在紀錄明細之前；舊備份缺這欄時補上空白。 */
function withTopicNote([heading, ...rows]: string[][]): string[][] {
  const index = columns.notes.length - 1;
  if (heading?.[index] !== '明細－識別碼') return [heading, ...rows];
  const insert = (cells: string[], cell: string) => [...cells.slice(0, index), cell, ...cells.slice(index)];
  return [insert(heading, columns.notes[index][1]), ...rows.map(cells => cells.length === heading.length ? insert(cells, '') : cells)];
}

function parseFolder(contents: Record<string, Uint8Array>, prefix: string): Bundle {
  const result: Partial<Record<TableName, Row[]>> = {};
  for (const name of Object.keys(files) as (keyof typeof files)[]) {
    const file = contents[prefix + files[name]];
    if (!file) continue;
    const { parent, child } = configure(name);
    const table = readCsv(strFromU8(file));
    const [heading, ...rows] = name === 'notes' ? withTopicNote(table) : table;
    const expected = [...parent.map(field => field[1]), ...(child ? columns[child].map(field => '明細－' + field[1]) : [])];
    const missing = expected.length - (heading?.length ?? 0);
    const compatibleLength = heading && (missing === 0 || (missing > 0 && missing <= (laterColumns[name] ?? 0)));
    if (!compatibleLength || heading.some((field, index) => field !== expected[index] &&
      !(name === 'energy_logs' && expected[index] === '單據單價' && field === '單價'))) throw new Error(files[name] + ' 的欄位格式不符');
    const parents: Row[] = [];
    const children: Row[] = [];
    for (const cells of rows) {
      if (cells.every(cell => !cell)) continue;
      if (cells.length !== heading.length) throw new Error(files[name] + ' 的欄位數量不符');
      const row = decodeRow(cells, parent);
      if (row) parents.push(row);
      if (child) {
        const item = decodeRow(cells.slice(parent.length), columns[child]);
        if (item) children.push(item);
      }
    }
    result[name] = mergeRows([], parents);
    if (child) result[child] = mergeRows([], children);
  }
  const sampleFile = contents[prefix + 'ocr_samples.jsonl'];
  if (sampleFile) {
    result.ocr_samples = strFromU8(sampleFile).split(/\r?\n/).filter(line => line.trim()).map(line => {
      const row = JSON.parse(line);
      if (!row || !validRow(row) || !Array.isArray(row.blocks)) throw new Error('辨識樣本格式不符');
      return row;
    });
  }
  const data = result as Bundle;
  const vehicles = data.vehicles ?? [];
  const vehicleId = vehicles[0]?.id;
  if (!vehicleId || vehicles.length !== 1 || Object.entries(result).some(([name, rows]) => rows.some(row =>
    row.vehicleId !== (name === 'reminders' ? SHARED : vehicleId)))) {
    throw new Error('備份資料夾須包含同一台車的紀錄');
  }
  data.photos = (data.photos ?? []).flatMap(photo => {
    if (!safePhoto(photo.path)) throw new Error('照片相對路徑無效');
    const bytes = contents[prefix + photo.path];
    if (!bytes && !photo.deletedAt) return [];
    return [{ ...photo, blob: new Blob(bytes ? [Uint8Array.from(bytes).buffer] : [], { type: 'image/jpeg' }) } satisfies Photo];
  });
  return data;
}

export function reviveBundle(bundle: Bundle, localVehicle: Vehicle | undefined, at: string): Bundle {
  const vehicle = bundle.vehicles?.[0];
  if (!vehicle || vehicle.deletedAt || !localVehicle?.deletedAt || localVehicle.id !== vehicle.id) return bundle;

  const latest = Math.max(Date.parse(localVehicle.deletedAt), Date.parse(localVehicle.updatedAt));
  const updatedAt = Date.parse(at) > latest ? at : taipei(new Date(latest + 1));
  return Object.fromEntries((Object.keys(bundle) as TableName[]).map(name => [
    name, name === 'reminders' ? bundle[name] : bundle[name]?.map(row => ({ ...row, updatedAt, syncState: 'dirty' })),
  ]));
}

function vehicleFolders(contents: Record<string, Uint8Array>) {
  return Object.keys(contents).filter(path => /^(?:[^/]+\/)?vehicle\.csv$/.test(path)).map(path => path.slice(0, -11));
}

export async function importZip(repo: Repository, file: Blob) {
  let contents = unzipSync(new Uint8Array(await file.arrayBuffer()));
  let folders = vehicleFolders(contents);
  if (!folders.length) {
    const packed = Object.keys(contents).filter(path => path.split('/').at(-1) === 'ridewell-backup.zip');
    if (packed.length > 1) throw new Error('壓縮檔中有多份 RideWell 備份，請分別匯入');
    if (packed.length === 1) {
      contents = unzipSync(contents[packed[0]]);
      folders = vehicleFolders(contents);
    }
  }
  if (!folders.length) throw new Error('找不到車輛 CSV');
  const all: Partial<Record<TableName, Row[]>> = {};
  for (const folder of folders) {
    const parsed = parseFolder(contents, folder);
    const vehicle = parsed.vehicles![0];
    const localVehicle = vehicle.deletedAt ? undefined :
      (await repo.list('vehicles', vehicle.id, true)).find(row => row.id === vehicle.id);
    const bundle = reviveBundle(parsed, localVehicle, taipei());
    for (const key of Object.keys(bundle) as TableName[]) (all[key] ??= []).push(...(bundle[key] ?? []));
  }
  await repo.merge(all as Bundle);
  return folders.length;
}

export function download(name: string, data: BlobPart, type = 'application/octet-stream') {
  const url = URL.createObjectURL(new Blob([data], { type }));
  const link = Object.assign(document.createElement('a'), { href: url, download: name });
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
}
