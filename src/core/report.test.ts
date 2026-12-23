import { describe, expect, it } from 'vitest';
import { costBreakdown } from './cost';
import type { Dataset } from './energy';
import { buildReport } from './report';
import type { Vehicle } from '../data/model';

const baseRow = {
  vehicleId: 'v1',
  createdAt: '2024-01-01T00:00:00+08:00',
  updatedAt: '2024-01-01T00:00:00+08:00',
  deletedAt: null,
};

function makeDataset(overrides: Partial<Dataset> = {}): Dataset {
  return {
    vehicles: [],
    energy_logs: [],
    services: [],
    adv_checks: [],
    adv_items: [],
    notes: [],
    note_entries: [],
    dues: [],
    expenses: [],
    ocr_samples: [],
    settings: [],
    photos: [],
    reminders: [],
    ...overrides,
  };
}

const vehicle: Vehicle = {
  ...baseRow,
  id: 'v1',
  name: '小藍 Corolla',
  plate: 'ABC-1234',
  type: 'car',
  powertrain: 'gas',
  odometer: 10000,
  displacementCc: 1798,
  manufactureMonth: '2023-11',
  firstRegisteredOn: '2024-01-15',
  purchasedOn: '2024-02-01',
  warrantyEndsOn: '2028-02-01',
  recallNote: '無召回項目',
  specs: [],
};

const include = {
  monthlyParking: true,
  loanInterest: true,
  parking: true,
  etc: true,
  fine: false,
  other: true,
};

describe('buildReport', () => {
  const data = makeDataset({
    energy_logs: [
      { ...baseRow, id: 'e0', at: '2025-12-20T08:00:00+08:00', odometer: 20000, amount: 900, place: '中油', note: '', kind: 'fuel', liters: 30, full: true },
      { ...baseRow, id: 'e1', at: '2026-01-15T09:00:00+08:00', odometer: 20450, amount: 930, place: '中油', note: '', kind: 'fuel', liters: 30, full: true },
      { ...baseRow, id: 'e2', at: '2026-03-10T18:00:00+08:00', odometer: 20900, amount: 960, place: '台亞', note: '', kind: 'fuel', liters: 30, full: true },
      { ...baseRow, id: 'e-del', at: '2026-02-01T10:00:00+08:00', odometer: 20600, amount: 9999, place: '中油', note: '', kind: 'fuel', liters: 30, full: true, deletedAt: '2026-02-02T00:00:00+08:00' },
    ],
    services: [
      { ...baseRow, id: 's-old', at: '2025-11-01', odometer: 19500, title: '舊保養', amount: 3000, shop: '原廠', note: '' },
      { ...baseRow, id: 's1', at: '2026-02-10', odometer: 20650, title: '一萬公里定保', amount: 4200, shop: '原廠', note: '機油+濾芯' },
      { ...baseRow, id: 's-del', at: '2026-04-01', odometer: 21000, title: '已刪除保養', amount: 1500, shop: '外廠', note: '', deletedAt: '2026-04-02T00:00:00+08:00' },
    ],
    adv_checks: [
      { ...baseRow, id: 'c1', at: '2026-05-20', odometer: 21500, title: '進階檢查', amount: 2800, shop: '技師工坊', note: '五萬大保' },
      { ...baseRow, id: 'c-del', at: '2026-06-01', odometer: 21600, title: '刪除的進階保養', amount: 800, shop: '外廠', note: '', deletedAt: '2026-06-02T00:00:00+08:00' },
    ],
    adv_items: [
      { ...baseRow, id: 'ci1', checkId: 'c1', system: '引擎室', item: '機油', action: 'replace', note: '', metrics: [] },
      { ...baseRow, id: 'ci2', checkId: 'c1', system: '煞車系統', item: '來令片', action: 'inspect', note: '', metrics: [] },
      { ...baseRow, id: 'ci-del', checkId: 'c1', system: '輪胎', item: '胎壓', action: 'adjust', note: '', metrics: [], deletedAt: '2026-05-21T00:00:00+08:00' },
    ],
    dues: [
      { ...baseRow, id: 'd1', kind: 'license', amount: 7120, dueOn: '2026-04-30', paidOn: '2026-04-12' },
      {
        ...baseRow, id: 'd2', kind: 'voluntary', amount: 12000, startsOn: '2026-07-01', dueOn: '2027-07-01',
        paidOn: '2026-06-25', insurer: '富邦產險', policyNo: 'P-9988',
        coverages: [{ item: '第三人責任險－傷害', limit: '300萬/600萬' }, { item: '超額責任險', limit: '1000萬' }],
        months: 12, startMonth: '2026-07',
      },
      { ...baseRow, id: 'd-unpaid', kind: 'road', amount: 4800, dueOn: '2026-07-31' },
    ],
    expenses: [
      { ...baseRow, id: 'x1', kind: 'monthlyParking', amount: 36000, at: '2026-01-01', note: '大樓車位', months: 12, startMonth: '2026-01' },
      { ...baseRow, id: 'x2', kind: 'etc', amount: 450, at: '2026-03-18', note: '國道' },
      { ...baseRow, id: 'x3', kind: 'fine', amount: 1800, at: '2026-04-05', note: '超速' },
    ],
  });

  it('(a) cost.total matches costBreakdown for the same period and clamps current-year and future custom end dates to today', () => {
    const report = buildReport({ vehicle, data, include, period: 2026, today: '2026-12-14' });
    const expected = costBreakdown(data, include, 2026);
    expect(report.cost.total).toBe(expected.total);
    expect(report.cost.fixedTotal).toBe(expected.fixedTotal);
    expect(report.cost.variableTotal).toBe(expected.variableTotal);
    expect(report.header.start).toBe('2026-01-01');
    expect(report.header.end).toBe('2026-12-14');
    expect(report.cost.months).toBeCloseTo(11.4, 1);

    // 2025 年只有 2 個月有紀錄（< 6 個月），不應產生去年比較
    expect(report.cost.previous).toBeUndefined();

    // 過去年度（2025）結束日仍為 12-31
    const pastReport = buildReport({ vehicle, data, include, period: 2025, today: '2026-12-14' });
    expect(pastReport.header.end).toBe('2025-12-31');
    expect(pastReport.cost.months).toBe(12);

    // 自訂區間結束日若晚於 today 也截到 today
    const futureCustom = buildReport({
      vehicle,
      data,
      include,
      period: { start: '2026-01-01', end: '2026-12-31' },
      today: '2026-12-14',
    });
    expect(futureCustom.header.end).toBe('2026-12-14');
    expect(futureCustom.cost.months).toBeCloseTo(11.4, 1);
  });

  it('computes previous year comparison only when prior year has records across at least 6 distinct months', () => {
    const sixMonthExpenses = [1, 2, 3, 4, 5, 6].map(m => ({
      ...baseRow,
      id: `prev-${m}`,
      kind: 'etc' as const,
      amount: 100,
      at: `2025-${String(m).padStart(2, '0')}-10`,
      note: '',
    }));
    const richData = makeDataset({
      ...data,
      expenses: [...data.expenses, ...sixMonthExpenses],
    });
    const report = buildReport({ vehicle, data: richData, include, period: 2026, today: '2026-12-14' });
    expect(report.cost.previous).toBeDefined();
    expect(report.cost.previous?.year).toBe(2025);
    expect(report.cost.previous?.total).toBe(costBreakdown(richData, include, 2025).total);

    // 只有 5 個月時仍為 undefined
    const fiveMonthData = makeDataset({
      ...data,
      expenses: [...data.expenses, ...sixMonthExpenses.slice(0, 3)], // 加上原本 2025-11 (services) 與 2025-12 (energy) 共 5 個月
    });
    const sparseReport = buildReport({ vehicle, data: fiveMonthData, include, period: 2026, today: '2026-12-14' });
    expect(sparseReport.cost.previous).toBeUndefined();
  });

  it('(b) sum of monthly totals matches cost.total within ±1 rounding', () => {
    const yearReport = buildReport({ vehicle, data, include, period: 2026, today: '2026-12-14' });
    const monthlySum = yearReport.monthly.reduce((sum, item) => sum + item.total, 0);
    expect(Math.abs(monthlySum - yearReport.cost.total)).toBeLessThanOrEqual(1);

    // Custom range crossing mid-month spread expenses
    const customRange = { start: '2026-02-10', end: '2026-08-20' };
    const customReport = buildReport({ vehicle, data, include, period: customRange, today: '2026-12-14' });
    const customMonthlySum = customReport.monthly.reduce((sum, item) => sum + item.total, 0);
    expect(Math.abs(customMonthlySum - customReport.cost.total)).toBeLessThanOrEqual(1);
    expect(customReport.cost.previous).toBeUndefined();
  });

  it('(c) services includes only non-deleted records within period and converts adv_items actions', () => {
    const report = buildReport({ vehicle, data, include, period: 2026, today: '2026-12-14' });
    expect(report.services.map(s => s.title)).toEqual(['一萬公里定保', '進階檢查']);
    expect(report.services[1].items).toEqual([
      { system: '引擎室', item: '機油', action: '更換', actionKey: 'replace' },
      { system: '煞車系統', item: '來令片', action: '檢查', actionKey: 'inspect' },
    ]);
  });

  it('(d) all-time period uses vehicle.purchasedOn as start and today as end, switching >24 months to yearly buckets', () => {
    const report = buildReport({ vehicle, data, include, period: undefined, today: '2026-12-14' });
    expect(report.header.start).toBe('2024-02-01');
    expect(report.header.end).toBe('2026-12-14');
    // 2024-02 to 2027-06 (due to spread insurance) is > 24 months, so monthly switches to yearly buckets
    expect(report.monthlyGranularity).toBe('year');
    expect(report.monthly.map(m => m.label)).toEqual(['2024年', '2025年', '2026年', '2027年']);
    const yearlySum = report.monthly.reduce((sum, m) => sum + m.total, 0);
    expect(Math.abs(yearlySum - report.cost.total)).toBeLessThanOrEqual(1);

    // Without purchasedOn, falls back to earliest active record date
    const noPurchase = { ...vehicle, purchasedOn: undefined };
    const fallbackReport = buildReport({ vehicle: noPurchase, data, include, period: undefined, today: '2026-12-14' });
    expect(fallbackReport.header.start).toBe('2025-11-01');
  });

  it('summarizes paid dues, included/excluded expenses, energy stats, and caps upcoming at 6', () => {
    const report = buildReport({ vehicle, data, include, period: 2026, today: '2026-12-14' });
    expect(report.dues).toHaveLength(2);
    expect(report.dues[1].coverages).toBe('第三人責任險－傷害 300萬/600萬、超額責任險 1000萬');
    expect(report.expenses).toEqual([
      { kind: '月租車位', kindKey: 'monthlyParking', count: 1, amount: 36000, included: true },
      { kind: 'ETC', kindKey: 'etc', count: 1, amount: 450, included: true },
      { kind: '罰單', kindKey: 'fine', count: 1, amount: 1800, included: false },
    ]);
    expect(report.energy.fuel?.count).toBe(2);
    expect(report.energy.fuel?.liters).toBe(60);
    expect(report.energy.fuel?.kmPerLiter).toBeCloseTo(15);
    expect(report.energy.charge).toBeUndefined();
    expect(report.upcoming.length).toBeLessThanOrEqual(6);
  });

  it('計入成本的車況筆記列在保養維修明細，合計與成本一致', () => {
    const entry = { ...baseRow, noteId: 'n', kind: 'mechanic' as const, content: '清洗蒸發器', at: '2026-12-23T10:30:00.000+08:00', amount: 3000 };
    const withNotes = makeDataset({
      services: [{ ...baseRow, id: 's', at: '2026-12-24', odometer: 154300, title: '冷氣', amount: 500, shop: '', note: '' }],
      notes: [{ ...baseRow, id: 'n', title: '冷氣燒焦味', at: '2026-12-21T13:00:00.000+08:00', odometer: 154294, resolved: false }],
      note_entries: [{ ...entry, id: 'a', inCost: true }, { ...entry, id: 'b', amount: 800, inCost: false }],
    });
    const report = buildReport({ vehicle, data: withNotes, include, period: { start: '2026-12-01', end: '2026-12-31' }, today: '2026-12-31' });
    expect(report.services.map(row => [row.title, row.amount, row.odometer])).toEqual([['冷氣燒焦味', 3000, 154294], ['冷氣', 500, 154300]]);
    expect(report.cost.categories.service.amount).toBe(3500);
    expect(report.header.counts.services).toBe(2);
  });

  it('provides fuel and charge stats for PHEV and charge-only for EV', () => {
    const phevData = makeDataset({
      energy_logs: [
        { ...baseRow, id: 'f1', at: '2026-01-01', odometer: 1000, amount: 600, place: '', note: '', kind: 'fuel', liters: 20, full: true },
        { ...baseRow, id: 'c1', at: '2026-01-10', odometer: 1100, amount: 100, place: '', note: '', kind: 'charge', chargeMode: 'home', kwh: 20 },
        { ...baseRow, id: 'f2', at: '2026-01-20', odometer: 1300, amount: 300, place: '', note: '', kind: 'fuel', liters: 10, full: true },
        { ...baseRow, id: 'c2', at: '2026-01-25', odometer: 1400, amount: 100, place: '', note: '', kind: 'charge', chargeMode: 'home', kwh: 20 },
      ],
    });
    const phevReport = buildReport({ vehicle: { ...vehicle, powertrain: 'phev' }, data: phevData, include, period: 2026, today: '2026-02-01' });
    expect(phevReport.energy.fuel).toBeDefined();
    expect(phevReport.energy.charge).toBeDefined();
    expect(phevReport.energy.fuel?.kmPerLiter).toBe(30);
    expect(phevReport.energy.charge?.kmPerKwh).toBe(15);

    const evReport = buildReport({ vehicle: { ...vehicle, powertrain: 'ev' }, data: phevData, include, period: 2026, today: '2026-02-01' });
    expect(evReport.energy.fuel).toBeUndefined();
    expect(evReport.energy.charge).toBeDefined();
  });
});
