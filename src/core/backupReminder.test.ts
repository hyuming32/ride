import { describe, expect, it } from 'vitest';
import { backupReminderDays } from './backupReminder';

describe('backupReminderDays', () => {
  it('沒有任何紀錄時不提醒', () => {
    expect(backupReminderDays(undefined, '2026-12-14', false)).toBeUndefined();
    expect(backupReminderDays('2026-01-01T00:00:00Z', '2026-12-14', false)).toBeUndefined();
  });

  it('有紀錄但從未備份過時回傳 Infinity', () => {
    expect(backupReminderDays(undefined, '2026-12-14', true)).toBe(Infinity);
    expect(backupReminderDays('not-a-date', '2026-12-14', true)).toBe(Infinity);
  });

  it('距離上次備份未超過 30 天時不提醒', () => {
    expect(backupReminderDays('2026-12-14T00:00:00+08:00', '2026-12-14', true)).toBeUndefined();
    expect(backupReminderDays('2026-11-14T00:00:00+08:00', '2026-12-14', true)).toBeUndefined();
  });

  it('超過 30 天時回傳天數', () => {
    expect(backupReminderDays('2026-11-13T00:00:00+08:00', '2026-12-14', true)).toBe(31);
    expect(backupReminderDays('2026-10-15T12:00:00.000Z', '2026-12-14', true)).toBe(60);
  });
});
