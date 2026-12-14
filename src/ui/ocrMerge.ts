import type { ParsedReading } from '../ocr/parse';

type ParsedField = 'at' | 'odometer' | 'amount' | 'liters' | 'unitPrice';
type OcrField = ParsedField | 'dashEfficiency' | 'listPrice';
type OcrReading = Pick<ParsedReading, ParsedField>;
type FieldValues = Partial<Record<OcrField, string>>;
export type OcrForm = {
  values: FieldValues;
  edited: Partial<Record<OcrField, boolean>>;
  filled: Partial<Record<OcrField, boolean>>;
};

type PhotoSource = 'pump' | 'receipt' | 'odometer';
export type PhotoSlot = PhotoSource | `${PhotoSource}:${string}` | `stored:${string}`;
export function photoSource(slot: PhotoSlot) {
  if (slot.startsWith('stored:')) return undefined;
  return slot.split(':', 1)[0] as PhotoSource;
}
type ParsedCaptures = Partial<Record<PhotoSlot, { parsed?: Pick<ParsedReading, ParsedField> }>>;

const fuelSources: Record<ParsedField, readonly PhotoSource[]> = {
  amount: ['receipt'],
  at: ['receipt'],
  odometer: ['odometer'],
  liters: ['pump', 'receipt'],
  unitPrice: ['receipt', 'pump'],
};

export function firstParsed<K extends ParsedField>(captures: ParsedCaptures, field: K, kind: 'fuel' | 'charge') {
  const slots = Object.keys(captures) as PhotoSlot[];
  const sources: readonly PhotoSource[] = kind === 'fuel' ? fuelSources[field] : field === 'odometer' ? ['odometer', 'receipt', 'pump'] :
    field === 'at' || field === 'amount' ? ['receipt', 'pump', 'odometer'] : ['pump', 'receipt', 'odometer'];
  const typed = sources.flatMap(source => [source, ...slots.filter(slot => slot !== source && photoSource(slot) === source)]);
  const legacy = kind === 'charge' && field !== 'amount' ? slots.filter(slot => !photoSource(slot)) : [];
  return [...typed, ...legacy].map(slot => captures[slot]?.parsed?.[field]).find(value => value !== undefined);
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
