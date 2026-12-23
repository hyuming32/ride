import type { Vehicle } from '../data/model';
import { DAY, recordTime } from './time';

type Reading = { at: string; odometer: number };

const dateOnly = (row: { at: string }) => row.at.length === 10;
const taipeiDay = (at: string) => Math.floor((recordTime(at) + 8 * 3_600_000) / DAY);

/**
 * 依時間排序里程紀錄。保養只記日期、沒有時間，所以排在同一天里程不超過它的最後一筆之後；
 * 當天其他紀錄的里程都比它高時，排在當天最前面。
 */
export function mileageOrder<T extends Reading>(rows: readonly T[]): T[] {
  const timed = rows.filter(row => !dateOnly(row)).map(row => ({ row, time: recordTime(row.at) }));
  const byDay = new Map<number, typeof timed>();
  for (const entry of timed) {
    const day = taipeiDay(entry.row.at);
    byDay.set(day, [...(byDay.get(day) ?? []), entry]);
  }
  const dated = rows.filter(dateOnly).sort((a, b) => a.odometer - b.odometer).map(row => {
    const lower = (byDay.get(taipeiDay(row.at)) ?? []).filter(entry => entry.row.odometer <= row.odometer);
    return { row, time: lower.length ? Math.max(...lower.map(entry => entry.time)) : recordTime(row.at) - 1 };
  });
  // 同時間時維持 timed 在前，只有日期的紀錄在後。
  return [...timed, ...dated].sort((a, b) => a.time - b.time).map(entry => entry.row);
}

/**
 * 是否為更換儀表之後的里程。更換當天只有日期的紀錄分不出先後，
 * 里程落在新儀表起點之後的合理範圍內才算新儀表的讀數，避免把舊儀表的里程當成目前里程。
 */
export function afterMeterReset(row: Reading, vehicle: Pick<Vehicle, 'type' | 'odometer' | 'meterResetAt' | 'meterResetKm'>) {
  if (!vehicle.meterResetAt || recordTime(row.at) >= recordTime(vehicle.meterResetAt)) return true;
  if (!dateOnly(row) || taipeiDay(row.at) !== taipeiDay(vehicle.meterResetAt)) return false;
  const driven = row.odometer - (vehicle.meterResetKm ?? vehicle.odometer);
  return driven >= 0 && driven <= (vehicle.type === 'car' ? 2000 : 1000);
}
