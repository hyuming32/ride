import { describe, expect, it } from 'vitest';
import { costBreakdown, costRecords, costs, expenseShares } from './cost';
import type { Bundle, Expense } from '../data/model';

const base = { id: 'p', vehicleId: 'v', createdAt: '2026-12-01T00:00:00Z', updatedAt: '2026-12-01T00:00:00Z', kind: 'parking', note: '' } as Expense;
const include = { parking: true, etc: true, fine: true, other: true };

describe('expenseShares', () => {
  it('keeps a one-off expense in its own month', () => {
    expect(expenseShares({ amount: 500, at: '2026-12-05' })).toEqual([{ month: '2026-12', value: 500 }]);
  });
  it('spreads a quarterly fee from the chosen start month across the new year', () => {
    expect(expenseShares({ amount: 6000, at: '2026-11-28', months: 3, startMonth: '2026-12' })).toEqual([
      { month: '2026-12', value: 2000 }, { month: '2027-01', value: 2000 }, { month: '2027-02', value: 2000 },
    ]);
  });
  it('rounds to whole yuan and keeps the total', () => {
    const shares = expenseShares({ amount: 1000, at: '2026-01-31', months: 3 });
    expect(shares.map(share => share.value)).toEqual([334, 333, 333]);
    const twelve = expenseShares({ amount: 9999, at: '2026-03-01', months: 12 });
    expect(twelve.reduce((sum, share) => sum + share.value, 0)).toBe(9999);
    expect(twelve.at(-1)?.month).toBe('2027-02');
  });
  it('clamps the period to 1–120 months', () => {
    expect(expenseShares({ amount: 100, at: '2026-01-01', months: 200 })).toHaveLength(120);
    expect(expenseShares({ amount: 100, at: '2026-01-01', months: 0 })).toHaveLength(1);
  });
  it('spreads a 24-month custom item over three calendar years', () => {
    const shares = expenseShares({ amount: 36000, at: '2026-12-10', months: 24 });
    expect(shares[0]).toEqual({ month: '2026-12', value: 1500 });
    expect(shares.at(-1)).toEqual({ month: '2028-11', value: 1500 });
  });
});

describe('costs with spread expenses', () => {
  it('counts each part in its own month and year', () => {
    const data = { expenses: [{ ...base, amount: 6000, at: '2026-12-01', months: 3, startMonth: '2026-12' }] } as Bundle;
    expect(costs(data, include, 2026).total).toBe(2000);
    expect(costs(data, include, 2027).total).toBe(4000);
    expect(costs(data, include).total).toBe(6000);
    expect(costs(data, include).monthly).toEqual({ '2026-12': 2000, '2027-01': 2000, '2027-02': 2000 });
  });
});

describe('costBreakdown and costRecords', () => {
  it('separates fixed (monthlyParking, loanInterest, dues) and variable costs and defaults new categories to included', () => {
    const data = {
      energy_logs: [{ ...base, id: 'e1', kind: 'fuel', amount: 1200, at: '2026-03-01', place: '中油' }],
      services: [{ ...base, id: 's1', title: '定保', amount: 4500, at: '2026-05-01', shop: '原廠' }],
      dues: [{ ...base, id: 'd1', kind: 'license', amount: 7120, dueOn: '2026-04-30', paidOn: '2026-04-10' }],
      expenses: [
        { ...base, id: 'x1', kind: 'monthlyParking', amount: 36000, at: '2026-01-01', months: 12, startMonth: '2026-01' },
        { ...base, id: 'x2', kind: 'loanInterest', amount: 6000, at: '2026-02-01' },
        { ...base, id: 'x3', kind: 'etc', amount: 800, at: '2026-06-01' },
      ],
    } as unknown as Bundle;

    // Older settings object without monthlyParking / loanInterest keys should still include them by default
    const bd = costBreakdown(data, include, 2026);
    expect(bd.categories.monthlyParking.amount).toBe(36000);
    expect(bd.categories.loanInterest.amount).toBe(6000);
    expect(bd.categories.dues.amount).toBe(7120);
    expect(bd.fixedTotal).toBe(36000 + 6000 + 7120);
    expect(bd.variableTotal).toBe(1200 + 4500 + 800);
    expect(bd.total).toBe(55620);

    const recs = costRecords(data, include, 2026);
    expect(recs).toHaveLength(6);
    expect(recs.reduce((s, r) => s + r.periodAmount, 0)).toBe(55620);
  });
});

describe('custom date range', () => {
  const data: Bundle = {
    expenses: [
      { ...base, id: 'a', amount: 300, at: '2026-03-10' },
      { ...base, id: 'b', amount: 500, at: '2026-04-02' },
      { ...base, id: 'c', kind: 'other', amount: 3100, at: '2026-01-01', months: 1, note: '' },
      { ...base, id: 'd', kind: 'other', amount: 12000, at: '2026-01-01', months: 12, startMonth: '2026-01' },
    ],
  };
  it('keeps one-off expenses inside the inclusive range and prorates spread months by day', () => {
    const result = costBreakdown(data, include, { start: '2026-03-01', end: '2026-03-31' });
    // 300 one-off + one full month (1000) of the 12-month spread
    expect(result.total).toBe(1300);
    const half = costBreakdown(data, include, { start: '2026-04-01', end: '2026-04-15' });
    expect(half.total).toBe(500 + 500);
  });
  it('matches the year view for a whole year', () => {
    expect(costBreakdown(data, include, { start: '2026-01-01', end: '2026-12-31' }).total)
      .toBe(costBreakdown(data, include, 2026).total);
  });
  it('lists records with their prorated period amount', () => {
    const rows = costRecords(data, include, { start: '2026-04-01', end: '2026-04-15' });
    expect(rows.map(row => [row.id, row.periodAmount])).toEqual([['expense:b', 500], ['expense:d', 500]]);
  });
});

describe('車況筆記的金額', () => {
  const topic = { ...base, id: 'n1', title: '冷氣燒焦味', odometer: 0, resolved: false };
  const entry = { ...base, kind: 'mechanic', noteId: 'n1', at: '2026-12-23T10:30:00.000+08:00', content: '清洗蒸發器', amount: 3000 };
  it('只有勾選計入成本的紀錄會算進保養維修', () => {
    const data = { notes: [topic], note_entries: [
      { ...entry, id: 'a', inCost: true }, { ...entry, id: 'b', amount: 500 },
      { ...entry, id: 'c', amount: undefined, inCost: true }, { ...entry, id: 'd', inCost: true, deletedAt: base.updatedAt },
    ] } as unknown as Bundle;
    expect(costBreakdown(data, include, 2026).categories.service).toEqual({ amount: 3000, count: 1 });
    expect(costs(data, include, 2025).total).toBe(0);
    const records = costRecords(data, include, 2026);
    expect(records.map(row => [row.id, row.included, row.noteId])).toEqual([['note:a', true, 'n1'], ['note:b', false, 'n1']]);
  });
  it('主題已刪除時不計入', () => {
    const data = { notes: [{ ...topic, deletedAt: base.updatedAt }], note_entries: [{ ...entry, id: 'a', inCost: true }] } as unknown as Bundle;
    expect(costs(data, include).total).toBe(0);
  });
});
