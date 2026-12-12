import { useState } from 'react';
import { oilDistanceOptions } from '../core/displayUnits';
import { useDisplayUnits } from './displayUnits';
import { useLocale } from './locale';
import { MeasureInput } from './measureInput';

export function OilIntervalInput({ initial }: { initial?: number }) {
  const { t } = useLocale();
  const { units, road } = useDisplayUnits();
  const [distance, setDistance] = useState(initial?.toString() ?? '');
  return <div className="stack">
    <MeasureInput label="機油提醒里程" measure="distance" name="oilKm" value={distance} onChange={setDistance} />
    <small>{t('地區常用里程')}</small>
    <div className="wrap">{oilDistanceOptions(units.region).map(km =>
      <button type="button" key={km} onClick={() => setDistance(String(km))}>{road(km)}</button>
    )}</div>
    <small>{t('依車輛手冊選擇保養間隔')}</small>
  </div>;
}
