import { describe, it, expect, vi } from 'vitest';
import { unzipSync, strFromU8, strToU8, zipSync } from 'fflate';
import { readCsv, writeCsv } from '../core/csv';
import { exportZip, importZip } from './exchange';
import type { Bundle, Due, DueSeries, Row } from './model';
import type { Repository } from './repo';
import { recordPhotoPaths } from './photos';
import { fromSheets, sheetConflicts, toSheets } from '../sync/sheets';

const row: Row = {
  id: 'v', vehicleId: 'v', createdAt: '2026-12-01T00:00:00+08:00',
  updatedAt: '2026-12-01T00:00:00+08:00', deletedAt: null, syncState: 'dirty',
};
const records: Bundle = {
  vehicles: [{ ...row, name: '測試,車', plate: '', type: 'car', powertrain: 'gas', odometer: 0, specs: [] }],
  energy_logs: [{ ...row, id: 'fuel', kind: 'fuel', amount: 600, unitPrice: 30, listPrice: 31, pumpAmount: 620, dashEfficiency: 10.8, liters: 20, full: false, odometer: 100, at: row.createdAt, place: '', note: '逗號,與"引號"\n換行' }],
  adv_checks: [{ ...row, id: 'check', title: '保養', at: '2026-12-02', shop: '', odometer: 100, note: '', amount: 0 }],
  adv_items: [
    { ...row, id: 'item1', checkId: 'check', system: '煞車', item: '卡鉗', action: 'lube', note: '', metrics: [] },
    { ...row, id: 'item2', checkId: 'check', system: '輪胎', item: '胎紋', action: 'inspect', note: '', metrics: [{ key: '前輪', value: '4 mm' }] },
  ],
  notes: [{ ...row, id: 'note', title: '異音', at: row.createdAt, odometer: 100, resolved: false }],
  note_entries: [{ ...row, id: 'entry', noteId: 'note', kind: 'mechanic', at: row.createdAt, content: '檢查胎紋', deletedAt: row.updatedAt }],
  photos: [{ ...row, id: 'picture', path: 'photos/2026-12/picture.jpg', blob: new Blob([new Uint8Array([255, 216, 255])], { type: 'image/jpeg' }) }],
};
function mockRepo() {
  return { list: vi.fn((name: keyof Bundle) => Promise.resolve(records[name] ?? [])), merge: vi.fn(async (_bundle: Bundle) => {}) };
}

it('保養和車況筆記備份保留四張照片，舊版仍能讀取單張照片', async () => {
  const photos = Array.from({ length: 4 }, (_, index) => ({
    ...records.photos![0], id: 'wheel-' + index, path: 'photos/2026-12/wheel-' + index + '.jpg',
    blob: new Blob([new Uint8Array([255, 216, index])], { type: 'image/jpeg' }),
  }));
  const photoPaths = photos.map(photo => photo.path);
  const photoPath = photoPaths[0];
  const service = { ...records.adv_checks![0], title: '輪胎', photoPath, photoPaths };
  const entry = { ...records.note_entries![0], deletedAt: null, photoPath, photoPaths };
  const bundle: Bundle = { ...records, services: [service], note_entries: [entry], photos };
  const merge = vi.fn(async (_bundle: Bundle) => {});
  const repo = { list: vi.fn((name: keyof Bundle) => Promise.resolve(bundle[name] ?? [])), merge } as unknown as Repository;
  const contents = unzipSync(await exportZip(repo, 'v'));

  await importZip(repo, new Blob([Uint8Array.from(zipSync(contents)).buffer]));
  const restored = merge.mock.calls[0][0];
  expect(restored.photos?.map(photo => photo.path)).toEqual(photoPaths);
  expect(recordPhotoPaths(restored.services?.[0])).toEqual(photoPaths);
  expect(recordPhotoPaths(restored.note_entries?.[0])).toEqual(photoPaths);
  expect(await Promise.all(restored.photos!.map(async photo => new Uint8Array(await photo.blob.arrayBuffer())[2]))).toEqual([0, 1, 2, 3]);

  const sheet = toSheets('v', '車輛', bundle);
  expect(fromSheets(sheet).services?.[0].photoPaths).toEqual(photoPaths);
  expect(fromSheets(sheet).note_entries?.[0].photoPaths).toEqual(photoPaths);
  for (const tab of sheet.tabs.filter(tab => tab.title === 'services' || tab.title === 'note_entries')) {
    tab.values = tab.values.map(cells => cells.slice(0, tab.title === 'services' ? -1 : -5));
  }
  expect(recordPhotoPaths(fromSheets(sheet).services?.[0])).toEqual([photoPath]);
  expect(recordPhotoPaths(fromSheets(sheet).note_entries?.[0])).toEqual([photoPath]);

  for (const [path, count] of [['ride-v/services.csv', 1], ['ride-v/notes.csv', 5]] as const) {
    contents[path] = strToU8(writeCsv(readCsv(strFromU8(contents[path])).map(cells => cells.slice(0, -count))));
  }
  await importZip(repo, new Blob([Uint8Array.from(zipSync(contents)).buffer]));
  const legacy = merge.mock.calls[1][0];
  expect(recordPhotoPaths(legacy.services?.[0])).toEqual([photoPath]);
  expect(recordPhotoPaths(legacy.note_entries?.[0])).toEqual([photoPath]);
});
describe('車況筆記紀錄欄位', () => {
  const photo = { ...records.photos![0], id: 'burnt', path: 'photos/2026-12/burnt.jpg' };
  const entry = { ...records.note_entries![0], deletedAt: null, endAt: '2026-12-23T12:30:00.000+08:00', amount: 3000,
    inCost: true, inReport: false, photoPath: photo.path, photoPaths: [photo.path] };
  const bundle: Bundle = { ...records, note_entries: [entry], photos: [...records.photos!, photo] };
  const merge = vi.fn(async (_bundle: Bundle) => {});
  const repo = { list: vi.fn((name: keyof Bundle) => Promise.resolve(bundle[name] ?? [])), merge } as unknown as Repository;

  it('ZIP 與 Sheets 往返保留結束時間、金額與勾選，缺新欄位的上一版也能匯入', async () => {
    const contents = unzipSync(await exportZip(repo, 'v'));
    expect(contents['ride-v/' + photo.path]).toBeDefined();
    await importZip(repo, new Blob([Uint8Array.from(zipSync(contents)).buffer]));
    expect(merge.mock.lastCall![0].note_entries?.[0]).toMatchObject(entry);
    expect(fromSheets(toSheets('v', '車輛', bundle)).note_entries?.[0]).toMatchObject(entry);
    const path = 'ride-v/notes.csv';
    contents[path] = strToU8(writeCsv(readCsv(strFromU8(contents[path])).map(cells => cells.slice(0, -4))));
    await importZip(repo, new Blob([Uint8Array.from(zipSync(contents)).buffer]));
    const legacy = merge.mock.lastCall![0].note_entries?.[0];
    expect(legacy).toMatchObject({ content: entry.content, photoPaths: [photo.path] });
    expect(legacy).not.toHaveProperty('endAt');
    expect(legacy).not.toHaveProperty('inCost');
  });
  it('主題備註往返保留，沒有備註欄的舊備份仍能匯入主題與紀錄', async () => {
    const topic = { ...records.notes![0], note: '只在內循環發生\n先觀察' };
    const noted: Bundle = { ...bundle, notes: [topic] };
    const list = vi.fn((name: keyof Bundle) => Promise.resolve(noted[name] ?? []));
    const contents = unzipSync(await exportZip({ list, merge } as unknown as Repository, 'v'));
    await importZip(repo, new Blob([Uint8Array.from(zipSync(contents)).buffer]));
    expect(merge.mock.lastCall![0].notes?.[0]).toMatchObject(topic);
    expect(fromSheets(toSheets('v', '車輛', noted)).notes?.[0]).toMatchObject(topic);

    const path = 'ride-v/notes.csv';
    const csv = readCsv(strFromU8(contents[path]));
    const index = csv[0].indexOf('明細－識別碼') - 1;
    expect(csv[0][index]).toBe('備註');
    const old = csv.map(cells => cells.filter((_, i) => i !== index));
    for (const removed of [0, 4, 5]) {
      contents[path] = strToU8(writeCsv(old.map(cells => cells.slice(0, cells.length - removed))));
      await importZip(repo, new Blob([Uint8Array.from(zipSync(contents)).buffer]));
      const restored = merge.mock.lastCall![0];
      expect(restored.notes?.[0]).toMatchObject(records.notes![0]);
      expect(restored.notes?.[0]).not.toHaveProperty('note');
      expect(restored.note_entries?.[0]).toMatchObject({ id: entry.id, content: entry.content });
    }
  });
  it('雲端備份不含車況筆記照片，還原後紀錄仍在', async () => {
    const zip = await exportZip(repo, 'v', { cloud: true });
    const contents = unzipSync(zip);
    expect(contents['ride-v/' + photo.path]).toBeUndefined();
    expect(strFromU8(contents['ride-v/photos.csv'])).not.toContain(photo.path);
    expect(contents['ride-v/photos/2026-12/picture.jpg']).toBeDefined();
    await importZip(repo, new Blob([Uint8Array.from(zip).buffer]));
    expect(merge.mock.lastCall![0].note_entries?.[0]).toMatchObject(entry);
    expect(merge.mock.lastCall![0].photos?.map(row => row.id)).toEqual(['picture']);
  });
});
it('接受含車輛備份 ZIP 和試算表的 Google Drive 資料夾下載', async () => {
  const mock = mockRepo();
  const repo = mock as unknown as Repository;
  const inner = await exportZip(repo, 'v');
  const packed = zipSync({ '車輛/ridewell-backup.zip': inner, '車輛/能源補給.xlsx': new Uint8Array() });
  expect(await importZip(repo, new Blob([Uint8Array.from(packed).buffer]))).toBe(1);
  expect(mock.merge.mock.calls[0][0].energy_logs).toEqual(expect.arrayContaining([
    expect.objectContaining({ amount: 600, unitPrice: 30, liters: 20 }),
  ]));
});

describe('停車費攤提欄位', () => {
  const expense = { ...row, id: 'park', kind: 'parking' as const, amount: 6000, at: '2026-12-01', note: '', title: '季繳車位', months: 3, startMonth: '2026-12' };
  const bundle: Bundle = { ...records, expenses: [expense] };
  it('備份與試算表保留攤提月數與起始月，舊版缺欄位也能匯入', async () => {
    const merge = vi.fn(async (_bundle: Bundle) => {});
    const repo = { list: vi.fn((name: keyof Bundle) => Promise.resolve(bundle[name] ?? [])), merge } as unknown as Repository;
    const contents = unzipSync(await exportZip(repo, 'v'));
    await importZip(repo, new Blob([Uint8Array.from(zipSync(contents)).buffer]));
    expect(merge.mock.calls[0][0].expenses?.[0]).toMatchObject(expense);
    const path = 'ride-v/expenses.csv';
    contents[path] = strToU8(writeCsv(readCsv(strFromU8(contents[path])).map(cells => cells.slice(0, -3))));
    await importZip(repo, new Blob([Uint8Array.from(zipSync(contents)).buffer]));
    expect(merge.mock.calls[1][0].expenses?.[0]).toMatchObject({ id: 'park', amount: 6000 });
    expect(merge.mock.calls[1][0].expenses?.[0]).not.toHaveProperty('months');
    const sheet = toSheets('v', '車輛', bundle);
    expect(fromSheets(sheet).expenses?.[0]).toMatchObject(expense);
    const tab = sheet.tabs.find(item => item.title === 'expenses')!;
    tab.values = tab.values.map(cells => cells.slice(0, -3));
    expect(fromSheets(sheet).expenses?.[0]).toMatchObject({ id: 'park', amount: 6000 });
  });
});

describe('車險欄位', () => {
  it('ZIP 與 Sheets 保留保障項目和攤提，並可讀取舊版或留空的欄位', async () => {
    const legacy: Due = { ...row, id: 'tax', kind: 'license', dueOn: '2026-04-30' };
    const policy: Due = {
      ...row, id: 'policy', kind: 'voluntary', insurer: '測試產險', policyNo: '001234',
      startsOn: '2026-07-01', dueOn: '2027-07-01', paidOn: '2026-06-30', amount: 12000,
      coverages: [{ item: '第三人責任險－傷害', limit: '每人 300 萬', deductible: '免自負額', premium: 12000, note: '依條款' }],
      note: '年度保單', months: 12, startMonth: '2026-07',
    };
    const bundle = { ...records, dues: [policy, legacy] };
    const mock = mockRepo();
    mock.list.mockImplementation(name => Promise.resolve(bundle[name] ?? []));
    const repo = mock as unknown as Repository;
    const contents = unzipSync(await exportZip(repo, 'v'));
    await importZip(repo, new Blob([Uint8Array.from(zipSync(contents)).buffer]));
    expect(mock.merge.mock.calls[0][0].dues).toEqual(expect.arrayContaining([
      expect.objectContaining(policy), expect.objectContaining(legacy),
    ]));
    const optional = ['paidOn', 'insurer', 'policyNo', 'startsOn', 'coverages', 'note', 'months', 'startMonth'] as const;
    const imported = mock.merge.mock.calls[0][0].dues?.find(due => due.id === legacy.id);
    for (const key of optional) expect(imported).not.toHaveProperty(key);

    const path = 'ride-v/dues.csv';
    contents[path] = strToU8(writeCsv(readCsv(strFromU8(contents[path])).map(cells => cells.slice(0, -9))));
    await importZip(repo, new Blob([Uint8Array.from(zipSync(contents)).buffer]));
    expect(mock.merge.mock.calls[1][0].dues?.find(due => due.id === policy.id)).not.toHaveProperty('coverages');

    const sheet = toSheets('v', '車輛', bundle);
    expect(fromSheets(sheet).dues?.[0]).toMatchObject(policy);
    for (const key of optional) expect(fromSheets(sheet).dues?.[1]).not.toHaveProperty(key);
    const tab = sheet.tabs.find(item => item.title === 'dues')!;
    tab.values = tab.values.map(cells => cells.slice(0, -9));
    expect(fromSheets(sheet).dues?.[0]).not.toHaveProperty('coverages');
  });
});

describe('每年固定費用欄位', () => {
  const series: DueSeries = { id: 'annual-tax', kind: 'license', amount: 3920, monthDay: '04-30', fromYear: 2022, untilYear: 2026 };
  const due: Due = { ...row, id: 'annual-tax-2026', kind: 'license', amount: 3920, dueOn: '2026-04-30',
    seriesId: series.id, estimated: true };
  const bundle: Bundle = {
    ...records, dues: [due], settings: [{ ...row, advanced: false,
      colors: { energy: '#fff', maintenance: '#fff', dues: '#fff', cost: '#fff', calendar: '#fff' },
      palette: [], include: { parking: true, etc: true, fine: true, other: true },
      learning: false, reminders: true, reminderDays: [7], dueSeries: [series],
    }],
  };

  function backupRepo() {
    const mock = mockRepo();
    mock.list.mockImplementation(name => Promise.resolve(bundle[name] ?? []));
    return { mock, repo: mock as unknown as Repository };
  }

  it('ZIP 與 Sheets 往返保留每年固定設定及預估紀錄', async () => {
    const { mock, repo } = backupRepo();
    const zip = await exportZip(repo, 'v');
    await importZip(repo, new Blob([Uint8Array.from(zip).buffer]));
    const sheet = toSheets('v', '車輛', bundle);
    for (const imported of [mock.merge.mock.calls[0][0], fromSheets(sheet)]) {
      expect(imported.dues?.[0]).toMatchObject(due);
      expect(imported.settings?.[0].dueSeries).toEqual([series]);
    }
  });

  it('ZIP 與 Sheets 可以匯入缺少每年固定欄位的舊格式', async () => {
    const { mock, repo } = backupRepo();
    const contents = unzipSync(await exportZip(repo, 'v'));
    const sheet = toSheets('v', '車輛', bundle);
    for (const [name, count] of [['dues', 2], ['settings', 1]] as const) {
      const path = 'ride-v/' + name + '.csv';
      const trim = (cells: string[]) => cells.slice(0, -count);
      contents[path] = strToU8(writeCsv(readCsv(strFromU8(contents[path])).map(trim)));
      const tab = sheet.tabs.find(item => item.title === name)!;
      tab.values = tab.values.map(trim);
    }
    await importZip(repo, new Blob([Uint8Array.from(zipSync(contents)).buffer]));
    for (const imported of [mock.merge.mock.calls[0][0], fromSheets(sheet)]) {
      expect(imported.dues?.[0]).toMatchObject({ id: due.id, amount: due.amount });
      expect(imported.dues?.[0]).not.toHaveProperty('seriesId');
      expect(imported.dues?.[0]).not.toHaveProperty('estimated');
      expect(imported.settings?.[0]).toMatchObject({ id: row.id, reminders: true });
      expect(imported.settings?.[0]).not.toHaveProperty('dueSeries');
    }
  });
});

describe('車價估值欄位', () => {
  it.each([1, 3])('匯入少 %i 個車輛欄位的舊備份 ZIP', async removed => {
    const vehicle = { ...records.vehicles![0], purchasePrice: 960000, purchaseCondition: 'new' as const };
    const bundle: Bundle = { ...records, vehicles: [vehicle] };
    const merge = vi.fn(async (_bundle: Bundle) => {});
    const repo = { list: vi.fn((name: keyof Bundle) => Promise.resolve(bundle[name] ?? [])), merge } as unknown as Repository;
    const contents = unzipSync(await exportZip(repo, 'v'));
    const path = 'ride-v/vehicle.csv';
    const csv = readCsv(strFromU8(contents[path]));
    expect(csv[0].slice(-3)).toEqual(['購車價格', '車價估值', '購入車況']);
    contents[path] = strToU8(writeCsv(csv.map(cells => cells.slice(0, -removed))));
    expect(await importZip(repo, new Blob([Uint8Array.from(zipSync(contents)).buffer]))).toBe(1);
    const imported = merge.mock.calls[0][0];
    expect(imported.vehicles?.[0]).toMatchObject(records.vehicles![0]);
    expect(imported.vehicles?.[0].purchaseCondition).toBeFalsy();
    expect(imported.energy_logs).toHaveLength(1);
  });
  it('試算表保留購車價格與估值，舊試算表缺欄位也能讀', () => {
    const vehicle = { ...records.vehicles![0], purchasePrice: 960000, purchaseCondition: 'new' as const, valuations: [{ id: 'x', at: '2026-12-01', amount: 672000, source: 'insurance' as const }] };
    const sheet = toSheets('v', '車輛', { ...records, vehicles: [vehicle] });
    expect(fromSheets(sheet).vehicles?.[0]).toMatchObject({ purchasePrice: 960000, purchaseCondition: 'new', valuations: vehicle.valuations });
    const tab = sheet.tabs.find(item => item.title === 'vehicles')!;
    tab.values = tab.values.map(cells => cells.slice(0, -3));
    expect(fromSheets(sheet).vehicles?.[0]).not.toHaveProperty('purchasePrice');
  });
});

describe('每車備份與 Sheets', () => {
  it('ZIP 保留 CSV BOM、明細、軟刪除及圖檔', async () => {
    const mock = mockRepo();
    const repo = mock as unknown as Repository;
    const zip = await exportZip(repo, 'v');
    const contents = unzipSync(zip);
    expect(strFromU8(contents['ride-v/energy.csv'])).toContain('公升,單據單價');
    expect(contents['ride-v/energy.csv'].slice(0, 3)).toEqual(Uint8Array.from([239, 187, 191]));
    expect(contents['ride-v/photos/2026-12/picture.jpg']).toEqual(Uint8Array.from([255, 216, 255]));
    expect(await importZip(repo, new Blob([Uint8Array.from(zip).buffer]))).toBe(1);
    expect(mock.merge).toHaveBeenCalledWith(expect.objectContaining({
      vehicles: [expect.objectContaining(records.vehicles![0])],
      energy_logs: [expect.objectContaining(records.energy_logs![0])],
      adv_checks: [expect.objectContaining(records.adv_checks![0])],
      adv_items: records.adv_items!.map(item => expect.objectContaining(item)),
      note_entries: [expect.objectContaining(records.note_entries![0])],
    }));
  });
  it('共用自訂提醒隨每台車備份並可還原', async () => {
    const reminder = { ...row, id: 'remind', vehicleId: 'shared', title: '保險續保', on: '2026-12-20', leadDays: 7, note: '', yearly: true, doneThrough: '2025-12-20' };
    const mock = { list: vi.fn((name: keyof Bundle) => Promise.resolve(name === 'reminders' ? [reminder] : records[name] ?? [])), merge: vi.fn(async (_bundle: Bundle) => {}) };
    const repo = mock as unknown as Repository;
    const zip = await exportZip(repo, 'v');
    expect(strFromU8(unzipSync(zip)['ride-v/reminders.csv'])).toContain('保險續保');
    await importZip(repo, new Blob([Uint8Array.from(zip).buffer]));
    expect(mock.merge).toHaveBeenCalledWith(expect.objectContaining({ reminders: [expect.objectContaining(reminder)] }));
  });
  it.each([1, 3, 5])('匯入少 %i 個欄位的舊版能源備份', async removed => {
    const mock = mockRepo();
    const repo = mock as unknown as Repository;
    const contents = unzipSync(await exportZip(repo, 'v'));
    const path = 'ride-v/energy.csv';
    const csv = readCsv(strFromU8(contents[path]));
    expect(csv[0].slice(-5)).toEqual(['加油機金額', '車上顯示油耗', '缺里程', '缺金額', '中油牌價']);
    csv[0][csv[0].indexOf('單據單價')] = '單價';
    contents[path] = strToU8(writeCsv(csv.map(cells => cells.slice(0, -removed))));
    const legacyZip = zipSync(contents);
    expect(await importZip(repo, new Blob([Uint8Array.from(legacyZip).buffer]))).toBe(1);
    const { pumpAmount, dashEfficiency, listPrice, ...legacyRow } = records.energy_logs![0];
    expect(mock.merge).toHaveBeenCalledWith(expect.objectContaining({
      energy_logs: [expect.objectContaining(legacyRow)],
    }));
    const imported = mock.merge.mock.calls[0][0].energy_logs?.[0];
    expect(imported).not.toHaveProperty('odometerMissing');
    expect(imported).not.toHaveProperty('amountMissing');
    expect(imported).not.toHaveProperty('listPrice');
    if (removed === 5) {
      expect(imported).not.toHaveProperty('pumpAmount');
      expect(imported).not.toHaveProperty('dashEfficiency');
    } else {
      expect(imported).toMatchObject({ pumpAmount, dashEfficiency });
    }
  });
  it('ZIP 與 Sheets 保留缺里程與缺金額旗標', async () => {
    const missing = { ...records.energy_logs![0], odometerMissing: true, amount: 0, amountMissing: true };
    const bundle = { ...records, energy_logs: [missing] };
    const mock = mockRepo();
    mock.list.mockImplementation(name => Promise.resolve(bundle[name] ?? []));
    const repo = mock as unknown as Repository;
    const zip = await exportZip(repo, 'v');
    await importZip(repo, new Blob([Uint8Array.from(zip).buffer]));
    expect(mock.merge.mock.calls[0][0].energy_logs?.[0]).toMatchObject(missing);
    expect(fromSheets(toSheets('v', '車輛', bundle)).energy_logs?.[0]).toMatchObject(missing);
  });
  it('建立每車工作表並回傳同資料列的修改衝突', () => {
    const sheets = toSheets('v', '車輛', records);
    expect(sheets.tabs.find(tab => tab.title === 'adv_items')?.values).toHaveLength(3);
    const energyTab = sheets.tabs.find(tab => tab.title === 'energy_logs');
    expect(energyTab?.protectedColumns).toEqual([0, 3, 4]);
    expect(energyTab?.values[0].at(-1)).toBe('listPrice');
    const legacy = { ...sheets, tabs: sheets.tabs.map(tab => tab === energyTab
      ? { ...tab, values: tab.values.map(cells => cells.slice(0, -1)) } : tab) };
    expect(fromSheets(legacy).energy_logs?.[0]).not.toHaveProperty('listPrice');
    expect(fromSheets(sheets).energy_logs?.[0]).toMatchObject(records.energy_logs![0]);
    const remote = { ...records, vehicles: records.vehicles?.map(vehicle => ({ ...vehicle, updatedAt: '2026-12-02T00:00:00+08:00' })) };
    expect(sheetConflicts(records, remote).map(conflict => conflict.table)).toEqual(['vehicles']);
  });
});
