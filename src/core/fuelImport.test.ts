import { webcrypto } from 'node:crypto';
import { strToU8, zipSync } from 'fflate';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { EnergyLog, Vehicle } from '../data/model';
import { buildImportRows, fuelTemplate, importFuelGrade, parseFull, parseImportDate, parseImportNumber, toEnergyLogs } from './fuelImport';
import { parseImportTime, readImportFile } from './importTable';
import { readXlsx, writeXlsx } from './xlsx';

const stamp = '2024-03-15T12:00:00.000+08:00';
const now = new Date('2024-05-01T00:00:00Z');
const vehicle: Vehicle = {
  id: 'car', vehicleId: 'car', name: '測試車', plate: '', type: 'car', powertrain: 'gas',
  odometer: 0, defaultFuel: '92', specs: [], createdAt: stamp, updatedAt: stamp, deletedAt: null,
};
const original: EnergyLog = {
  id: 'original', vehicleId: vehicle.id, at: '2024-03-14T18:00:00Z', createdAt: stamp, updatedAt: stamp,
  deletedAt: null, kind: 'fuel', odometer: 35210, odometerMissing: true, amountMissing: true,
  place: '油站', note: '原備註', photoPath: 'old.jpg', photoPaths: ['old.jpg'], fuel: '98', liters: 10, amount: 900, full: false,
};

beforeEach(() => {
  vi.stubGlobal('localStorage', { getItem: () => 'test-device' });
  vi.stubGlobal('crypto', webcrypto);
});
afterEach(() => vi.unstubAllGlobals());

describe('匯入共用解析', () => {
  it.each([
    '20240315', 20240315, '2024/3/15', '2024-03-15', '2024.03.15', '113/03/15',
    '113-3-15', '1130315', 1130315, 45366, '45366', 45366.75, ' ２０２４／３／１５ ',
  ])('將 %s 解析為西元日期', input => {
    expect(parseImportDate(input)).toBe('2024-03-15');
  });

  it('驗證閏日與 Excel 1900 日期', () => {
    expect(parseImportDate('20240229')).toBe('2024-02-29');
    expect(parseImportDate('20240230')).toBeUndefined();
    expect(parseImportDate('113/02/30')).toBeUndefined();
    expect(parseImportDate('2024-13-01')).toBeUndefined();
    expect(parseImportDate(59)).toBe('1900-02-28');
    expect(parseImportDate(60)).toBeUndefined();
    expect(parseImportDate(61)).toBe('1900-03-01');
  });

  it.each(['0315', '315', 315, '3/15', '03-15', '3.15'])('以指定年度解析月日 %s', input => {
    expect(parseImportDate(input, 2024)).toBe('2024-03-15');
  });

  it('驗證月日的日期範圍並保留 Excel 完整日期', () => {
    expect(parseImportDate(1231, 2024)).toBe('2024-12-31');
    expect(parseImportDate('0230', 2024)).toBeUndefined();
    expect(parseImportDate('0229', 2023)).toBeUndefined();
    expect(parseImportDate(45366, 2023)).toBe('2024-03-15');
  });

  it.each(['0830', '830', 830, '8:30', '08:30', 8.5 / 24])('解析時間 %s', input => {
    expect(parseImportTime(input)).toBe('08:30');
  });

  it('支援晚間和零點時間並拒絕無效值', () => {
    expect(parseImportTime('20:15')).toBe('20:15');
    expect(parseImportTime(0)).toBe('00:00');
    for (const input of ['24:00', '08:60', '2460', '晚上', -0.5, 1]) {
      expect(parseImportTime(input)).toBeUndefined();
    }
  });

  it('清理數字、單位及幣別', () => {
    expect(parseImportNumber(' ＮＴ＄ １，２３４．５０ 元 ')).toBe(1234.5);
    expect(parseImportNumber('$10')).toBe(10);
    expect(parseImportNumber('30 公升')).toBe(30);
    expect(parseImportNumber('2 L')).toBe(2);
    expect(parseImportNumber('12,000 公里')).toBe(12000);
    expect(parseImportNumber('3 km')).toBe(3);
    expect(parseImportNumber('　 ')).toBeUndefined();
    expect(parseImportNumber('12次')).toBeNaN();
    expect(parseImportNumber('＄')).toBeNaN();
  });

  it('辨識加滿、未加滿與不明標記', () => {
    for (const value of ['', '是', 'Y', 'y', 'yes', 1, 'true', 'V', 'v', '✓', '○', '加滿']) expect(parseFull(value)).toBe(true);
    for (const value of ['否', 'N', 'n', 'no', 0, 'false', 'X', 'x', '未加滿']) expect(parseFull(value)).toBe(false);
    expect(parseFull('可能')).toBeUndefined();
  });
});

describe('加油匯入', () => {
  it('辨識前五列的表頭別名、括號與欄位順序，略過範例及空列', () => {
    const rows = buildImportRows([
      ['說明'], [], ['範例一', 1, 2, 3], ['提示'],
      ['油量', ' ODOMETER ', '加油日期（20240315）', '實付金額', '每公升單價', '加滿', '備註'],
      [30.5, 35210, '20240315', 909, 29.8, '是', '範例，可刪除'], [],
      ['30L', '36,000', '20240316', 'NT$ 999', '', 'N'],
    ], [], vehicle);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      line: 8, date: '2024-03-16', odometer: 36000, liters: 30, unitPrice: 33.3, amount: 999,
      full: false, calculated: 'unitPrice', errors: [],
    });
    expect(buildImportRows(fuelTemplate, [], vehicle)).toEqual([]);
  });

  it('無表頭時依序讀取，分別計算三個可留空的欄位', () => {
    const rows = buildImportRows([
      ['20240315', '', '', 35000, 30.5, 29.8],
      ['20240316', '', '', 35001, '', 30.1, 1000, '', '否'],
      ['20240317', '', '', 35002, 23, '', 640, '', '是'],
    ], [], vehicle);
    expect(rows).toMatchObject([
      { line: 1, amount: 909, calculated: 'amount', full: undefined, errors: [] },
      { line: 2, liters: 33.22, calculated: 'liters', full: false, errors: [] },
      { line: 3, unitPrice: 27.83, calculated: 'unitPrice', errors: [] },
    ]);
  });

  it('標示金額偏差、里程倒退、檔內重複及無效資料', () => {
    const rows = buildImportRows([
      ['20240316', '', '', 33000, 30, 30, 950],
      ['20240316', '', '', 33000, 30, 30, 900],
      ['29990101', '', '', 0, -1, '錯', '', '', '不明'],
      ['20240230', '', '', '', 30],
    ], [{ ...original, odometerMissing: false }], vehicle);
    expect(rows[0].warnings).toEqual(['金額與公升×單價不符', expect.stringContaining('里程低於上一筆')]);
    expect(rows[1].errors).toContain('與第 1 列重複');
    expect(rows[2].errors).toEqual(['日期不能在未來']);
    expect(rows[2].warnings).toEqual(expect.arrayContaining([
      '里程無法辨識，已略過', '公升數無法辨識，已略過', '單價無法辨識，已略過', '是否加滿無法辨識，已略過',
    ]));
    expect(rows[3].errors).toEqual(['日期格式錯誤']);
  });

  it('以台北日期找既有重複並略過或覆蓋，保留原始資料及照片', () => {
    const existing: EnergyLog[] = [
      { ...original, id: 'charge', kind: 'charge' }, { ...original, id: 'deleted', deletedAt: stamp },
      { ...original, id: 'other-car', vehicleId: 'other' }, original,
    ];
    const rows = buildImportRows([['20240315', '', '', 35210, 30.5, 29.8, '', '', '是']], existing, vehicle);
    expect(rows[0].duplicateOf).toBe(original.id);
    expect(buildImportRows([['20240315', '', '', 35210, 30.5, 29.8]], existing.slice(0, 3), vehicle)[0].duplicateOf).toBeUndefined();
    const options = { existing, vehicle, fuel: '95', now };
    expect(toEnergyLogs(rows, { ...options, duplicates: 'skip' })).toEqual({ logs: [], added: 0, overwritten: 0, skipped: 1 });
    const result = toEnergyLogs(rows, { ...options, duplicates: 'overwrite' });
    expect(result).toMatchObject({ added: 0, overwritten: 1, skipped: 0 });
    expect(result.logs[0]).toMatchObject({
      id: original.id, at: original.at, photoPaths: original.photoPaths, photoPath: original.photoPath,
      place: original.place, note: original.note, fuel: original.fuel, liters: 30.5, unitPrice: 29.8, amount: 909,
      full: true, syncState: 'dirty', odometerMissing: undefined, amountMissing: undefined,
    });
  });

  it('依列年度或畫面年度解析月日，完整日期忽略年度', () => {
    const rows = buildImportRows([
      ['日期', 'Year', 'time', '里程', '單價', '金額'],
      [315, 113, '08:30', 1000, 30, 300],
      ['03-16', '', '', 1100, 30, 300],
      ['3.17', '未填', '08:99', 1200, 30, 300],
      [45366, '未填', '', 1300, 30, 300],
      [1231, '', '', 1400, 30, 300],
    ], [], vehicle, 1912);
    expect(rows.map(row => row.date)).toEqual([
      '2024-03-15', '1912-03-16', '1912-03-17', '2024-03-15', '1912-12-31',
    ]);
    expect(rows.every(row => !row.errors.length)).toBe(true);
    expect(rows[2].warnings).toEqual(expect.arrayContaining(['年度格式錯誤', '時間格式錯誤']));
    const future = buildImportRows([['12/31', '', '', 2000, 10, 30]], [], vehicle, 2999);
    expect(future[0].errors).toContain('日期不能在未來');
  });

  it('辨識油品別名並警告無法辨識的油品', () => {
    const grades = [92, '92無鉛', '九二', 95, '95無鉛', '九五', 98, '98無鉛', '九八', '柴油', '超級柴油', 'DiEsEl', '其他'];
    const rows = buildImportRows([
      ['油種', '日期', '里程', '公升數', '單價'],
      ...grades.map((grade, index) => [grade, 20240315, index + 1, 10, 30]),
    ], [], vehicle);
    expect(rows.map(row => row.fuel)).toEqual([
      '92', '92', '92', '95', '95', '95', '98', '98', '98', 'diesel', 'diesel', 'diesel', undefined,
    ]);
    expect(rows.at(-1)).toMatchObject({ errors: [], warnings: ['油品無法辨識，已略過'] });
  });

  it('寫入加油選填欄，覆蓋時保留未填欄位及原始時間', () => {
    const table = [
      ['日期', '里程', '公升數', '金額', 'Fuel', '加油站', 'listPrice', 'pumpAmount', 'dashEfficiency', 'note', '時間', '是否加滿'],
      [20240315, 35210, 20, 580, '95無鉛', '新站', 30, 600, 13.5, '新備註', '0830', '否'],
    ];
    const fields = { fuel: '95', place: '新站', listPrice: 30, pumpAmount: 600, dashEfficiency: 13.5, note: '新備註',
      at: '2024-03-15T08:30:00.000+08:00', full: false };
    for (const existing of [[], [original]]) {
      const rows = buildImportRows(table, existing, vehicle);
      const result = toEnergyLogs(rows, { vehicle, existing, duplicates: 'overwrite', fuel: '92', now });
      expect(result.logs[0]).toMatchObject(fields);
    }
    const existing = [{ ...original, listPrice: 31, pumpAmount: 910, dashEfficiency: 9 }];
    const rows = buildImportRows([[20240315, '', '', 35210, 20, 29]], existing, vehicle);
    const result = toEnergyLogs(rows, { vehicle, existing, duplicates: 'overwrite', fuel: '92', now });
    expect(result.logs[0]).toMatchObject({
      at: original.at, fuel: original.fuel, place: original.place, note: original.note, full: false,
      listPrice: 31, pumpAmount: 910, dashEfficiency: 9,
    });
  });

  it('接受只有日期與金額的紀錄，跳過沒有日期和只有日期的列', () => {
    const rows = buildImportRows([
      ['日期', '金額', '里程', '備註'],
      [20240315, 900],
      ['', 100],
      [20240316],
      [20240317, '', '不詳', '補登'],
    ], [], vehicle);
    expect(rows[1].errors).toEqual(['沒有日期，這列略過']);
    expect(rows[2].errors).toEqual(['只有日期，沒有其他資料']);
    expect(rows[3].warnings).toContain('里程無法辨識，已略過');
    const { logs, added } = toEnergyLogs(rows, { vehicle, existing: [], duplicates: 'skip', fuel: '95', now });
    expect(added).toBe(2);
    expect(logs[0]).toMatchObject({ odometer: 0, odometerMissing: true, liters: undefined, amount: 900 });
    expect(logs[1]).toMatchObject({ odometer: 0, odometerMissing: true, amount: 0, amountMissing: true });
  });

  it('比對缺里程的重複紀錄並保留覆蓋時未填的欄位', () => {
    const partial = { ...original, odometer: 0, amountMissing: undefined, unitPrice: 90 };
    const existing = [partial, { ...original, id: 'complete', odometerMissing: false, amountMissing: false }];
    const rows = buildImportRows([
      ['日期', '金額', '里程', '公升數'],
      [20240315, 900],
      [20240315, 900],
      [20240315, '', '', 10],
      [20240315, '', 35210],
    ], existing, vehicle);
    expect(rows[0].duplicateOf).toBe(partial.id);
    expect(rows[1].errors).toEqual(['與第 2 列重複']);
    expect(rows[2].duplicateOf).toBe(partial.id);
    expect(rows[3].duplicateOf).toBe('complete');
    const { logs } = toEnergyLogs(rows, { vehicle, existing, duplicates: 'overwrite', fuel: '95', now });
    expect(logs[0]).toMatchObject({ id: partial.id, odometerMissing: true, liters: 10, unitPrice: 90, amount: 900 });
    expect(logs.at(-1)).toMatchObject({ id: 'complete', odometer: 35210, amount: 900, amountMissing: false });
  });

  it('新增同日資料依里程由中午起逐分鐘排列', () => {
    const rows = buildImportRows([
      [20240315, '', '', 36000, 20, 30], [20240315, '', '', 35000, 30, 29], [20240316, '', '', 36100, 10, 30],
    ], [], vehicle);
    const existing = [original];
    expect(importFuelGrade([], vehicle)).toBe('92');
    const result = toEnergyLogs(rows, { vehicle, existing, fuel: importFuelGrade(existing, vehicle), duplicates: 'skip', now });
    expect(result).toMatchObject({ added: 3, overwritten: 0, skipped: 0 });
    expect(result.logs.map(row => [row.odometer, row.at])).toEqual([
      [35000, stamp], [36000, '2024-03-15T12:01:00.000+08:00'], [36100, '2024-03-16T12:00:00.000+08:00'],
    ]);
    expect(result.logs[0]).toMatchObject({ fuel: '98', full: true, note: '批次匯入', photoPaths: [], deviceId: 'test-device', createdAt: '2024-05-01T08:00:00.000+08:00' });
  });
});

describe('試算表檔案', () => {
  it('XLSX 可來回保留中文、數字、空格和 XML 特殊字元', () => {
    const table = [...fuelTemplate, [' 油量 & < > " \' ', 20240315, '', 0]];
    expect(readXlsx(writeXlsx(table, { colWidths: [12, 18] }))).toEqual(table);
  });

  it('依工作簿順序讀取首張工作表並支援共用字串、稀疏位置及布林值', () => {
    const bytes = zipSync({
      'xl/workbook.xml': strToU8('<workbook><sheets><sheet name="首張" r:id="rId8"/></sheets></workbook>'),
      'xl/_rels/workbook.xml.rels': strToU8('<Relationships><Relationship Id="rId8" Target="/xl/worksheets/sheet8.xml"/></Relationships>'),
      'xl/sharedStrings.xml': strToU8('<sst><si><r><t>機&#x6CB9;</t></r><r><t>&amp;&#65;</t></r></si></sst>'),
      'xl/worksheets/sheet8.xml': strToU8('<worksheet><sheetData><row r="3"><c r="B3" t="s"><v>0</v></c><c r="D3" t="b"><v>0</v></c><c r="E3" t="str"><v>&quot;文字&quot;</v></c><c r="F3"/><c r="G3"><v>45366</v></c></row></sheetData></worksheet>'),
    });
    expect(readXlsx(bytes)).toEqual([[], [], ['', '機油&A', '', '0', '"文字"', '', 45366]]);
  });

  it('讀取含 BOM 的 CSV、Big5 文字檔並提示舊 Excel 格式', async () => {
    const file = (name: string, bytes: Uint8Array) =>
      ({ name, arrayBuffer: async () => Uint8Array.from(bytes).buffer } as File);
    expect(await readImportFile(file('test.csv', strToU8('\uFEFF日期,里程\n20240315,1000'))))
      .toEqual([['日期', '里程'], ['20240315', '1000']]);
    expect(await readImportFile(file('test.txt', Uint8Array.of(0xa4, 0xe9, 0xb4, 0xc1))))
      .toEqual([['日期']]);
    await expect(readImportFile(file('test.xls', Uint8Array.of(0)))).rejects.toThrow('請另存成 .xlsx 或 CSV');
  });
});
