import { describe, expect, it } from 'vitest';
import type { EnergyLog } from '../data/model';
import { lastFuelGrade, lastUnitPrice, recentPlaces } from './energy';

function log(day: number, fields: Partial<EnergyLog> = {}): EnergyLog {
  const at = `2026-12-${String(day).padStart(2, '0')}T12:00:00+08:00`;
  return {
    id: String(day), vehicleId: 'car', createdAt: at, updatedAt: at, deletedAt: null,
    deviceId: 'device', syncState: 'dirty', at, kind: 'fuel', place: '', note: '', odometer: 100, amount: 500,
    ...fields,
  };
}

describe('加油表單使用的補給紀錄', () => {
  it('取最近使用且去重的地點，略過空白和已刪除的紀錄', () => {
    const logs = [log(1, { place: '甲' }), log(6, { place: '乙' }), log(7, { place: ' 甲 ' }),
      log(9, { place: '丙', deletedAt: '2026-12-09' }), log(8, { place: '  ' }), log(5, { place: '丁' }),
      log(4, { place: '戊' }), log(3, { place: '己' }), log(2, { place: '庚' })];
    expect(recentPlaces(logs)).toEqual(['甲', '乙', '丁', '戊', '己']);
    expect(recentPlaces(logs, 2)).toEqual(['甲', '乙']);
  });

  it('用最近一筆有效加油紀錄的油品，沒有油品可用時採車輛預設', () => {
    const logs = [log(4, { kind: 'charge' }), log(1, { fuel: '92' }), log(2, { fuel: '98' }),
      log(3, { fuel: 'diesel', deletedAt: '2026-12-03' })];
    expect(lastFuelGrade(logs, '95')).toBe('98');
    expect(lastFuelGrade([], '95')).toBe('95');
    expect(lastFuelGrade([log(1)], 'diesel')).toBe('diesel');
  });

  it('取指定油品最近一筆有效牌價，沒有紀錄時用 30 元', () => {
    const logs = [log(4, { fuel: '95' }), log(2, { fuel: '95', unitPrice: 30.2 }),
      log(3, { fuel: '98', unitPrice: 32 }), log(1, { fuel: '95', unitPrice: 29 }),
      log(5, { fuel: '95', unitPrice: 35, deletedAt: '2026-12-05' }),
      log(6, { fuel: '95', unitPrice: 34, kind: 'charge' })];
    expect(lastUnitPrice(logs, '95')).toBe(30.2);
    expect(lastUnitPrice(logs, '98')).toBe(32);
    expect(lastUnitPrice(logs, '92')).toBe(30);
  });
});
