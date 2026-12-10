import type { Reminder } from '../data/model';
import { addMonths, DAY } from './time';

type Plan = Pick<Reminder, 'on' | 'yearly' | 'doneThrough' | 'leadDays'>;

const days = (from: string, to: string) => Math.round((Date.parse(to) - Date.parse(from)) / DAY);
const yearsLater = (on: string, count: number) => addMonths(on, count * 12);

/** 這則提醒在 from～to（含）之間出現的日期；每年重複的提醒會在每年同一天出現 */
export function occurrences(reminder: Plan, from: string, to: string): string[] {
  if (!reminder.yearly) return reminder.on >= from && reminder.on <= to ? [reminder.on] : [];
  const result: string[] = [];
  const start = Math.max(0, Number(from.slice(0, 4)) - Number(reminder.on.slice(0, 4)));
  for (let count = start; ; count++) {
    const date = yearsLater(reminder.on, count);
    if (date > to) break;
    if (date >= from) result.push(date);
  }
  return result;
}

/**
 * 目前要處理的那一次日期。
 * 單次提醒：完成後回傳 undefined。
 * 每年重複：取今天以前最近的一次（最多只留一次逾期），已完成就往後找下一年。
 */
export function pendingDate(reminder: Plan, on: string): string | undefined {
  const done = reminder.doneThrough ?? '';
  if (!reminder.yearly) return reminder.on > done ? reminder.on : undefined;
  // 今天以前（含）最近的一次；起始日在未來就從第一次開始
  let count = Math.max(0, Number(on.slice(0, 4)) - Number(reminder.on.slice(0, 4)));
  while (count > 0 && yearsLater(reminder.on, count) > on) count--;
  let date = yearsLater(reminder.on, count);
  while (date <= done) date = yearsLater(reminder.on, ++count);
  return date;
}

export interface Upcoming<T extends Plan = Reminder> { reminder: T; date: string; daysLeft: number; active: boolean }

/** 所有未完成提醒的下一次日期，依日期排序；active 表示已進入提前提醒期間（或已逾期） */
export function upcoming<T extends Plan>(reminders: readonly T[], on: string): Upcoming<T>[] {
  return reminders.flatMap(reminder => {
    const date = pendingDate(reminder, on);
    if (!date) return [];
    const daysLeft = days(on, date);
    return [{ reminder, date, daysLeft, active: daysLeft <= Math.max(0, reminder.leadDays) }];
  }).sort((a, b) => a.date.localeCompare(b.date));
}

/** 標記完成：記下完成到哪一次，每年重複的提醒會自動換成下一年 */
export const markDone = <T extends Plan>(reminder: T, date: string): T => ({ ...reminder, doneThrough: date });

export const describeDays = (daysLeft: number) =>
  daysLeft === 0 ? '今天' : daysLeft > 0 ? '還有 ' + daysLeft + ' 天' : '已過 ' + -daysLeft + ' 天';

/** 該送出的通知：提前期間開始時通知一次、當天（或逾期後第一次開 App）再通知一次 */
export function notificationsDue<T extends Plan & { id: string; title: string }>(reminders: readonly T[], on: string, sent: ReadonlySet<string>) {
  return upcoming(reminders, on).flatMap(item => {
    if (!item.active) return [];
    const stage = item.daysLeft <= 0 ? 'day' : 'lead';
    const key = item.reminder.id + '|' + item.date + '|' + stage;
    return sent.has(key) ? [] : [{ key, item }];
  });
}
