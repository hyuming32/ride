import { useState } from 'react';
import { displayFormats, unitPresets, type DisplayUnits } from '../core/displayUnits';
import { useDisplayUnits } from './displayUnits';
import { useLocale } from './locale';
import { Card, Field } from './shared';

const regions = { TW: '台灣預設', US: '美國預設', JP: '日本預設', EU: '歐洲公制預設' } as const;
const currencies = ['TWD', 'USD', 'EUR', 'JPY', 'GBP', 'CAD', 'AUD', 'HKD', 'SGD', 'KRW', 'CNY', 'CHF', 'THB', 'NZD'];

export function UnitSettings() {
  const { units, save } = useDisplayUnits();
  const { t, language } = useLocale();
  const [region, setRegion] = useState(units.region);
  const [economy, setEconomy] = useState(units.economy);
  const [pressure, setPressure] = useState(units.pressure);
  const [distance, setDistance] = useState(units.distance);
  const [volume, setVolume] = useState(units.volume);
  const [currency, setCurrency] = useState(units.currency);
  const [rate, setRate] = useState(units.currency === 'TWD' ? '' : String(units.rate));
  const [status, setStatus] = useState('');
  const actualRate = currency === 'TWD' ? 1 : Number(rate);
  const valid = Number.isFinite(actualRate) && actualRate > 0 && actualRate <= 1e6;
  const preview = displayFormats({ region, distance, volume, economy, pressure, currency, rate: actualRate }, language);

  function selectCurrency(code: string) {
    setCurrency(code);
    setRate(code === units.currency && code !== 'TWD' ? String(units.rate) : '');
    setStatus('');
  }

  return <Card>
    <form className="stack" onSubmit={event => {
      event.preventDefault();
      if (!valid) return;
      try {
        save({ region, distance, volume, economy, pressure, currency, rate: actualRate });
        setStatus('已儲存設定');
      } catch {
        setStatus('儲存失敗，請重試');
      }
    }}>
      <Field label="地區預設"><select value={region} onChange={e => {
        const next = unitPresets[e.target.value as DisplayUnits['region']];
        setRegion(next.region); setDistance(next.distance); setVolume(next.volume);
        setEconomy(next.economy); setPressure(next.pressure); selectCurrency(next.currency);
      }}>{Object.entries(regions).map(([code, label]) => <option key={code} value={code}>{t(label)}</option>)}</select></Field>
      <button type="button" onClick={() => {
        const next = unitPresets[region];
        setDistance(next.distance); setVolume(next.volume); setEconomy(next.economy);
        setPressure(next.pressure); selectCurrency(next.currency);
      }}>{t('套用地區預設值')}</button>
      <div className="pair">
        <Field label="距離"><select value={distance} onChange={e => { setDistance(e.target.value as DisplayUnits['distance']); setStatus(''); }}>
          <option value="km">km</option><option value="mi">mi</option>
        </select></Field>
        <Field label="油量"><select value={volume} onChange={e => { setVolume(e.target.value as DisplayUnits['volume']); setStatus(''); }}>
          <option value="L">L</option><option value="US gal">US gal</option>
        </select></Field>
      </div>
      <div className="pair">
        <Field label="油耗單位"><select value={economy} onChange={e => { setEconomy(e.target.value as DisplayUnits['economy']); setStatus(''); }}>
          {['km/L', 'L/100km', 'mpg (US)'].map(unit => <option key={unit}>{unit}</option>)}
        </select></Field>
        <Field label="胎壓單位"><select value={pressure} onChange={e => { setPressure(e.target.value as DisplayUnits['pressure']); setStatus(''); }}>
          {['psi', 'kPa', 'bar'].map(unit => <option key={unit}>{unit}</option>)}
        </select></Field>
      </div>
      <Field label="幣別"><select value={currency} onChange={e => selectCurrency(e.target.value)}>
        {currencies.map(code => <option key={code}>{code}</option>)}
      </select></Field>
      {currency !== 'TWD' && <>
        <Field label="換算匯率"><div className="between"><span>1 TWD =</span>
          <input type="number" inputMode="decimal" value={rate} step="any" required onChange={e => { setRate(e.target.value); setStatus(''); }} />
          <span>{currency}</span></div></Field>
        <small>{t('輸入正數匯率，所有金額以此匯率換算。')}</small>
      </>}
      {valid && <small>{t('顯示預覽')} · 100 km → {preview.road(100)} · NT$ 1,000 → {preview.money(1000)}</small>}
      <small>{t('設定適用於此瀏覽器。匯入與匯出維持原始格式。')}</small>
      <button type="submit" className="primary" disabled={!valid}>{t('儲存設定')}</button>
      {status && <small role="status">{t(status)}</small>}
    </form>
  </Card>;
}
