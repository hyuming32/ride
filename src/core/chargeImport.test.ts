import { webcrypto } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { EnergyLog, Vehicle } from '../data/model';
import { buildChargeImportRows, chargeTemplate, toChargeLogs } from './chargeImport';

const stamp = '2024-03-15T12:00:00.000+08:00';
const now = new Date('2024-05-01T00:00:00Z');
const vehicle: Vehicle = {
  id: 'ev', vehicleId: 'ev', name: '測試車', plate: '', type: 'car', powertrain: 'ev',
  odometer: 0, specs: [], batteryKwh: 60, createdAt: stamp, updatedAt: stamp, deletedAt: null,
};
const original: EnergyLog = {
  id: 'original', vehicleId: vehicle.id, at: '2024-03-14T18:00:00Z', createdAt: stamp, updatedAt: stamp,
  deletedAt: null, kind: 'charge', odometer: 35210, amount: 320, chargeMode: 'dc', kwh: 40,
  place: '舊站', note: '原備註', dashEfficiency: 5, socBefore: 20, socAfter: 80, photoPaths: ['old.jpg'],
};
const options = { vehicle, now };

beforeEach(() => {
  vi.stubGlobal('localStorage', { getItem: () => 'test-device' });
  vi.stubGlobal('crypto', webcrypto);
});
afterEach(() => vi.unstubAllGlobals());

describe('充電匯入', () => {
  it('三選二、只填金額、標記金額不符、略過範例，驗證金額可推算', () => {
    expect(buildChargeImportRows(chargeTemplate, [], vehicle)).toEqual([]);
    const rows = buildChargeImportRows([
      [20240315, '', '', 1, 12.34, 8.22],
      [20240315, '', '', 2, '', 8.22, 100],
      [20240315, '', '', 3, 12.34, '', 100],
      [20240315, '', '', 4, '', '', 100],
      [20240315, '', '', 5, 10, 5, 100],
      [20240315, '', '', 6],
      [20240315, '', '', 7, 10],
      [20240315, '', '', 8, 10, 0],
    ], [], vehicle);
    expect(rows.slice(0, 5)).toMatchObject([
      { amount: 101, calculated: ['amount'], errors: [] },
      { kwh: 12.17, calculated: ['kwh'], errors: [] },
      { unitPrice: 8.1, calculated: ['unitPrice'], errors: [] },
      { amount: 100, kwh: undefined, calculated: [], errors: [] },
      { warnings: ['金額與度數×每度單價不符'], errors: [] },
    ]);
    expect(rows[5]).toMatchObject({ errors: [], warnings: ['缺度數，不算電耗', '缺金額'] });
    expect(rows[6]).toMatchObject({ errors: [], warnings: ['缺金額'] });
    expect(rows[7]).toMatchObject({ amount: 0, errors: [] });
    const { logs } = toChargeLogs(rows, { ...options, existing: [], duplicates: 'skip' });
    expect(logs[3]).toMatchObject({ kind: 'charge', amount: 100, chargeMode: 'ac', note: '批次匯入', photoPaths: [] });
    expect(logs[3].at).toBe('2024-03-15T12:03:00.000+08:00');
    expect(logs[1]).not.toHaveProperty('unitPrice');
    expect(logs[6]).toMatchObject({ kwh: 10, amount: 0, amountMissing: true });
  });

  it('用表頭別名讀取充電方式並以車輛電池容量估算度數', () => {
    const modes = ['快充', 'DC', '慢充', 'AC', '家用', '家用充電', '在家', '換電', '換電月租', '其他'];
    const rows = buildChargeImportRows([
      ['chargeMode', 'date', 'year', 'time', 'odometer', 'socBefore', '充電後%', '每度', 'place', 'dashEfficiency', 'note'],
      ...modes.map((mode, index) => [mode, 315, 113, 0.5, index + 1, '30%', 75, 4, '家', 6.3, '充電備註']),
    ], [], vehicle);
    expect(rows.map(row => row.chargeMode)).toEqual(['dc', 'dc', 'ac', 'ac', 'home', 'home', 'home', 'swap', 'swap', undefined]);
    expect(rows.at(-1)).toMatchObject({ errors: [], warnings: ['充電方式無法辨識，已略過'] });
    expect(rows[4]).toMatchObject({ kwh: 27, amount: 108, calculated: ['kwh', 'amount'], errors: [] });
    const { logs } = toChargeLogs(rows, { ...options, existing: [], duplicates: 'skip' });
    expect(logs[4]).toMatchObject({
      at: stamp, kind: 'charge', chargeMode: 'home', kwh: 27, amount: 108, socBefore: 30, socAfter: 75, place: '家',
      dashEfficiency: 6.3, note: '充電備註', photoPaths: [],
    });
  });

  it('驗證充電前後電量的範圍及順序', () => {
    const rows = buildChargeImportRows([
      ['日期', '里程', '金額', '充電前%', '充電後%'],
      [20240315, 1, 100, '80%', '20%'],
      [20240315, 2, 100, '-1%', '101%'],
      [20240315, 3, 100, 0, '100%'],
    ], [], vehicle);
    expect(rows[0]).toMatchObject({ errors: [], socBefore: undefined, socAfter: undefined,
      warnings: ['充電後電量低於充電前電量，已略過電量欄位', '缺度數，不算電耗'] });
    expect(rows[1]).toMatchObject({ errors: [], socBefore: undefined, socAfter: undefined,
      warnings: ['充電前電量無法辨識，已略過', '充電後電量無法辨識，已略過', '缺度數，不算電耗'] });
    expect(rows[2]).toMatchObject({ kwh: 60, calculated: ['kwh', 'unitPrice'], errors: [] });
  });

  it('依車輛與台北日期比對活躍充電紀錄，可跳過或覆蓋並保留未填欄位', () => {
    const other = [
      { ...original, id: 'fuel', kind: 'fuel' as const },
      { ...original, id: 'deleted', deletedAt: stamp },
      { ...original, id: 'other', vehicleId: 'other' },
    ];
    const existing = [...other, { ...original, unitPrice: 8 }];
    const table = [
      ['日期', '里程', '金額', '每度單價', '時間', '充電站'],
      [20240315, 35210, 225, 5, '20:15', '新站'],
    ];
    expect(buildChargeImportRows(table, other, vehicle)[0].duplicateOf).toBeUndefined();
    const rows = buildChargeImportRows(table, existing, vehicle);
    expect(rows[0]).toMatchObject({ duplicateOf: original.id, kwh: 45, calculated: ['kwh'] });
    expect(toChargeLogs(rows, { ...options, existing, duplicates: 'skip' }))
      .toEqual({ logs: [], added: 0, overwritten: 0, skipped: 1 });
    const result = toChargeLogs(rows, { ...options, existing, duplicates: 'overwrite' });
    expect(result).toMatchObject({ added: 0, overwritten: 1, skipped: 0 });
    expect(result.logs[0]).toMatchObject({
      id: original.id, at: '2024-03-15T20:15:00.000+08:00', amount: 225, place: '新站', kwh: 40,
      chargeMode: 'dc', socBefore: 20, socAfter: 80, note: '原備註', dashEfficiency: 5, photoPaths: ['old.jpg'],
    });
    expect(result.logs[0].unitPrice).toBe(8);
  });

  it('接受只有日期與金額的充電紀錄並辨識缺里程的重複紀錄', () => {
    const existing = [{ ...original, odometer: 0, odometerMissing: true }];
    const rows = buildChargeImportRows([['日期', '金額'], [20240315, 320], [20240316, 400]], existing, vehicle);
    expect(rows[0].duplicateOf).toBe(original.id);
    const result = toChargeLogs(rows, { ...options, existing, duplicates: 'skip' });
    expect(result).toMatchObject({ added: 1, skipped: 1 });
    expect(result.logs[0]).toMatchObject({ odometer: 0, odometerMissing: true, kwh: undefined, amount: 400 });
  });

  it('提示里程倒退，且覆蓋時忽略會造成電量倒退的欄位', () => {
    const existing = [original];
    const rows = buildChargeImportRows([
      ['日期', '里程', '金額', '充電後%'],
      [20240315, 35210, 200, 10],
      [20240316, 34000, 100],
    ], existing, vehicle);
    expect(rows[0].warnings).toContain('充電後電量低於充電前電量，已略過電量欄位');
    expect(rows[1].warnings).toEqual(expect.arrayContaining([expect.stringContaining('里程低於上一筆')]));
    const result = toChargeLogs(rows, { ...options, existing, duplicates: 'overwrite' });
    expect(result).toMatchObject({ added: 1, overwritten: 1 });
    expect(result.logs[0]).toMatchObject({ id: original.id, amount: 200, socBefore: 20, socAfter: 80 });
  });
});
