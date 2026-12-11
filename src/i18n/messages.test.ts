import { describe, expect, it } from 'vitest';
import { resolveLocale } from './locales';
import { createTranslator, type Dictionaries } from './messages';

describe('locale selection and translations', () => {
  it('prefers the explicit choice and supports system variants', () => {
    expect(resolveLocale('ja-JP', ['en-US'])).toBe('ja-JP');
    expect(resolveLocale('system', ['bogus_locale', 'fr-FR', 'en-GB', 'ja'])).toBe('en-US');
    expect(resolveLocale('system', ['ja-JP-u-ca-japanese'])).toBe('ja-JP');
    expect(resolveLocale('system', ['zh-Hant-TW'])).toBe('zh-TW');
    expect(resolveLocale('system', ['fr-FR'])).toBe('zh-TW');
  });

  it('interpolates named parameters in each locale', () => {
    expect(createTranslator('zh-TW')('energy.history.savedCount', { count: 3 })).toBe('已儲存 3 筆補給紀錄');
    expect(createTranslator('en-US')('energy.fuel.unitPrice', { currency: 'USD', unit: 'US gal' })).toBe('Unit price (USD/US gal)');
    expect(createTranslator('ja-JP')('energy.history.savedCount', { count: 0 })).toBe('給油・充電記録を 0 件保存しました');
  });

  it('uses English when a local entry is absent, then falls back to Traditional Chinese', () => {
    const catalogs: Dictionaries = {
      'zh-TW': {
        'common.cancel': '取消', 'common.save': '儲存',
        'settings.language.label': '語系', 'settings.language.system': '跟隨系統',
        'settings.units.distance': '距離', 'settings.units.fuelVolume': '油量', 'settings.units.fuelEconomy': '油耗',
        'settings.currency.original': '顯示原幣別', 'settings.currency.reference': '顯示換算金額',
        'energy.fuel.unitPrice': '單價（{currency}/{unit}）', 'energy.history.savedCount': '已儲存 {count} 筆補給紀錄',
        'cost.reference.atRate': '約 {amount}（匯率日期 {date}）',
      },
      'en-US': { 'common.save': 'Save' },
      'ja-JP': {},
    };
    expect(createTranslator('ja-JP', catalogs)('common.save')).toBe('Save');
    expect(createTranslator('ja-JP', catalogs)('common.cancel')).toBe('取消');
    expect(createTranslator('en-US', catalogs)('energy.history.savedCount', { count: 2 })).toBe('已儲存 2 筆補給紀錄');
  });
});
