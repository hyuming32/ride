import { describe, expect, it } from 'vitest';
import { costs } from './cost';
import { readCsv, writeCsv } from './csv';
import { dueRules, inspectionWindow, insuranceWarning } from './dues';
import { distance, distanceInRange, energyStats, energyStatsInRange, fuelSavings, homeChargeKwh, mileageWarning, nextFuel, previousMileage, sinceLastFill } from './energy';
import { periodRange } from './period';
import { maintenanceReminders, maintenanceRules, preTripItems } from './maintenance';
import { mergeRows } from './merge';
import { splitServiceTitle } from './serviceTitle';
import { addMonths, taipei, uuid7 } from './time';
import type { Due, EnergyLog, Row, Service, Vehicle } from '../data/model';
import { checkFuelTotal, parseReading } from '../ocr/parse';

const row: Row = {
  id: 'row', vehicleId: 'car', createdAt: '2026-01-01T00:00:00+08:00',
  updatedAt: '2026-01-01T00:00:00+08:00', deletedAt: null,
};
const vehicle: Vehicle = { ...row, id: 'car', type: 'car', powertrain: 'gas', name: '測試車', plate: '', odometer: 0, specs: [] };
const fuel = (day: number, km: number, liters: number, full = true, amount = liters * 30): EnergyLog => ({
  ...row, id: 'fuel-' + day, at: '2026-01-' + String(day).padStart(2, '0') + 'T00:00:00+08:00',
  odometer: km, kind: 'fuel', place: '', note: '', amount, liters, full,
});
const charge = (day: number, km: number, kwh: number, amount: number): EnergyLog => ({
  ...fuel(day, km, 0), kind: 'charge', chargeMode: 'home', kwh, amount,
});
const service: Service = {
  ...row, at: '2026-01-31', odometer: 100, title: '機油', amount: 500, shop: '', note: '',
};

describe('1・里程防呆', () => {
  const previous = { at: '2026-01-01T12:00:00+08:00', odometer: 4000 };
  it('回報倒退與三天內超過車種門檻', () => {
    expect(mileageWarning({ ...previous, odometer: 3999 }, previous, 'car')).toMatch('低於');
    expect(mileageWarning({ ...previous, odometer: 6001 }, previous, 'car')).toBeDefined();
    expect(mileageWarning({ ...previous, odometer: 5001 }, previous, 'moto')).toBeDefined();
  });
  it('允許相同里程、等於門檻及三天整', () => {
    expect(mileageWarning(previous, previous, 'car')).toBeUndefined();
    expect(mileageWarning({ ...previous, odometer: 6000 }, previous, 'car')).toBeUndefined();
    expect(mileageWarning({ at: '2026-01-04T12:00:00+08:00', odometer: 6001 }, previous, 'car')).toBeUndefined();
  });
});

describe('2・能源統計', () => {
  it('加滿到加滿含中途補油並略過尾端未加滿', () => {
    const result = energyStats([fuel(4, 1300, 10, false), fuel(1, 1000, 22), fuel(3, 1250, 15), fuel(2, 1100, 10, false)]);
    expect(result.kmPerLiter).toBe(10);
  });
  it('電耗與插電油電區間能源成本分開計算', () => {
    const result = energyStats([fuel(1, 1000, 20), charge(2, 1100, 10, 50), fuel(3, 1150, 5), charge(4, 1200, 20, 100)]);
    expect(result.kmPerKwh).toBe(5);
    expect(result.perKm).toBe(1.5);
    expect(result.cost).toBe(900);
    expect(homeChargeKwh(undefined, 20, 50, 60)).toBe(18);
  });
  it('期間首筆加滿使用期初前的有效加滿當起點，起點到首筆的里程算進期間', () => {
    const prior = { ...fuel(1, 1000, 50), at: '2025-12-31', dashEfficiency: 99 };
    const missing = { ...fuel(1, 9000, 10), odometerMissing: true, dashEfficiency: 99 };
    const first = { ...fuel(2, 1200, 20), dashEfficiency: 11 };
    const next = { ...fuel(3, 1300, 10), dashEfficiency: 11 };
    const result = energyStatsInRange([prior, missing, first, next], periodRange('month', '2026-01-03'));
    expect(result).toMatchObject({ km: 300, cost: 1200, dashKmPerLiter: 11 });
    // 缺里程那次加的 10 L 仍算進 prior→first 這段：200 km ÷ 30 L，first→next 100 km ÷ 10 L，取兩段平均。
    expect(result.kmPerLiter).toBeCloseTo((200 / 30 + 10) / 2);
    expect(distance([prior, missing, first, next])).toBe(300);
    expect(previousMileage([prior, missing], missing.at)).toBe(prior);
    expect(mileageWarning(missing, prior, 'car')).toBeUndefined();
  });
  it('跨不連續年份時只用各段期初前的加滿當起點，不算中間年份', () => {
    const rows = [
      { ...fuel(1, 100, 10), at: '2023-01-01' },
      { ...fuel(2, 200, 10), at: '2023-01-02' },
      { ...fuel(3, 1400, 10), at: '2024-12-31' },
      { ...fuel(4, 1500, 10), at: '2025-01-01' },
      { ...fuel(5, 1600, 10), at: '2025-01-02' },
    ];
    expect(energyStatsInRange(rows, periodRange('years', '2026-01-01', [2023, 2025])))
      .toMatchObject({ km: 300, kmPerLiter: 10, cost: 1200, perKm: 3 });
  });
  it('缺公升的加滿可當下一段起點，缺金額不列入自助節省', () => {
    const logs = [
      { ...fuel(1, 1000, 20), unitPrice: 30, amount: 0, amountMissing: true },
      { ...fuel(2, 1200, 0), liters: undefined },
      fuel(3, 1300, 10),
    ];
    expect(energyStats(logs).kmPerLiter).toBe(10);
    expect(fuelSavings(logs, periodRange('month', '2026-01-03')).total).toBe(0);
  });
  it('不跨越里程歸零、略過軟刪除', () => {
    const result = energyStats([fuel(1, 1000, 20), fuel(2, 50, 10), fuel(3, 250, 10), { ...fuel(4, 500, 20), deletedAt: row.updatedAt }]);
    expect(result.kmPerLiter).toBe(20);
    expect(result.km).toBe(200);
  });
});

describe('2b・油耗只用上次加滿到這次加滿', () => {
  const at = (date: string, row: EnergyLog) => ({ ...row, at: date + 'T08:00:00+08:00' });
  it('每段加滿到加滿算一個數字，未加滿的公升數併入該段，平均油耗取各段平均', () => {
    const logs = [
      fuel(1, 10000, 30),
      fuel(2, 10200, 10, false),
      fuel(3, 10500, 25),
      fuel(4, 10800, 20),
    ];
    const stats = energyStats(logs);
    expect(stats.fuelSegments.map(segment => [segment.km, segment.liters, segment.kmPerLiter]))
      .toEqual([[500, 35, 500 / 35], [300, 20, 15]]);
    expect(stats.kmPerLiter).toBeCloseTo((500 / 35 + 15) / 2);
  });
  it('只有未加滿、或只有一次加滿時不算油耗', () => {
    expect(energyStats([fuel(1, 1000, 10, false), fuel(2, 1200, 10, false)]).kmPerLiter).toBeUndefined();
    expect(energyStats([fuel(1, 1000, 30), fuel(2, 1200, 10, false)]).kmPerLiter).toBeUndefined();
  });
  it('期初前的未加滿補油要併入跨期間那一段，不能只用期間內加滿的公升數', () => {
    const logs = [
      at('2026-11-20', fuel(1, 10000, 30)),
      at('2026-11-28', fuel(2, 10200, 10, false)),
      at('2026-12-05', fuel(3, 10500, 25)),
    ];
    const december = energyStatsInRange(logs, periodRange('month', '2026-12-10'));
    expect(december.kmPerLiter).toBeCloseTo(500 / 35);
    expect(december.fuelSegments[0].liters).toBe(35);
  });
  it('沒填里程的加油仍計入公升數', () => {
    const logs = [fuel(1, 10000, 30), { ...fuel(2, 0, 10, false), odometerMissing: true }, fuel(3, 10500, 25)];
    expect(energyStats(logs).kmPerLiter).toBeCloseTo(500 / 35);
  });
  it('中間有缺公升數的加油，該段不算油耗', () => {
    const logs = [fuel(1, 10000, 30), { ...fuel(2, 10200, 0, false), liters: undefined }, fuel(3, 10500, 25), fuel(4, 10800, 20)];
    expect(energyStats(logs).kmPerLiter).toBe(15);
  });
  it('電耗：換電或缺度數會斷開，沒填里程的充電度數併入下一段', () => {
    const swap = { ...charge(2, 1100, 0, 0), chargeMode: 'swap' as const };
    expect(energyStats([charge(1, 1000, 10, 50), swap, charge(3, 1200, 10, 50)]).kmPerKwh).toBeUndefined();
    const noOdo = { ...charge(2, 0, 10, 50), odometerMissing: true };
    expect(energyStats([charge(1, 1000, 10, 50), noOdo, charge(3, 1200, 10, 50)]).kmPerKwh).toBe(10);
  });
});

describe('2c・算出的數字是其他區段兩倍以上就視為漏記', () => {
  const at = (date: string, row: EnergyLog) => ({ ...row, at: date + 'T08:00:00+08:00' });
  // 使用者回報：今年 4 次都加滿，但更早只匯入過一筆很舊的加滿，算出 117 km/L。
  const old = [at('2024-03-01', fuel(1, 96000, 40)), at('2024-03-15', fuel(2, 96400, 10, false))];
  const year = [
    at('2026-11-06', fuel(6, 152639, 45.7)),
    at('2026-11-13', fuel(13, 152927, 28.92)),
    at('2026-11-19', fuel(19, 153558, 41.27)),
    at('2026-12-09', fuel(9, 154294, 42.38)),
  ];
  const expected = (288 / 28.92 + 631 / 41.27 + 736 / 42.38) / 3;
  it('期初前的起點被判定漏記時不當起點，油耗與每公里花費只看本期', () => {
    const stats = energyStatsInRange([...old, ...year], periodRange('year', '2026-12-11'));
    expect(stats.fuelSegments).toHaveLength(3);
    expect(stats.kmPerLiter).toBeCloseTo(expected);
    expect(stats.km).toBe(154294 - 152639);
  });
  it('每筆標出距上次加油的里程與是否可能漏記', () => {
    const gaps = sinceLastFill([...old, ...year]);
    expect(gaps.get('fuel-6')).toEqual({ km: 152639 - 96400, missed: true });
    expect(gaps.get('fuel-13')).toEqual({ km: 288, missed: false });
    expect(gaps.get('fuel-9')).toEqual({ km: 736, missed: false });
    expect(gaps.get('fuel-1')).toBeUndefined();
  });
  it('累計也略過被判定漏記的那一段', () => {
    expect(energyStats([...old, ...year]).kmPerLiter).toBeCloseTo(expected);
  });
  it('剛好兩倍不算，超過才算；少於三段無從比較就不判斷', () => {
    // 10、10、20 km/L：20 等於其他兩段中位數 10 的兩倍，不算漏記。
    const even = [fuel(1, 0, 10), fuel(2, 100, 10), fuel(3, 200, 10), fuel(4, 400, 10)];
    expect(sinceLastFill(even).get('fuel-4')?.missed).toBe(false);
    const high = [fuel(1, 0, 10), fuel(2, 100, 10), fuel(3, 200, 10), fuel(4, 410, 10)];
    expect(sinceLastFill(high).get('fuel-4')?.missed).toBe(true);
    expect(sinceLastFill([fuel(1, 0, 10), fuel(2, 100, 10), fuel(3, 1000, 10)]).get('fuel-3')?.missed).toBe(false);
  });
  it('插電油電一樣跟自己其他區段比，不會因為用電跑得多就被擋', () => {
    const logs = [fuel(1, 1000, 10), fuel(2, 1600, 10), fuel(3, 2100, 10), fuel(4, 2650, 10)];
    expect(energyStats(logs).kmPerLiter).toBeCloseTo((60 + 50 + 55) / 3);
  });
  it('電車：充電到充電的電耗是其他段兩倍以上，標示漏記且不算電耗', () => {
    const logs = [charge(1, 1000, 30, 100), charge(2, 1200, 30, 100), charge(3, 1400, 30, 100), charge(4, 2400, 30, 100)];
    expect(sinceLastFill(logs).get('fuel-2')).toEqual({ km: 200, missed: false });
    expect(sinceLastFill(logs).get('fuel-4')).toEqual({ km: 1000, missed: true });
    expect(energyStats(logs).kmPerKwh).toBeCloseTo(400 / 60);
  });
});

describe('3・下次加油', () => {
  const logs = [fuel(1, 1000, 20), fuel(11, 1200, 20)];
  const now = new Date('2026-01-16T00:00:00+08:00');
  it('有油箱容量時以平均日里程推算剩餘與日期', () => {
    expect(nextFuel(logs, 1300, 30, now)).toEqual({ averageDays: 10, remainingKm: 200, suggestedOn: '2026-01-26' });
  });
  it('油箱容量空白時只回傳平均間隔', () => {
    expect(nextFuel(logs, 1300, undefined, now)).toEqual({ averageDays: 10 });
  });
});

describe('保養項目表單', () => {
  it('分開勾選項目與自訂項目，忽略空片段', () => {
    expect(splitServiceTitle(' 機油、 皮帶 、 、輪胎、異音檢查 ', ['機油', '輪胎'])).toEqual({
      picked: ['機油', '輪胎'], other: '皮帶、異音檢查',
    });
    expect(splitServiceTitle('', ['機油'])).toEqual({ picked: [], other: '' });
  });
});

describe('4・保養分流', () => {
  it('汽機車機油週期與上次保養加六個月', () => {
    expect(maintenanceRules(vehicle).find(rule => rule.id === 'engine_oil_car')?.intervalKm).toBe(5000);
    expect(maintenanceRules({ ...vehicle, type: 'moto' }).find(rule => rule.id === 'engine_oil_motorcycle')?.intervalKm).toBe(3000);
    const noPurchaseDate = { ...vehicle, purchasedOn: '' };
    expect(maintenanceReminders(noPurchaseDate, [], [], '2026-07-01T00:00:00+08:00', 800).reminders.length)
      .toBeGreaterThan(0);
    const result = maintenanceReminders(vehicle, [service], [], '2026-07-15T00:00:00+08:00', 800);
    expect(result.nextService).toBe('2026-07-31');
    expect(result.reminders.join(' ')).toMatch('5,100 km');
  });
  it('純電車排除燃油專用項目並加列純電週期', () => {
    const ev = { ...vehicle, powertrain: 'ev' as const };
    const rules = maintenanceRules(ev);
    expect(rules.some(rule => rule.name.includes('機油'))).toBe(false);
    expect(rules.find(rule => rule.id === 'tire_rotation_adjust_car')?.intervalKm).toBe(10000);
    expect(rules.find(rule => rule.id === 'ev_caliper')?.intervalMonths).toBe(24);
    expect(rules.some(rule => rule.name.includes('12V'))).toBe(true);
    expect(preTripItems(ev).some(item => item.name.includes('機油'))).toBe(false);
  });
  it('插電油電保留機油時間與超過 90 天久放提醒', () => {
    const phev = { ...vehicle, powertrain: 'phev' as const };
    expect(maintenanceReminders(phev, [service], [fuel(1, 100, 5)], '2026-04-01T00:00:00+08:00', 900).reminders.join(' ')).not.toMatch('久放');
    expect(maintenanceReminders(phev, [service], [fuel(1, 100, 5)], '2026-04-02T00:00:00+08:00', 900).reminders.join(' ')).toMatch('汽油久放');
  });
});

describe('5・稅費與驗車', () => {
  it('純電免稅到 2030 年底並持續免排氣檢驗', () => {
    const ev = { ...vehicle, manufactureMonth: '2018-04', powertrain: 'ev' as const };
    expect(dueRules(ev, '2030-12-31').map(rule => rule.kind)).toEqual(['insurance', 'voluntary', 'inspection', 'other']);
    expect(dueRules(ev, '2031-01-01').map(rule => rule.kind)).toContain('license');
    expect(dueRules(ev, '2031-01-01').map(rule => rule.kind)).not.toContain('emission');
  });
  it('150cc 以下免牌照稅，251cc 與 PHEV 依車種規則', () => {
    const moto = { ...vehicle, type: 'moto' as const, manufactureMonth: '2018-01' };
    expect(dueRules({ ...moto, displacementCc: 150 }, '2026-12-09').map(rule => rule.kind)).toEqual(['road', 'insurance', 'voluntary', 'emission', 'other']);
    expect(dueRules({ ...moto, displacementCc: 251 }, '2026-12-09').map(rule => rule.kind)).toContain('inspection');
    expect(dueRules({ ...vehicle, powertrain: 'phev' }, '2026-01-01').slice(0, 2).map(rule => rule.dueOn)).toEqual(['2026-04-30', '2026-07-31']);
    expect(dueRules({ ...vehicle, manufactureMonth: '2025-01' }, '2026-12-09').some(rule => rule.kind === 'inspection')).toBe(false);
  });
  it('前後一個月採月底截斷，檢查強制險 30 日', () => {
    expect(inspectionWindow('2026-01-31')).toEqual({ from: '2025-12-31', to: '2026-02-28' });
    expect(insuranceWarning('2026-01-01', '2026-01-30')).toBeDefined();
    expect(insuranceWarning('2026-01-01', '2026-01-31')).toBeUndefined();
  });
});

describe('6・養車成本', () => {
  const include = { parking: false, etc: false, fine: false, other: false };
  const data = {
    energy_logs: [fuel(1, 100, 20)],
    services: [{ ...service, at: '2025-01-01' }],
    dues: [{ ...row, kind: 'insurance' as const, amount: 1000, dueOn: '2027-01-01', paidOn: '2026-12-01' },
      { ...row, kind: 'road' as const, amount: 10000, dueOn: '2026-07-31' }],
    expenses: [{ ...row, at: '2026-03-01', kind: 'parking' as const, note: '', amount: 120 }],
  };
  const insurance: Due = {
    ...row, kind: 'voluntary', amount: 12000, startsOn: '2026-07-01', dueOn: '2027-07-01',
    paidOn: '2026-06-20', months: 12, startMonth: '2026-07',
  };
  it('已繳保費按起始月跨年攤提，總額保持不變', () => {
    const bundle = { dues: [insurance] };
    expect(costs(bundle, include, 2026).groups.dues).toBe(6000);
    expect(costs(bundle, include, 2027).groups.dues).toBe(6000);
    expect(costs(bundle, include)).toMatchObject({ total: 12000 });
    expect(Object.keys(costs(bundle, include).monthly)).toHaveLength(12);
  });
  it('未繳保費不列入成本，舊紀錄整筆入帳在實際繳費月', () => {
    expect(costs({ dues: [{ ...insurance, paidOn: undefined }] }, include).monthly).toEqual({});
    expect(costs({ dues: [{ ...insurance, months: undefined, startMonth: undefined }] }, include).monthly)
      .toEqual({ '2026-06': 12000 });
  });
  it('單年、累計、歷年度及其他支出開關', () => {
    expect(costs(data, include, 2026).total).toBe(1600);
    expect(costs(data, include).total).toBe(2100);
    const extended = costs(data, { ...include, parking: true }, 2026);
    expect(extended.history).toEqual({ 2025: 500, 2026: 1720 });
    expect(extended.total).toBe(1720);
  });
});

describe('7・CSV 與合併', () => {
  it('BOM、引號、逗號、多行及空欄可來回', () => {
    const matrix = [['名稱', '備註'], ['測試,車', '他說「"好"」\r\n第二行'], ['', '']];
    const csv = writeCsv(matrix);
    expect(csv.startsWith('\uFEFF')).toBe(true);
    expect(readCsv(csv)).toEqual(matrix);
    expect(() => readCsv('"未關閉')).toThrow();
  });
  it('比較實際時刻，較新的軟刪除勝且舊資料無法復活', () => {
    const deletion = { ...row, updatedAt: '2025-12-31T17:00:00Z', deletedAt: '2025-12-31T17:00:00Z' };
    expect(mergeRows([row], [deletion])).toEqual([deletion]);
    expect(mergeRows([deletion], [row])).toEqual([deletion]);
    expect(mergeRows([row], [{ ...row, deletedAt: row.updatedAt }])[0].deletedAt).toBe(row.updatedAt);
  });
});

describe('OCR 與時區', () => {
  it('辨識民國日期、千分位、里程與交叉驗證', () => {
    const reading = parseReading('115/12/09 10:24\n總里程 154,294 km\n單價：34.7\n42.38 公升\n總金額 NT$ 1,471');
    expect(reading).toMatchObject({ at: '2026-12-09T10:24:00+08:00', odometer: 154294, liters: 42.38, unitPrice: 34.7, amount: 1471, warnings: [] });
    expect(parseReading('1471\n42.38\n34.7')).toMatchObject({ amount: 1471, liters: 42.38, unitPrice: 34.7 });
    expect(parseReading('總計 500\n20 L\n單價 30').warnings).toHaveLength(1);
    expect(parseReading('2026-02-31 10:24').at).toBeUndefined();
    expect(checkFuelTotal(10, 30, 297.02)).toBe(false);
    expect(checkFuelTotal(1, 30, 29)).toBe(true);
  });
  it('維持台北時區與 UUID v7 格式', () => {
    expect(taipei(new Date('2026-12-09T16:00:00Z'))).toBe('2026-12-10T00:00:00.000+08:00');
    expect(addMonths('2026-08-31', 6)).toBe('2027-02-28');
    expect(uuid7(0)).toMatch(/^00000000-0000-7[\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}$/);
  });
});

describe('補給紀錄編輯與統計', () => {
  it('單據同時列有總金額和實付時優先辨識實付', () => {
    expect(parseReading('總金額 900\n實付金額 870').amount).toBe(870);
  });

  it('依編輯後的日期找上一筆里程並排除自己', () => {
    const previous = fuel(1, 1000, 20);
    const editing = fuel(2, 1150, 20);
    const future = fuel(3, 1200, 20);
    const prior = previousMileage([future, editing, previous], editing.at, editing.id);
    expect(prior).toBe(previous);
    expect(mileageWarning({ ...editing, odometer: 1100 }, prior, 'car')).toBeUndefined();
  });

  it('按補給類型平均已填的儀表值，並與實際油耗比較', () => {
    const stats = energyStats([
      { ...fuel(1, 0, 20), dashEfficiency: 10.6 },
      { ...fuel(2, 200, 20), dashEfficiency: 10.8 },
      { ...fuel(3, 400, 20) },
      { ...fuel(4, 600, 20), dashEfficiency: 99, deletedAt: row.updatedAt },
      { ...charge(5, 600, 10, 50), dashEfficiency: 5 },
    ]);
    expect(stats.kmPerLiter).toBe(10);
    expect(stats.dashKmPerLiter).toBeCloseTo(10.7);
    expect(stats.dashKmPerKwh).toBe(5);
    expect(stats.dashDiffPercent).toBeCloseTo(7);
  });

  it('年度折扣以有中油牌價的公升數加權，成本使用實付', () => {
    const rows = [
      { ...fuel(1, 0, 10, true, 290), pumpAmount: 300, unitPrice: 29, listPrice: 30 },
      { ...fuel(2, 200, 30, true, 840), unitPrice: 28, listPrice: 30 },
      { ...fuel(3, 400, 20), unitPrice: 30, pumpAmount: 700 },
      { ...fuel(4, 600, 20), listPrice: 35, unitPrice: 30, deletedAt: row.updatedAt },
    ];
    expect(fuelSavings(rows, '2026')).toEqual({ total: 70, perLiter: 1.75 });
    expect(energyStats(rows).perKm).toBe(1440 / 400);
    expect(costs({ energy_logs: rows }, { parking: false, etc: false, fine: false, other: false }).total).toBe(1730);
  });
});

describe('distanceInRange', () => {
  const rows = [
    { at: '2025-12-22', odometer: 10000 },
    { at: '2026-01-11', odometer: 10400 },
    { at: '2026-06-01', odometer: 13000 },
    { at: '2026-06-02', odometer: 0, odometerMissing: true },
    { at: '2027-01-05', odometer: 16000 },
  ];
  it('counts the part of a segment that crosses the start of the year', () => {
    // 12/22 → 1/11 is 20 days; 10 of them fall in 2026, so 200 of the 400 km count.
    expect(distanceInRange(rows.slice(0, 3), '2026-01-01', '2026-12-31')).toBe(200 + 2600);
  });
  it('splits a segment across the end of the year and adds up to the total', () => {
    const y2025 = distanceInRange(rows, '2025-01-01', '2025-12-31');
    const y2026 = distanceInRange(rows, '2026-01-01', '2026-12-31');
    const y2027 = distanceInRange(rows, '2027-01-01', '2027-12-31');
    expect(Math.abs(y2025 + y2026 + y2027 - 6000)).toBeLessThanOrEqual(2);
  });
  it('equals distance() without a range', () => {
    expect(distanceInRange(rows)).toBe(distance(rows));
  });
  it('同一天先加油再保養（保養只有日期）時不重複計算', () => {
    const sameDay = [
      { at: '2026-03-01T09:00:00+08:00', odometer: 1000 },
      { at: '2026-03-10T09:00:00+08:00', odometer: 1500 },
      { at: '2026-03-10', odometer: 1520 },
      { at: '2026-03-20T09:00:00+08:00', odometer: 2000 },
    ];
    expect(distanceInRange(sameDay, '2026-01-01', '2026-12-31')).toBe(1000);
  });
});
