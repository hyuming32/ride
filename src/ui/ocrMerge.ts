import type { ParsedReading } from '../ocr/parse';

type OcrField = 'at' | 'odometer' | 'amount' | 'liters' | 'unitPrice' | 'pumpAmount' | 'dashEfficiency';
type OcrReading = Pick<ParsedReading, Exclude<OcrField, 'pumpAmount' | 'dashEfficiency'>> & { pumpAmount?: number };
type FieldValues = Partial<Record<OcrField, string>>;
export type OcrForm = {
  values: FieldValues;
  edited: Partial<Record<OcrField, boolean>>;
  filled: Partial<Record<OcrField, boolean>>;
};

type PhotoSource = 'pump' | 'receipt' | 'odometer';
type ParsedField = Exclude<OcrField, 'pumpAmount' | 'dashEfficiency'>;
type ParsedCaptures = Partial<Record<PhotoSource | `stored:${string}`, { parsed?: Pick<ParsedReading, ParsedField> }>>;

const fuelSources: Record<ParsedField, readonly PhotoSource[]> = {
  amount: ['receipt'],
  at: ['receipt'],
  odometer: ['odometer'],
  liters: ['pump', 'receipt'],
  unitPrice: ['pump', 'receipt'],
};

export function firstParsed<K extends ParsedField>(captures: ParsedCaptures, field: K, kind: 'fuel' | 'charge') {
  if (kind === 'fuel') {
    return fuelSources[field].map(source => captures[source]?.parsed?.[field]).find(value => value !== undefined);
  }
  const sources: PhotoSource[] = field === 'odometer' ? ['odometer', 'receipt', 'pump'] :
    field === 'at' || field === 'amount' ? ['receipt', 'pump', 'odometer'] : ['pump', 'receipt', 'odometer'];
  const legacy = field === 'amount' ? [] :
    (Object.keys(captures) as (PhotoSource | `stored:${string}`)[]).filter(source => source.startsWith('stored:'));
  return [...sources, ...legacy].map(source => captures[source]?.parsed?.[field]).find(value => value !== undefined);
}

export function mergeOcr(form: OcrForm, reading: OcrReading, fields: readonly (keyof OcrReading)[]): OcrForm {
  const values = { ...form.values };
  const filled = { ...form.filled };
  for (const field of fields) {
    if (form.edited[field]) continue;
    const value = reading[field];
    if (value !== undefined) {
      values[field] = field === 'at' ? String(value).slice(0, 16) : String(value);
      filled[field] = true;
    } else if (filled[field]) {
      delete values[field];
      delete filled[field];
    }
  }
  return { ...form, values, filled };
}

export function editOcrField(form: OcrForm, field: OcrField, value: string): OcrForm {
  return {
    values: { ...form.values, [field]: value },
    edited: { ...form.edited, [field]: true },
    filled: { ...form.filled, [field]: false },
  };
}
