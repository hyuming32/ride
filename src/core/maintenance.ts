import guide from '../../docs/ref/maintenance_rules.json';
import type { Check, CheckItem, EnergyLog, Service, Settings, Vehicle } from '../data/model';
import { addMonths, DAY } from './time';
import { chronological } from './energy';
import { serviceMatch } from './serviceRules';

export const actionCodes = { I: 'inspect', R: 'replace', A: 'adjust', C: 'clean', L: 'lube' } as const;
export interface Rule {
  id: string;
  system: string;
  name: string;
  action: keyof typeof actionCodes;
  intervalKm?: number | null;
  intervalMonths?: number | null;
  note: string;
}

export function maintenanceRules(vehicle: Pick<Vehicle, 'type' | 'powertrain'>): Rule[] {
  const groups = new Map(guide.categories.flatMap(group => group.children.map(child => [child.id, group.name] as const)));
  const ev = vehicle.powertrain === 'ev';
  const rules: Rule[] = guide.items
    .filter(item => item.vehicleTypes.includes(vehicle.type === 'moto' ? 'motorcycle' : 'car'))
    .filter(item => !ev || !/(?:_engine_|_fuel_|_cooling_|_drivetrain_(?:fluid|gear|cvt)|_steering_fluid)/.test(item.categoryId))
    .map(item => ({
      ...item,
      name: ev && item.id.startsWith('battery_') ? item.name.replace('電瓶', '12V 輔助電瓶') : item.name,
      system: groups.get(item.categoryId) ?? '其他',
      action: item.action as Rule['action'],
    }));
  if (vehicle.powertrain !== 'gas') {
    rules.push(
      { id: 'ev_caliper', system: '煞車系統', name: '煞車卡鉗清潔與潤滑', action: 'L', intervalMonths: 24, note: '依原廠保養手冊調整' },
      { id: 'ev_coolant', system: '三電系統', name: '高壓電池冷卻液', action: 'I', note: '請查閱原廠手冊，依車款規範安排檢查' },
      { id: 'ev_soh', system: '三電系統', name: '高壓電池健康度', action: 'I', note: '可記錄 SOH %' },
      { id: 'ev_reduction', system: '三電系統', name: '減速箱油', action: 'I', note: '請查閱原廠手冊' },
    );
  }
  return rules;
}

export function maintenanceReminders(
  vehicle: Vehicle, services: readonly Service[], logs: readonly EnergyLog[], now: string, odometer: number,
  settings?: Pick<Settings, 'oilKm' | 'reminderDays'>, checks: readonly Check[] = [], items: readonly CheckItem[] = [],
) {
  const currentDate = now.slice(0, 10);
  const ahead = Math.max(0, ...(settings?.reminderDays ?? [30]));
  const allService = chronological([...services, ...checks].filter(row => !row.deletedAt && !row.preTrip));
  const last = allService.at(-1);
  const oilRule = vehicle.type === 'car' ? 'engine_oil_car' : 'engine_oil_motorcycle';
  const reminders: string[] = [];
  for (const rule of maintenanceRules(vehicle)) {
    const explicit = allService.filter(row =>
      (rule.id === oilRule && /機油(?!芯|濾)/.test(row.title)) ||
      items.some(item => !item.deletedAt && item.checkId === row.id && item.ruleId === rule.id &&
        (item.action === actionCodes[rule.action] || (rule.action === 'L' && item.action === 'clean'))) ||
      serviceMatch(row.title, rule) === 'match',
    );
    if (!explicit.length && rule.id !== oilRule && !rule.id.startsWith('ev_') &&
      !(vehicle.powertrain === 'ev' && /tire_rotation|brake_fluid_replace|battery_inspect|cabin_air_filter|drive_chain/.test(rule.id))) continue;
    // 只寫「煞車」「電瓶」這類籠統名稱時：檢查類一律重算；更換類只在沒有明確紀錄時採用。
    const performed = (explicit.length && rule.action !== 'I' ? explicit
      : allService.filter(row => explicit.includes(row) || serviceMatch(row.title, rule) === 'general')).at(-1);
    if (!rule.intervalKm && !rule.intervalMonths) {
      if (!performed && /coolant|reduction/.test(rule.id)) reminders.push(rule.name + '：' + rule.note);
      continue;
    }
    const baseDate = performed?.at || vehicle.purchasedOn || vehicle.createdAt;
    const date = rule.intervalMonths ? addMonths(baseDate, rule.intervalMonths) : undefined;
    const intervalKm = rule.id === oilRule ? settings?.oilKm ?? rule.intervalKm : rule.intervalKm;
    const baseKm = performed?.odometer ?? vehicle.odometer;
    const resetOccurred = vehicle.meterResetAt && Date.parse(baseDate) < Date.parse(vehicle.meterResetAt);
    const km = intervalKm ? (resetOccurred ? vehicle.meterResetKm ?? vehicle.odometer : baseKm) + intervalKm : undefined;
    // 接近到期才提醒：日期看設定的提前天數，里程看週期的最後 10%。
    if ((date && Date.parse(date) - Date.parse(currentDate) <= ahead * DAY) ||
        (km !== undefined && intervalKm && odometer >= km - intervalKm * 0.1)) {
      reminders.push([rule.name, km !== undefined ? km.toLocaleString('zh-TW') + ' km' : '', date ?? ''].filter(Boolean).join('・'));
    }
  }
  const latestFuel = chronological(logs.filter(row => !row.deletedAt && row.kind === 'fuel')).at(-1);
  if (vehicle.powertrain === 'phev' && latestFuel && Date.parse(now) - Date.parse(latestFuel.at) > 90 * DAY) {
    reminders.push('汽油久放：距上次加油超過 90 天');
  }
  return { reminders, nextService: last ? addMonths(last.at, 6) : undefined };
}

export function preTripItems(vehicle: Pick<Vehicle, 'powertrain' | 'type'>) {
  const ev = vehicle.powertrain === 'ev';
  const allowed = guide.preTripChecklist.filter(item => {
    if (vehicle.type === 'moto' && (/汽車/.test(item.name) && !/胎壓/.test(item.name) || /power_steering/.test(item.id))) return false;
    return !ev || item.group === '安全檢查' || /brake_fluid|washer/.test(item.id);
  });
  return [
    ...(ev ? [
      { id: 'ev_charge', name: '電量與充電規劃' },
      { id: 'ev_coolant', name: '高壓系統冷卻液液位（依原廠手冊）' },
      { id: 'ev_12v', name: '12V 輔助電瓶狀態' },
    ] : []),
    ...allowed,
  ];
}
