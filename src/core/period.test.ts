import { describe, expect, it } from 'vitest';
import { inPeriod, periodRange } from './period';

describe('統計期間', () => {
  it('以台北時間判斷季初及季末', () => {
    const range = periodRange('quarter', '2026-04-01');
    expect(range).toEqual({ start: '2026-04-01', end: '2026-06-30', label: '本季' });
    expect(inPeriod('2026-03-31T15:59:59Z', range)).toBe(false);
    expect(inPeriod('2026-03-31T16:00:00Z', range)).toBe(true);
    expect(inPeriod('2026-06-30T15:59:59Z', range)).toBe(true);
    expect(inPeriod('2026-06-30T16:00:00Z', range)).toBe(false);
    expect(periodRange('quarter', '2026-12-09').end).toBe('2026-12-31');
  });

  it('跨年時使用台北日期所屬的年份', () => {
    const range = periodRange('year', '2026-01-01');
    expect(range.start).toBe('2026-01-01');
    expect(range.end).toBe('2026-12-31');
    expect(inPeriod('2025-12-31T16:01:00Z', range)).toBe(true);
    expect(inPeriod('2027-01-01', range)).toBe(false);
    expect(periodRange('month', '2024-02-07').end).toBe('2024-02-29');
  });

  it('近半年向前 182 天並包含首尾兩天', () => {
    const range = periodRange('half', '2026-01-01');
    expect(range.start).toBe('2025-07-03');
    expect(inPeriod('2025-07-02', range)).toBe(false);
    expect(inPeriod('2025-07-03', range)).toBe(true);
    expect(inPeriod('2026-01-01T23:59:00+08:00', range)).toBe(true);
    expect(inPeriod('2026-01-02', range)).toBe(false);
  });

  it('只納入勾選的年份，略過中間未選年份', () => {
    const range = periodRange('years', '2026-12-09', [2025, 2023]);
    expect(range.label).toBe('2023 + 2025');
    expect(inPeriod('2023-01-01', range)).toBe(true);
    expect(inPeriod('2024-01-01', range)).toBe(false);
    expect(inPeriod('2025-12-31', range)).toBe(true);
    expect(periodRange('years', '2026-12-09').years).toEqual([2025, 2026]);
    expect(inPeriod('2026-12-09', periodRange('years', '2026-12-09', []))).toBe(false);
  });
});
