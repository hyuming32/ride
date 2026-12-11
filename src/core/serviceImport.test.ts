import { webcrypto } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Service, Vehicle } from '../data/model';
import { buildServiceImportRows, normalizeServiceTitle, serviceTemplate, toServices } from './serviceImport';

const stamp = '2024-03-10T12:00:00.000+08:00';
const now = new Date('2024-05-01T00:00:00Z');
const vehicle: Vehicle = {
  id: 'ev', vehicleId: 'ev', name: '測試車', plate: '', type: 'car', powertrain: 'ev',
  odometer: 0, specs: [], createdAt: stamp, updatedAt: stamp, deletedAt: null,
};
const original: Service = {
  id: 'original', vehicleId: vehicle.id, at: '2024-03-10', createdAt: stamp, updatedAt: stamp,
  deletedAt: null, odometer: 35000, title: '煞車 / 濾 芯', amount: 1800, shop: '舊店家',
  note: '原備註', photoPath: 'receipt.jpg', preTrip: true,
};

beforeEach(() => {
  vi.stubGlobal('localStorage', { getItem: () => 'test-device' });
  vi.stubGlobal('crypto', webcrypto);
});
afterEach(() => vi.unstubAllGlobals());

describe('保養匯入', () => {
  it('統一項目分隔符，略過範例列，金額留空為零', () => {
    expect(normalizeServiceTitle(' 機油 、 機油芯,輪胎，電瓶/煞車；濾芯 ; 冷氣 ')).toBe('機油、機油芯、輪胎、電瓶、煞車、濾芯、冷氣');
    const rows = buildServiceImportRows([...serviceTemplate, ['20240315', '', 36000, '輪胎 / 煞車', '', ' 某某車業 ']], [], vehicle);
    expect(rows).toMatchObject([{ line: 4, title: '輪胎、煞車', amount: 0, shop: '某某車業', errors: [] }]);
    const result = toServices(rows, { vehicle, existing: [], duplicates: 'skip', now });
    expect(result).toMatchObject({ added: 1, skipped: 0, overwritten: 0 });
    expect(result.logs[0]).toMatchObject({ at: '2024-03-15', note: '批次匯入', amount: 0, vehicleId: vehicle.id });
    const withNote = buildServiceImportRows([['20240315', '', 36000, '輪胎', 1, '', '', '已換四輪']], [], vehicle);
    expect(toServices(withNote, { vehicle, existing: [], duplicates: 'skip', now }).logs[0].note).toBe('已換四輪');
  });

  it('提示缺少必填資料、無效金額與未來日期', () => {
    const rows = buildServiceImportRows([[' ', '', '', '； ,', '-1'], ['29990101', '', 'xx', '電瓶', '未知']], [], vehicle);
    expect(rows[0].errors).toEqual(['日期格式錯誤', '里程須為大於 0 的數字', '請填寫保養項目', '金額須為大於或等於 0 的數字']);
    expect(rows[1].errors).toEqual(['日期不能在未來', '里程須為大於 0 的數字', '金額須為大於或等於 0 的數字']);
  });

  it('可略過或覆蓋重複資料，保留照片、項目及空白備註對應的原備註', () => {
    const existing = [original];
    const rows = buildServiceImportRows([
      ['花費', '維修日期（8碼）', '店家', '總里程', '維修項目'],
      [1000, '1130310', '新店家', 35000, '煞車，濾芯'],
      [900, '20240310', '', 35000, '煞車 / 濾 芯'],
    ], existing, vehicle);
    expect(rows[0].duplicateOf).toBe(original.id);
    expect(rows[1].errors).toContain('與第 2 列重複');
    expect(toServices(rows, { vehicle, existing, duplicates: 'skip', now })).toEqual({ logs: [], added: 0, overwritten: 0, skipped: 1 });
    const result = toServices(rows, { vehicle, existing, duplicates: 'overwrite', now });
    expect(result).toMatchObject({ added: 0, overwritten: 1, skipped: 0 });
    expect(result.logs[0]).toMatchObject({
      id: original.id, at: original.at, photoPath: original.photoPath, preTrip: true,
      title: original.title, note: original.note, shop: '新店家', amount: 1000, syncState: 'dirty',
    });
    const withNote = buildServiceImportRows([['20240310', '', 35000, '煞車、濾芯', 1000, '', '', '新備註']], existing, vehicle);
    expect(toServices(withNote, { vehicle, existing, duplicates: 'overwrite', now }).logs[0].note).toBe('新備註');
  });

  it('解析月日與行前檢查，留空時不設定行前檢查', () => {
    const rows = buildServiceImportRows([
      ['PreTrip', '年份', '日期', '里程', '項目'],
      ['是', 113, '03/15', 36000, '輪胎'],
      ['否', '', '0316', 36100, '機油'],
      ['', '', 317, 36200, '煞車'],
      ['未知', '', 318, 36300, '電瓶'],
    ], [], vehicle, 2023);
    const result = toServices(rows, { vehicle, existing: [], duplicates: 'skip', now });
    expect(result.logs.map(row => [row.at, row.preTrip])).toEqual([
      ['2024-03-15', true], ['2023-03-16', false], ['2023-03-17', undefined],
    ]);
    expect(result.logs[2]).not.toHaveProperty('preTrip');
    expect(rows[3].errors).toContain('無法辨識行前檢查');
  });

  it('以日期加里程排序，標出里程倒退，忽略已刪除及其他車的紀錄', () => {
    const existing = [
      original, { ...original, id: 'deleted', at: '2024-03-17', odometer: 50000, deletedAt: stamp },
      { ...original, id: 'other', vehicleId: 'other-car', at: '2024-03-17', odometer: 50000 },
    ];
    const rows = buildServiceImportRows([
      ['20240318', '', 35100, '電瓶'], ['20240315', '', 34000, '輪胎'], ['20240315', '', 36000, '煞車'],
    ], existing, vehicle);
    expect(rows.map(row => row.warnings.some(warning => warning.includes('里程低於上一筆'))))
      .toEqual([true, true, false]);
    expect(buildServiceImportRows([['20240318', '', 35100, '電瓶']], existing, vehicle)[0].warnings).toEqual([]);
  });
});
