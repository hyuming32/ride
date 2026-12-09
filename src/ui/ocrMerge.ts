import type { ParsedReading } from '../ocr/parse';

type OcrField = 'at' | 'odometer' | 'amount' | 'liters' | 'unitPrice';
type FieldValues = Partial<Record<OcrField, string>>;
export type OcrForm = {
  values: FieldValues;
  edited: Partial<Record<OcrField, boolean>>;
  filled: Partial<Record<OcrField, boolean>>;
};

export function mergeOcr(form: OcrForm, reading: Pick<ParsedReading, OcrField>, fields: readonly OcrField[]): OcrForm {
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
