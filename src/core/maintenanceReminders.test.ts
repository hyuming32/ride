import { describe, expect, it } from 'vitest';
import type { Check, CheckItem, Row, Service, Vehicle } from '../data/model';
import { maintenanceReminders } from './maintenance';

const row: Row = {
  id: 'row', vehicleId: 'car', createdAt: '2026-01-01T00:00:00+08:00',
  updatedAt: '2026-01-01T00:00:00+08:00', deletedAt: null,
};
const car: Vehicle = { ...row, id: 'car', type: 'car', powertrain: 'gas', name: '測試車', plate: '', odometer: 10000, purchasedOn: '2026-01-01', specs: [] };
const done = (title: string, at = '2026-01-10', odometer = 10000): Service =>
  ({ ...row, id: title + at, at, odometer, title, amount: 0, shop: '', note: '' });
const settings = { reminderDays: [30, 7] };
const remind = (services: Service[], on: string, odometer: number, vehicle = car, checks: Check[] = [], items: CheckItem[] = []) =>
  maintenanceReminders(vehicle, services, [], on + 'T12:00:00+08:00', odometer, settings, checks, items).reminders;

describe('機油提醒只在接近到期時出現', () => {
  it('剛換完不提醒，最後 10% 里程、提前天數內及逾期才提醒', () => {
    const oil = [done('機油')];
    expect(remind(oil, '2026-01-10', 10000)).toEqual([]);
    expect(remind(oil, '2026-02-01', 14499)).toEqual([]);
    expect(remind(oil, '2026-02-01', 14500)).toEqual(['機油更換（汽車）・15,000 km・2026-07-10']);
    expect(remind(oil, '2026-06-09', 10100)).toEqual([]);
    expect(remind(oil, '2026-06-10', 10100)).toHaveLength(1);
    expect(remind(oil, '2027-01-01', 10100)).toHaveLength(1);
  });
  it('逾期後再記一次機油，提醒就消失', () => {
    expect(remind([done('機油'), done('機油', '2026-08-01', 15200)], '2026-08-01', 15200)).toEqual([]);
  });
});

describe('一般保養紀錄接上保養提醒', () => {
  const fresh = done('機油', '2027-12-31', 11000);
  const later = (title: string, vehicle = car) => remind([done(title), fresh], '2028-01-10', 11000, vehicle).join('\n');

  it.each([
    ['冷氣', '冷氣濾網更換'], ['煞車', '煞車來令片檢查'], ['輪胎', '輪胎換位'], ['電瓶', '電瓶更換'],
    ['濾芯', '空氣濾芯更換'], ['機油芯', '機油芯更換'], ['雨刷', '雨刷更換'], ['煞車油更換', '煞車油更換'],
  ])('記過「%s」，逾期會提醒「%s」', (title, expected) => {
    expect(remind([done(title)], '2026-01-10', 10000)).toEqual([]);
    expect(later(title)).toContain(expected);
  });
  it('一筆勾選多個項目時各自計算，重新保養後消失', () => {
    expect(later('冷氣、煞車、輪胎').split('\n')).toHaveLength(3);
    expect(remind([done('冷氣、煞車、輪胎'), fresh, done('冷氣、煞車、輪胎', '2028-01-10', 11000)], '2028-01-10', 11000)).toEqual([]);
  });
  it('只檢查、補胎、煞車燈或沒有週期的項目，不當成更換', () => {
    for (const title of ['電瓶檢查', '補胎', '胎壓', '煞車燈', '燈泡', '雨刷水', '洗車']) {
      expect(later(title)).not.toMatch('更換');
    }
    expect(later('煞車燈')).toBe('');
    expect(later('輪胎補胎')).toBe('');
  });
  it('沒記過的項目不會憑空提醒，已刪除的紀錄不算', () => {
    expect(remind([fresh], '2028-01-10', 11000)).toEqual([]);
    expect(remind([{ ...done('冷氣'), deletedAt: row.updatedAt }, fresh], '2028-01-10', 11000)).toEqual([]);
  });
  it('籠統的「煞車」不會把已記錄的煞車油更換往後延', () => {
    const texts = remind([done('煞車油更換'), done('煞車', '2028-01-05', 11000), fresh], '2028-01-10', 11000);
    expect(texts.join()).toContain('煞車油更換');
    expect(texts.join()).not.toContain('來令片');
  });
  it('進階保養紀錄仍照原本的項目計算', () => {
    const check: Check = done('進階保養');
    const item: CheckItem = { ...row, id: 'item', checkId: check.id, ruleId: 'cabin_air_filter_replace_car', system: '', item: '', action: 'replace', note: '', metrics: [] };
    expect(remind([fresh], '2028-01-10', 11000, car, [check], [item]).join()).toContain('冷氣濾網更換');
    expect(remind([fresh, done('冷氣', '2028-01-09', 11000)], '2028-01-10', 11000, car, [check], [item])).toEqual([]);
  });
});

describe('純電車保養提醒', () => {
  const ev: Vehicle = { ...car, powertrain: 'ev' };
  const dated = (services: Service[], on: string) => remind(services, on, 10000, ev).filter(text => /\d{4}-\d\d-\d\d/.test(text));
  it('剛建檔不會出現有週期的提醒，到期才出現', () => {
    expect(dated([], '2026-01-01')).toEqual([]);
    expect(dated([], '2028-01-01').length).toBeGreaterThan(4);
  });
  it('用一般保養的項目名稱就能消除', () => {
    expect(dated([done('輪胎、電瓶、煞車、濾芯、冷氣', '2028-01-01')], '2028-01-01')).toEqual([]);
    expect(remind([done('冷卻液、減速箱油')], '2026-01-10', 10000, ev)).toEqual([]);
  });
});
