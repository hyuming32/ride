export type VehicleType = 'car' | 'moto';
export type Powertrain = 'gas' | 'ev' | 'phev';
export type KeyValue = { key: string; value: string };

export interface Row {
  id: string;
  vehicleId: string;
  createdAt: string;
  updatedAt: string;
  deletedAt: string | null;
  recordedBy?: string;
  deviceId?: string;
  syncState?: 'dirty' | 'synced';
  lastSyncedAt?: string;
}
export interface Vehicle extends Row {
  name: string;
  plate: string;
  type: VehicleType;
  powertrain: Powertrain;
  odometer: number;
  displacementCc?: number;
  manufactureMonth?: string;
  firstRegisteredOn?: string;
  purchasedOn?: string;
  defaultFuel?: string;
  photoPath?: string;
  specs: KeyValue[];
  tankLiters?: number;
  batteryKwh?: number;
  horsepower?: number;
  weightKg?: number;
  warrantyEndsOn?: string;
  warrantyEndsKm?: number;
  batteryWarrantyEndsOn?: string;
  batteryWarrantyEndsKm?: number;
  recallNote?: string;
  meterResetAt?: string;
  meterResetKm?: number;
  purchasePrice?: number;
  purchaseCondition?: 'new' | 'used';
  valuations?: Valuation[];
}
export const valuationSources = { insurance: '保險重置價值扣除折舊', market: '自查中古車價' } as const;
export interface Valuation {
  id: string;
  at: string;
  amount: number;
  source: keyof typeof valuationSources;
  note?: string;
}
export const chargeModes = { dc: '快充', ac: '慢充', home: '家用充電', swap: '換電月租' } as const;
export interface EnergyLog extends Row {
  at: string;
  odometer: number;
  odometerMissing?: boolean;
  amount: number;
  amountMissing?: boolean;
  place: string;
  gps?: { lat: number; lng: number };
  note: string;
  kind: 'fuel' | 'charge';
  photoPath?: string;
  photoPaths?: string[];
  fuel?: string;
  liters?: number;
  unitPrice?: number;
  listPrice?: number;
  pumpAmount?: number;
  dashEfficiency?: number;
  full?: boolean;
  chargeMode?: keyof typeof chargeModes;
  kwh?: number;
  socBefore?: number;
  socAfter?: number;
}
export interface Service extends Row {
  at: string;
  odometer: number;
  title: string;
  amount: number;
  shop: string;
  note: string;
  photoPath?: string;
  photoPaths?: string[];
  preTrip?: boolean;
}
export const actions = { none: '未施作', inspect: '檢查', replace: '更換', adjust: '調整', clean: '清潔', lube: '潤滑' } as const;
export interface CheckItem extends Row {
  checkId: string;
  ruleId?: string;
  system: string;
  item: string;
  action: keyof typeof actions;
  note: string;
  metrics: KeyValue[];
}
export interface Check extends Service {}
export interface Note extends Row {
  title: string;
  at: string;
  odometer: number;
  resolved: boolean;
  note?: string;
}
export const entryTypes = { symptom: '車況', mechanic: '技師說', plan: '計畫', other: '其他' } as const;
export interface NoteEntry extends Row {
  noteId: string;
  kind: keyof typeof entryTypes;
  content: string;
  at: string;
  photoPath?: string;
  photoPaths?: string[];
  serviceId?: string;
  endAt?: string;
  amount?: number;
  /** 金額是否計入養車成本 */
  inCost?: boolean;
  /** 是否列在保養報告 */
  inReport?: boolean;
}
export const dueTypes = {
  license: '牌照稅', road: '公路使用養護安全管理費', insurance: '強制險', voluntary: '任意車險',
  inspection: '定期驗車', emission: '排氣檢驗', other: '其他',
} as const;
export interface Coverage {
  item: string;
  limit?: string;
  deductible?: string;
  premium?: number;
  note?: string;
}
export const coveragePresets = [
  { item: '第三人責任險－傷害', hint: '每人 300 萬／每一事故 600 萬' },
  { item: '第三人責任險－財損', hint: '每一事故 50 萬' },
  { item: '超額責任險', hint: '1,000 萬' },
  { item: '乘客體傷責任險', hint: '' },
  { item: '駕駛人傷害險', hint: '' },
  { item: '車體損失險（甲式）', hint: '' },
  { item: '車體損失險（乙式）', hint: '' },
  { item: '車體損失險（丙式・車對車）', hint: '' },
  { item: '竊盜損失險', hint: '' },
  { item: '颱風洪水險', hint: '' },
  { item: '道路救援', hint: '' },
] as const;
export interface Due extends Row {
  kind: keyof typeof dueTypes;
  amount?: number;
  dueOn: string;
  paidOn?: string;
  insurer?: string;
  policyNo?: string;
  startsOn?: string;
  coverages?: Coverage[];
  note?: string;
  months?: number;
  startMonth?: string;
  seriesId?: string;
  estimated?: boolean;
}

export interface DueSeries {
  id: string;
  kind: Due['kind'];
  amount: number;
  monthDay: string;
  fromYear: number;
  months?: number;
  note?: string;
  untilYear?: number;
}

export const expenseTypes = {
  monthlyParking: '月租車位', loanInterest: '車貸利息', parking: '臨停', etc: 'ETC', fine: '罰單', other: '自訂項目',
} as const;
export interface Expense extends Row {
  kind: keyof typeof expenseTypes;
  amount: number;
  at: string;
  note: string;
  /** Name of a custom item, e.g. 全景系統. */
  title?: string;
  /** Payment period in months (1–120); the amount is spread evenly over it. */
  months?: number;
  /** First month (YYYY-MM) the amount is spread to; defaults to the month of `at`. */
  startMonth?: string;
}
/** 自訂提醒是全部車輛共用的，vehicleId 固定為 SHARED */
export const SHARED = 'shared';
export interface Reminder extends Row {
  title: string;
  on: string;
  leadDays: number;
  note: string;
  yearly: boolean;
  doneThrough?: string;
}
export interface OcrBlock {
  text: string;
  box?: { x: number; y: number; width: number; height: number };
  confidence?: number;
}
export interface OcrSample extends Row {
  photoPath: string;
  source: 'pump' | 'receipt' | 'odometer';
  engine: string;
  width: number;
  height: number;
  blocks: OcrBlock[];
  parsed: Record<string, unknown>;
  corrected: Record<string, unknown>;
}
export const defaultColors = { energy: '#FEF3C7', maintenance: '#DCFCE7', dues: '#EFE3D3', cost: '#DBEAFE', calendar: '#E5E7EB' };
export interface Settings extends Row {
  dueSeries?: DueSeries[];
  advanced: boolean;
  colors: typeof defaultColors;
  palette: string[];
  include: Partial<Record<keyof typeof expenseTypes, boolean>>;
  learning: boolean;
  reminders: boolean;
  reminderDays: number[];
  oilKm?: number;
  homeRate?: number;
  monthlySwapAmount?: number;
  monthlySwapDay?: number;
  customChecks?: { system: string; item: string }[];
}
export interface Photo extends Row {
  path: string;
  blob: Blob;
}
export interface Tables {
  vehicles: Vehicle;
  energy_logs: EnergyLog;
  services: Service;
  adv_checks: Check;
  adv_items: CheckItem;
  notes: Note;
  note_entries: NoteEntry;
  dues: Due;
  expenses: Expense;
  reminders: Reminder;
  ocr_samples: OcrSample;
  settings: Settings;
  photos: Photo;
}
export type TableName = keyof Tables;
export type Bundle = { [K in TableName]?: Tables[K][] };
