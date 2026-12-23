import type { Due, Vehicle } from '../data/model';
import { addMonths, DAY } from './time';

type Kind = Due['kind'];
export interface DueRule { kind: Kind; dueOn?: string; detail: string }

export function dueRules(vehicle: Pick<Vehicle, 'type' | 'powertrain' | 'displacementCc' | 'manufactureMonth'>, on: string): DueRule[] {
  const year = Number(on.slice(0, 4));
  const ev = vehicle.powertrain === 'ev';
  const moto = vehicle.type === 'moto';
  const cc = vehicle.displacementCc;
  const manufacture = vehicle.manufactureMonth ? vehicle.manufactureMonth + '-01' : undefined;
  const oldEnough = (years: number) => !manufacture || addMonths(manufacture, years * 12) <= on;
  const annual = (monthDay: string) => year + '-' + monthDay;
  const rules: DueRule[] = [];
  if (!(ev && year <= 2030)) {
    if (ev || !moto || cc === undefined || cc > 150) {
      rules.push({ kind: 'license', dueOn: annual('04-30'), detail: ev ? '依地方稅務機關公告' : '每年 4/30 前，依繳款通知' });
    }
    rules.push({ kind: 'road', dueOn: !moto && !ev ? annual('07-31') : undefined,
      detail: ev ? '依主管機關公告' : moto ? '依監理站通知' : '每年 7/31 前，依繳款通知' });
  }
  rules.push({ kind: 'insurance', detail: '以保單到期日為準' },
    { kind: 'voluntary', detail: '第三人責任、車體、竊盜等，以保單為準' });
  if ((!moto || (!ev && cc !== undefined && cc > 250)) && oldEnough(5)) {
    rules.push({ kind: 'inspection', detail: '依行照指定日，前後各一個月；' + (oldEnough(10) && manufacture ? '每年兩次' : manufacture ? '每年一次' : '週期依出廠車齡') });
  }
  if (!ev && oldEnough(moto ? 5 : 8)) {
    rules.push({ kind: 'emission', detail: moto ? '發照月份前後各一個月，每年一次' : '滿八年每兩年一次，依檢驗通知' });
  }
  rules.push({ kind: 'other', detail: '自行設定期限' });
  return rules;
}

export function isInsurance(kind: Kind) {
  return kind === 'insurance' || kind === 'voluntary';
}

/**
 * 去掉已續保的舊保單，其他紀錄原樣保留。
 * 任意險可能同時有好幾張（例如車體險、第三人責任險分開投保），新保單的保期要接在舊保單到期前後才算續保；
 * 還沒到期的預估紀錄不代表已經續保。
 */
export function withoutRenewed<T extends Pick<Due, 'kind' | 'dueOn' | 'startsOn' | 'paidOn' | 'estimated'>>(dues: readonly T[]): T[] {
  return dues.filter(old => !isInsurance(old.kind) || !dues.some(row => {
    if (row.kind !== old.kind || row.dueOn <= old.dueOn || (row.estimated && !row.paidOn)) return false;
    return row.kind === 'insurance' || (row.startsOn || addMonths(row.dueOn, -12)) >= addMonths(old.dueOn, -2);
  }));
}

export function inspectionWindow(dueOn: string) {
  return { from: addMonths(dueOn, -1), to: addMonths(dueOn, 1) };
}

export function insuranceWarning(inspectionOn: string, insuranceEnd?: string) {
  if (!insuranceEnd) return '驗車前請確認強制險效期至少 30 日。';
  if (Date.parse(insuranceEnd) - Date.parse(inspectionOn) < 30 * DAY) return '強制險在預定驗車日的剩餘效期不足 30 日，請先續保。';
}
