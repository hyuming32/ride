import { useState } from 'react';
import type { Measure } from '../core/displayUnits';
import { useDisplayUnits } from './displayUnits';
import { useLocale } from './locale';

export function MeasureInput({ name, measure, label, value, initial, required, onChange }: {
  name: string; measure: Measure; label: string; value?: string | number; initial?: string | number;
  required?: boolean; onChange?: (canonical: string) => void;
}) {
  const { measures } = useDisplayUnits();
  const { t } = useLocale();
  const format = measures[measure];
  const canonical = String(value ?? initial ?? '');
  const [edit, setEdit] = useState<{ source: string; shown: string }>();
  const shown = edit && (value === undefined || edit.source === canonical) ? edit.shown :
    canonical === '' ? '' : String(Number(format.show(Number(canonical)).toFixed(format.digits)));
  return <label className="field">
    <span>{t(label)} ({format.unit})</span>
    <input type="number" inputMode="decimal" min="0" step="any" required={required} value={shown} onChange={event => {
      const shown = event.target.value;
      const next = shown === '' ? '' : String(format.store(Number(shown)));
      setEdit({ source: next, shown });
      onChange?.(next);
    }} />
    <input name={name} type="hidden" value={value === undefined ? edit?.source ?? canonical : canonical} />
  </label>;
}
