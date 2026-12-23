import { DAY, recordTime, taipei } from './time';

export const BACKUP_REMINDER_DAYS = 30;

/** 計算距離上次備份是否已超過提醒門檻（30 天）；回傳 undefined 表示不需提醒，Infinity 表示從未備份過 */
export function backupReminderDays(
  lastIso: string | undefined,
  todayIso: string,
  hasRecords: boolean,
): number | undefined {
  if (!hasRecords) return undefined;
  if (!lastIso) return Infinity;
  const lastMs = recordTime(lastIso);
  const todayMs = recordTime(todayIso);
  if (Number.isNaN(lastMs)) return Infinity;
  if (Number.isNaN(todayMs)) return undefined;
  const lastDay = taipei(new Date(lastMs)).slice(0, 10);
  const todayDay = taipei(new Date(todayMs)).slice(0, 10);
  const days = Math.floor((Date.parse(todayDay) - Date.parse(lastDay)) / DAY);
  return days > BACKUP_REMINDER_DAYS ? days : undefined;
}
