import { describe, expect, it, vi } from 'vitest';
import type { Due, DueSeries, Row } from '../data/model';
import { planSeries, seriesDueOn, seriesRowId, stopSeriesRows } from './recurringDues';

const vehicleId = 'vehicle';
const series: DueSeries = { id: 'license', kind: 'license', amount: 3920, monthDay: '04-30', fromYear: 2022 };
const date = '2026-12-11';
const make = {
  newRow: (vehicleId: string, id: string): Row => ({
    id, vehicleId, createdAt: date, updatedAt: date, deletedAt: null, syncState: 'dirty',
  }),
  touch: vi.fn(<T extends Row>(row: T): T => ({ ...row, updatedAt: '2026-12-12' })),
};

describe('每年固定費用', () => {
  it('補齊至今年，繳費日已到的紀錄視為已繳，重跑不寫入', () => {
    const rows = planSeries([series], [], vehicleId, date, make);
    expect(rows).toHaveLength(5);
    expect(rows).toEqual([2022, 2023, 2024, 2025, 2026].map(year => expect.objectContaining({
      id: 'license-' + year, vehicleId, dueOn: year + '-04-30', paidOn: year + '-04-30',
      kind: 'license', amount: 3920, seriesId: series.id, estimated: true,
    })));
    expect(planSeries([series], rows, vehicleId, date, make)).toEqual([]);
  });

  it('未到期保持未繳，到期後只更新當年紀錄', () => {
    const rows = planSeries([series], [], vehicleId, '2026-03-01', make);
    expect(rows.at(-1)).not.toHaveProperty('paidOn');
    expect(planSeries([series], rows, vehicleId, '2026-05-01', make)).toEqual([
      expect.objectContaining({ id: 'license-2026', paidOn: '2026-04-30', updatedAt: '2026-12-12' }),
    ]);
    expect(planSeries([series], rows, vehicleId, '2026-04-30', make)[0].paidOn).toBe('2026-04-30');
  });

  it('只更新預估紀錄，保留手動調整、軟刪除和起始年度以前的紀錄', () => {
    const rows = planSeries([series], [], vehicleId, date, make);
    delete rows[1].estimated;
    rows[2].deletedAt = date;
    const updates = planSeries([{ ...series, fromYear: 2023, amount: 4000 }], rows, vehicleId, date, make);
    expect(updates.map(({ id, amount }) => ({ id, amount }))).toEqual([
      { id: 'license-2025', amount: 4000 }, { id: 'license-2026', amount: 4000 },
    ]);
  });

  it('平年夾到月底且停止年度包含在範圍內', () => {
    const leap = { ...series, monthDay: '02-29', fromYear: 2024, untilYear: 2025 };
    expect(seriesDueOn(leap, 2024)).toBe('2024-02-29');
    expect(seriesDueOn(leap, 2025)).toBe('2025-02-28');
    expect(planSeries([leap], [], vehicleId, date, make).map(row => row.dueOn)).toEqual(['2024-02-29', '2025-02-28']);
  });

  it('保險從繳費月攤提並推算保期起日，更新時移除不再適用的欄位', () => {
    const insurance: DueSeries = { ...series, kind: 'insurance', fromYear: 2024, monthDay: '02-29', months: 12, note: '續保' };
    const [row] = planSeries([insurance], [], vehicleId, '2024-12-01', make);
    expect(row).toMatchObject({ months: 12, startMonth: '2024-02', startsOn: '2023-02-28', note: '續保' });
    const [updated] = planSeries([{ ...insurance, kind: 'license', monthDay: '12-31', months: 1, note: '' }], [row], vehicleId, '2024-12-01', make);
    for (const key of ['months', 'startMonth', 'startsOn', 'note', 'paidOn']) expect(updated).not.toHaveProperty(key);
    expect(planSeries([insurance], [{ ...row, startMonth: undefined }], vehicleId, '2024-12-01', make)[0].startMonth).toBe('2024-02');
  });

  it('停止時只軟刪除同系列、未到期且未繳的預估紀錄', () => {
    const [future] = planSeries([{ ...series, fromYear: 2026 }], [], vehicleId, '2026-03-01', make);
    const existing: Due[] = [
      future, { ...future, id: 'due-today', dueOn: '2026-03-01' },
      { ...future, id: 'edited', estimated: undefined }, { ...future, id: 'deleted', deletedAt: date },
      { ...future, id: 'paid', paidOn: '2026-02-01' }, { ...future, id: 'unrelated', seriesId: 'another' },
    ];
    expect(stopSeriesRows(series.id, existing, '2026-03-01')).toEqual([seriesRowId(series.id, 2026)]);
  });
});
