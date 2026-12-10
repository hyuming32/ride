import { describe, expect, it } from 'vitest';
import { describeDays, markDone, notificationsDue, occurrences, pendingDate, upcoming } from './reminders';

const base = { id: 'r', title: '保險續保', leadDays: 7, yearly: false, on: '2026-12-20' };

describe('自訂提醒', () => {
  it('單次提醒完成後不再出現', () => {
    expect(pendingDate(base, '2026-12-10')).toBe('2026-12-20');
    expect(pendingDate(markDone(base, '2026-12-20'), '2026-12-10')).toBeUndefined();
    expect(occurrences(base, '2026-12-01', '2026-12-31')).toEqual(['2026-12-20']);
    expect(occurrences(base, '2027-12-01', '2027-12-31')).toEqual([]);
  });

  it('每年重複：月曆每年同一天都有，完成後換下一年', () => {
    const yearly = { ...base, yearly: true, on: '2024-03-15' };
    expect(occurrences(yearly, '2027-03-01', '2027-03-31')).toEqual(['2027-03-15']);
    expect(occurrences(yearly, '2023-03-01', '2023-03-31')).toEqual([]);
    expect(pendingDate(yearly, '2026-12-10')).toBe('2026-03-15');
    expect(pendingDate(markDone(yearly, '2026-03-15'), '2026-12-10')).toBe('2027-03-15');
    expect(pendingDate(yearly, '2024-01-01')).toBe('2024-03-15');
    expect(pendingDate(yearly, '2026-03-15')).toBe('2026-03-15');
  });

  it('閏年 2/29 在平年改為 2/28', () => {
    expect(occurrences({ ...base, yearly: true, on: '2028-02-29' }, '2029-01-01', '2029-12-31')).toEqual(['2029-02-28']);
  });

  it('提前天數內才算進入提醒，依日期排序', () => {
    const list = upcoming([{ ...base, id: 'b', on: '2027-01-30' }, base], '2026-12-13');
    expect(list.map(item => [item.reminder.id, item.daysLeft, item.active])).toEqual([['r', 7, true], ['b', 48, false]]);
    expect(describeDays(0)).toBe('今天');
    expect(describeDays(-3)).toBe('已過 3 天');
  });

  it('通知：提前期間一次、當天一次，不重複', () => {
    expect(notificationsDue([base], '2026-12-12', new Set())).toEqual([]);
    const lead = notificationsDue([base], '2026-12-13', new Set());
    expect(lead.map(item => item.key)).toEqual(['r|2026-12-20|lead']);
    expect(notificationsDue([base], '2026-12-15', new Set(['r|2026-12-20|lead']))).toEqual([]);
    expect(notificationsDue([base], '2026-12-20', new Set(['r|2026-12-20|lead'])).map(item => item.key)).toEqual(['r|2026-12-20|day']);
  });
});
