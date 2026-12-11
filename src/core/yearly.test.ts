import { describe, expect, it } from 'vitest';
import type { EnergyLog } from '../data/model';
import { comparisonTotals } from './yearly';

function entry(at: string, odometer: number, fields: Partial<EnergyLog> = {}): EnergyLog {
  return {
    id: at, vehicleId: 'car', at, odometer, kind: 'fuel', amount: 300, liters: 10,
    place: '', note: '', createdAt: at, updatedAt: at, deletedAt: null, ...fields,
  };
}

describe('歷年比較', () => {
  it('依台北時間將跨年里程差歸到後一筆的月份及年份', () => {
    const { months, years } = comparisonTotals([
      entry('2024-12-31T16:15:00Z', 140),
      entry('2024-12-31T15:30:00Z', 100),
      entry('2025-02-02', 200),
    ], 'fuel');
    expect(months.get('2024-12')).toEqual({ km: 0, quantity: 10, amount: 300 });
    expect(months.get('2025-01')).toEqual({ km: 40, quantity: 10, amount: 300 });
    expect(years.get(2025)).toEqual({ km: 100, quantity: 20, amount: 600 });
  });

  it('各自略過缺里程、缺金額及缺公升數，只加總選定的能源種類', () => {
    const logs = [
      entry('2025-01-01', 100, { amountMissing: true }),
      entry('2025-01-02', 0, { odometerMissing: true, amount: 90 }),
      entry('2025-01-03', 160, { liters: undefined }),
      entry('2025-01-04', 180, { kind: 'charge', kwh: 5, amount: 30 }),
      entry('2025-01-05', 200, { deletedAt: '2025-01-06' }),
    ];
    expect(comparisonTotals(logs, 'fuel').years.get(2025)).toEqual({ km: 80, quantity: 20, amount: 390 });
    expect(comparisonTotals(logs, 'charge').years.get(2025)).toEqual({ km: 80, quantity: 5, amount: 30 });
  });

  it('里程倒退算零，跳過自動換電與儀表重設前的里程', () => {
    const { years } = comparisonTotals([
      entry('2025-01-01', 1200),
      entry('2025-02-01', 100),
      entry('2025-02-02', 70),
      entry('2025-02-03', 1000, { kind: 'charge', chargeMode: 'swap', note: '換電月租自動入帳' }),
      entry('2025-02-04', 90),
    ], 'fuel', '2025-02-01');
    expect(years.get(2025)).toEqual({ km: 20, quantity: 40, amount: 1200 });
  });
});
