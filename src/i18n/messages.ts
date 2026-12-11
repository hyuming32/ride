import type { Locale } from './locales';

const zhTW = {
  'common.cancel': '取消',
  'common.save': '儲存',
  'settings.language.label': '語系',
  'settings.language.system': '跟隨系統',
  'settings.units.distance': '距離',
  'settings.units.fuelVolume': '油量',
  'settings.units.fuelEconomy': '油耗',
  'settings.currency.original': '顯示原幣別',
  'settings.currency.reference': '顯示換算金額',
  'energy.fuel.unitPrice': '單價（{currency}/{unit}）',
  'energy.history.savedCount': '已儲存 {count} 筆補給紀錄',
  'cost.reference.atRate': '約 {amount}（匯率日期 {date}）',
} as const;

export type MessageKey = keyof typeof zhTW;

type Placeholder<Text extends string> = Text extends `${string}{${infer Name}}${infer Tail}`
  ? Name | Placeholder<Tail>
  : never;
type Names<Key extends MessageKey> = Placeholder<(typeof zhTW)[Key]>;
type Params<Key extends MessageKey> = Record<Names<Key>, string | number>;

type Dictionary = Partial<Record<MessageKey, string>>;

const enUS = {
  'common.cancel': 'Cancel',
  'common.save': 'Save',
  'settings.language.label': 'Language',
  'settings.language.system': 'Follow system',
  'settings.units.distance': 'Distance',
  'settings.units.fuelVolume': 'Fuel volume',
  'settings.units.fuelEconomy': 'Fuel economy',
  'settings.currency.original': 'Show original currency',
  'settings.currency.reference': 'Show converted amount',
  'energy.fuel.unitPrice': 'Unit price ({currency}/{unit})',
  'energy.history.savedCount': 'Fuel and charging records saved: {count}',
  'cost.reference.atRate': 'Approx. {amount} (rate dated {date})',
} satisfies Dictionary;

const jaJP = {
  'common.cancel': 'キャンセル',
  'common.save': '保存',
  'settings.language.label': '言語',
  'settings.language.system': 'システム設定に従う',
  'settings.units.distance': '距離',
  'settings.units.fuelVolume': '給油量',
  'settings.units.fuelEconomy': '燃費',
  'settings.currency.original': '支払い時の通貨で表示',
  'settings.currency.reference': '換算額を表示',
  'energy.fuel.unitPrice': '単価（{currency}/{unit}）',
  'energy.history.savedCount': '給油・充電記録を {count} 件保存しました',
  'cost.reference.atRate': '約 {amount}（{date} 時点の為替レート）',
} satisfies Dictionary;

export type Dictionaries = Record<Locale, Dictionary> & { 'zh-TW': Record<MessageKey, string> };
const dictionaries: Dictionaries = { 'zh-TW': zhTW, 'en-US': enUS, 'ja-JP': jaJP };

export function createTranslator(locale: Locale, catalogs: Dictionaries = dictionaries) {
  return <Key extends MessageKey>(key: Key, ...args: Names<Key> extends never ? [] : [Params<Key>]): string => {
    const message = catalogs[locale][key] ?? catalogs['en-US'][key] ?? catalogs['zh-TW'][key];
    const values: Readonly<Record<string, string | number>> | undefined = args[0];
    return message.replace(/\{(\w+)\}/g, (placeholder, name: string) =>
      values && Object.hasOwn(values, name) ? String(values[name]) : placeholder);
  };
}
