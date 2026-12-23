import type { Rule } from './maintenance';

interface Matcher {
  rule: RegExp;
  /** 做了這個項目，開始（或重新）計算這條規則的週期 */
  match: RegExp;
  except?: RegExp;
  /** 名稱較籠統的項目，只用來重算已經在追蹤的規則，不會因此多出提醒 */
  general?: RegExp;
}

const brakes = /[煞剎]車(?!油|燈)|來令|碟盤|卡鉗/;
const tireRepair = /補|胎壓|打氣|充氣|平衡|定位/;

/** 一般保養紀錄只有項目名稱，用名稱對應到保養週期；沒有固定週期的項目（例如燈泡）不列。 */
const matchers: Matcher[] = [
  { rule: /^oil_filter_/, match: /機油(?:[芯心]|濾(?!網))/ },
  { rule: /^oil_strainer_/, match: /機油濾網/ },
  { rule: /^air_filter_replace_/, match: /空氣濾|^濾[芯心網](?:更換)?$/ },
  { rule: /^fuel_filter_replace_/, match: /[汽燃]油濾/ },
  { rule: /^spark_plug_replace_/, match: /火星塞/ },
  { rule: /^coolant_replace_/, match: /冷卻液|水箱水|水箱精/ },
  { rule: /^transmission_fluid_replace_/, match: /變速箱油/ },
  { rule: /^gear_oil_replace_/, match: /齒輪油/ },
  { rule: /^cabin_air_filter_replace_/, match: /冷氣|空調/, except: /冷媒|壓縮機|蒸發器|冷凝器|鼓風|修|漏/, general: /^濾[芯心網](?:更換)?$/ },
  { rule: /^cabin_air_filter_inspect_/, match: /(?:冷氣|空調)濾.*檢查/, general: /冷氣|空調|^濾[芯心網](?:更換)?$/ },
  { rule: /^ac_refrigerant_inspect_/, match: /冷媒|壓縮機|(?:冷氣|空調)檢查/ },
  { rule: /^ac_evaporator_clean_/, match: /蒸發器|冷凝器/ },
  { rule: /^brake_pads_inspect_/, match: brakes },
  { rule: /^brake_pads_replace_/, match: /來令|[煞剎]車[片皮]/ },
  { rule: /^brake_fluid_replace_/, match: /[煞剎]車油(?!管)/, general: brakes },
  { rule: /^ev_caliper$/, match: /卡鉗/, general: brakes },
  { rule: /^tires_replace_/, match: /輪胎|換胎/, except: /調胎|換位|對調/ },
  { rule: /^tire_rotation_/, match: /輪胎|換胎|調胎|換位/ },
  { rule: /^battery_replace_/, match: /電瓶|蓄電池|12v/i },
  { rule: /^battery_inspect_/, match: /(?:電瓶|蓄電池|12v).*(?:檢查|檢測|測試)/i, general: /電瓶|蓄電池|12v/i },
  { rule: /^wiper_blades_replace_/, match: /雨刷/, except: /雨刷[水精]/ },
  { rule: /^drive_chain_lubricate_/, match: /鏈條/, except: /調整|鬆緊/ },
  { rule: /^drive_chain_adjust_/, match: /鏈條.*(?:調整|鬆緊)/, general: /鏈條/ },
  { rule: /^ev_coolant$/, match: /冷卻液|水箱水|水箱精/ },
  { rule: /^ev_reduction$/, match: /減速箱|齒輪油/ },
];

/** 這筆一般保養的項目名稱是否做到這條規則：match 明確做到、general 只有籠統名稱 */
export function serviceMatch(title: string, rule: Pick<Rule, 'id' | 'action'>): 'match' | 'general' | undefined {
  const matcher = matchers.find(entry => entry.rule.test(rule.id));
  if (!matcher) return;
  const tires = /^tire/.test(rule.id);
  const pieces = title.split('、').map(piece => piece.trim()).filter(piece =>
    // 只檢查、沒有更換，不能重算更換週期
    !(rule.action === 'R' && /檢查|檢測|測試/.test(piece) && !/更換|換新/.test(piece)) &&
    !matcher.except?.test(piece) && !(tires && tireRepair.test(piece)));
  if (pieces.some(piece => matcher.match.test(piece))) return 'match';
  if (matcher.general && pieces.some(piece => matcher.general!.test(piece))) return 'general';
}
