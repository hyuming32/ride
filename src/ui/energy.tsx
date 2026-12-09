import { useRef, useState } from 'react';
import { Link, Route, Routes, useNavigate, useSearchParams } from 'react-router-dom';
import { Geolocation } from '@capacitor/geolocation';
import { chronological, energyStats, homeChargeKwh, mileageWarning } from '../core/energy';
import { fromInput, localInput, recordTime, today } from '../core/time';
import { chargeModes, type Bundle, type EnergyLog, type OcrSample } from '../data/model';
import { photoRow, type ImageData } from '../data/photos';
import { newRow, repo } from '../data/repo';
import { ocr, type OcrResult } from '../ocr/engine';
import { checkFuelTotal, parseReading, type ParsedReading } from '../ocr/parse';
import { mileageRecords, useRide } from './context';
import { Card, Field, Form, money, num, number, Page, PhotoPick, Segments, Select, showAt, StoredImage, Text, Toggle, fuels, value } from './shared';

const sources = { odometer: '儀表板', pump: '加油機', receipt: '單據' } as const;
type Source = keyof typeof sources;
type Capture = { image: ImageData; result?: OcrResult; parsed?: ParsedReading; busy: boolean };
type Captures = Partial<Record<Source, Capture>>;

export function EnergyRoutes() {
  const { root, vehicle } = useRide();
  const [captures, setCaptures] = useState<Captures>({});
  const runs = useRef<Partial<Record<Source, ImageData>>>({});
  const latest = useRef(captures);
  latest.current = captures;

  function pick(source: Source, image: ImageData) {
    runs.current[source] = image;
    setCaptures(current => ({ ...current, [source]: { image, busy: true } }));
    void ocr.recognize(image.blob).then(result => {
      if (runs.current[source] === image) {
        setCaptures(current => ({ ...current, [source]: { image, result, parsed: parseReading(result.text), busy: false } }));
      }
    }).catch(() => {
      if (runs.current[source] === image) setCaptures(current => ({ ...current, [source]: { image, busy: false, parsed: parseReading('') } }));
    });
  }
  function clear() {
    runs.current = {};
    setCaptures({});
  }
  return <Routes>
    <Route index element={<Page title={vehicle.powertrain === 'ev' ? '充電紀錄' : '能源補給'} back={root}>
      {vehicle.powertrain !== 'gas' && <div className="pair">
        <Link className="button" to="confirm?mode=home" onClick={clear}>家用充電</Link>
        <Link className="button" to="confirm?mode=swap" onClick={clear}>換電月租</Link>
      </div>}
      {(Object.keys(sources) as Source[]).filter(source => source !== 'pump' || vehicle.powertrain !== 'ev').map(source => <Card key={source}>
        <h2>{sources[source]}</h2>
        <PhotoPick compact onPick={image => pick(source, image)} blob={captures[source]?.image.blob} />
        {captures[source] && <small role="status">{captures[source]?.busy ? '辨識中，可以先確認或手動輸入。' :
          captures[source]?.parsed?.confidence ? '已辨識，可在確認頁修改。' : '請手動確認這張照片的欄位。'}</small>}
      </Card>)}
      {Object.keys(captures).length > 0 && <Link className="button primary" to="confirm">下一步：確認資料</Link>}
      <Link className="button primary" to="confirm?manual=1" onClick={clear}>手動輸入</Link>
      <Link className="button" to="history">紀錄與統計 ›</Link>
    </Page>} />
    <Route path="confirm" element={<Confirm captures={captures} settled={() => latest.current} clear={clear} />} />
    <Route path="history" element={<History />} />
  </Routes>;
}

function firstParsed(captures: Captures, field: 'odometer' | 'liters' | 'amount' | 'at' | 'unitPrice') {
  const priority: Source[] = field === 'odometer' ? ['odometer', 'receipt', 'pump'] :
    field === 'amount' || field === 'at' ? ['receipt', 'pump', 'odometer'] : ['pump', 'receipt', 'odometer'];
  return priority.map(source => captures[source]?.parsed?.[field]).find(item => item !== undefined);
}

function Confirm({ captures, settled, clear }: { captures: Captures; settled: () => Captures; clear: () => void }) {
  const { vehicle, root, odometer, settings, data } = useRide();
  const [search] = useSearchParams();
  const quick = search.get('mode');
  const isManual = search.has('manual');
  const [chargeMode, setChargeMode] = useState<keyof typeof chargeModes>(quick === 'home' || quick === 'swap' ? quick : 'dc');
  const [kind, setKind] = useState<EnergyLog['kind']>(quick || vehicle.powertrain === 'ev' ? 'charge' : 'fuel');
  const [gps, setGps] = useState<EnergyLog['gps']>();
  const [location, setLocation] = useState('');
  const [amount, setAmount] = useState<string>();
  const [inputs, setInputs] = useState<Partial<Record<'at' | 'odometer' | 'liters' | 'unitPrice', string>>>({});
  const navigate = useNavigate();
  const sourceData = isManual || quick ? {} : captures;
  const recognizedAmount = firstParsed(sourceData, 'amount');
  const recognizedPrice = firstParsed(sourceData, 'unitPrice');
  const previousPrice = chronological(data.energy_logs.filter(row => row.kind === 'fuel' && row.fuel === (vehicle.defaultFuel || '95')))
    .map(row => row.unitPrice).filter((price): price is number => price !== undefined && price > 0).at(-1);
  const warnings = [...new Set(Object.values(sourceData).flatMap(item => item.parsed?.warnings ?? []))];
  if (kind === 'fuel' && typeof recognizedPrice === 'number' && previousPrice && Math.abs(recognizedPrice - previousPrice) / previousPrice > 0.2) {
    warnings.push('辨識單價與上次同油品的紀錄相差超過 20%，請確認單價。');
  }
  const amountValue = amount ?? (recognizedAmount !== undefined ? String(recognizedAmount) :
    kind === 'charge' && chargeMode === 'swap' ? String(settings.monthlySwapAmount ?? '') : '');
  const edit = (name: 'at' | 'odometer' | 'liters' | 'unitPrice', fallback: string, type = 'number', required = false) =>
    <input name={name} type={type} required={required} min={type === 'number' ? 0 : undefined}
      step={type === 'number' ? 'any' : undefined}
      value={inputs[name] ?? fallback} onChange={event => setInputs({ ...inputs, [name]: event.target.value })} />;

  async function locate() {
    setLocation('定位中…');
    try {
      const { coords } = await Geolocation.getCurrentPosition({ timeout: 8000 });
      setGps({ lat: coords.latitude, lng: coords.longitude });
      setLocation('已加入定位');
    } catch { setLocation('無法定位，可直接填寫地點。'); }
  }
  async function save(form: FormData) {
    const at = fromInput(value(form, 'at'));
    const km = number(form, 'odometer') ?? odometer;
    const previous = mileageRecords(data, vehicle).filter(row => recordTime(row.at) <= recordTime(at)).at(-1);
    const warning = mileageWarning({ at, odometer: km }, previous, vehicle.type);
    const liters = number(form, 'liters');
    const unitPrice = number(form, 'unitPrice');
    const before = number(form, 'before');
    const after = number(form, 'after');
    if (kind === 'charge' && before !== undefined && after !== undefined && after < before) throw new Error('充電後電量須大於或等於充電前電量');
    const kwh = kind === 'charge' && chargeMode !== 'swap'
      ? homeChargeKwh(number(form, 'kwh'), before, after, vehicle.batteryKwh) : undefined;
    const paid = number(form, 'amount') ?? (kind === 'charge' && chargeMode === 'home' && kwh !== undefined && settings.homeRate !== undefined
      ? Math.round(kwh * settings.homeRate * 100) / 100 : undefined);
    if (paid === undefined) throw new Error('請填寫總金額');
    if (kind === 'fuel' && (!liters || liters <= 0)) throw new Error('請填寫大於零的公升數');
    const checks = [warning];
    if (liters && unitPrice !== undefined && !checkFuelTotal(liters, unitPrice, paid)) checks.push('單價 × 公升與金額不一致，可能有折扣。');
    const messages = checks.filter(Boolean);
    if (messages.length && !window.confirm(messages.join('\n') + '\n仍要儲存這筆紀錄？')) return;

    const attached = Object.entries(isManual || quick ? {} : settled()) as [Source, Capture][];
    const photos = attached.map(([, capture]) => photoRow(vehicle.id, capture.image.blob));
    const saved: EnergyLog = {
      ...newRow(vehicle.id), at, odometer: km, amount: paid, place: value(form, 'place'), gps,
      note: value(form, 'note'), kind, photoPath: photos[0]?.path, photoPaths: photos.map(photo => photo.path),
      ...(kind === 'fuel' ? { fuel: value(form, 'fuel'), liters, unitPrice, full: form.has('full') } :
        { chargeMode, kwh, socBefore: before, socAfter: after }),
    };
    const bundle: Bundle = { energy_logs: [saved], photos, ocr_samples: [] };
    if (settings.learning) {
      const corrected = { at, odometer: km, amount: paid, liters, unitPrice };
      for (const [source, capture] of attached) {
        if (!capture.result || !capture.parsed) continue;
        const samplePhoto = photoRow(vehicle.id, capture.image.blob, true);
        const sample: OcrSample = {
          ...newRow(vehicle.id), photoPath: samplePhoto.path, source, engine: capture.result.engine,
          width: capture.image.width, height: capture.image.height, blocks: capture.result.blocks,
          parsed: { ...capture.parsed }, corrected,
        };
        bundle.ocr_samples?.push(sample);
        photos.push(samplePhoto);
      }

    }
    await repo.save(bundle);
    clear();
    navigate(root + '/energy/history');
  }
  return <Page title="確認資料" back={root + '/energy'} sub="確認日期、里程與金額">
    {vehicle.powertrain === 'phev' && <Segments options={{ fuel: '這次是加油', charge: '這次是充電' }} current={kind} change={setKind} />}
    {Object.values(sourceData).some(item => item.busy) && <p role="status">照片辨識中，可先手動填寫。</p>}
    {warnings.map(warning => <p key={warning} className="warning">{warning}</p>)}
    <Form save={save}>
      <Card><h2>共用欄位</h2>
        <Field label="日期時間">{edit('at', String(firstParsed(sourceData, 'at') ?? localInput()).slice(0, 16), 'datetime-local', true)}</Field>
        <Field label="總里程（km）">{edit('odometer', String(firstParsed(sourceData, 'odometer') ?? odometer), 'number', true)}</Field>
        <Field label="總金額（元）"><input name="amount" type="number" min="0" step="any"
          value={amountValue} onChange={event => setAmount(event.target.value)} required={!(kind === 'charge' && chargeMode === 'home' && settings.homeRate !== undefined)} /></Field>
        <Text label="地點" name="place" />
        <button type="button" onClick={() => void locate()}>{gps ? '更新 GPS' : '加入 GPS'}</button>
        {location && <small role="status">{location}</small>}
        <Field label="備註"><textarea name="note" /></Field>
      </Card>
      {kind === 'fuel' ? <Card><h2>加油資料</h2>
        <Select label="油品種類" name="fuel" options={fuels} initial={vehicle.defaultFuel || '95'} />
        <Field label="公升數（L）">{edit('liters', String(firstParsed(sourceData, 'liters') ?? ''), 'number', true)}</Field>
        <Field label="單價（元／L）">{edit('unitPrice', String(recognizedPrice ?? ''))}</Field>
        <Toggle label="這次有加滿" name="full" />
      </Card> : <Card><h2>充電資料</h2>
        <Select label="充電方式" name="chargeMode" options={chargeModes} current={chargeMode} onChange={setChargeMode} />
        {chargeMode !== 'swap' && <>
          <Text label="度數（kWh）" name="kwh" type="number" />
          <div className="pair"><Text label="充電前（%）" name="before" type="number" max={100} /><Text label="充電後（%）" name="after" type="number" max={100} /></div>
        </>}
        {chargeMode === 'home' && settings.homeRate !== undefined && <small>金額留空時依 {settings.homeRate} 元／度計算；有電池容量時，也可用電量差估算度數。</small>}
      </Card>}
    </Form>
  </Page>;
}

function History() {
  const { vehicle, root, data } = useRide();
  const [filter, setFilter] = useState<'energy' | 'service' | 'all'>('energy');
  const logs = data.energy_logs.filter(log => !vehicle.meterResetAt || log.at >= vehicle.meterResetAt);
  const stats = energyStats(logs);
  const month = today().slice(0, 7);
  const monthCost = data.energy_logs.filter(row => row.at.startsWith(month)).reduce((sum, row) => sum + row.amount, 0);
  const rows = chronological([
    ...(filter !== 'service' ? data.energy_logs : []), ...(filter !== 'energy' ? [...data.services, ...data.adv_checks] : []),
  ]).reverse();
  return <Page title="紀錄與統計" back={root + '/energy'}>
    <Card className="energy-tone"><small>本月能源花費</small><strong className="big">{money(monthCost)}</strong>
      {vehicle.powertrain === 'phev' && <p>每公里綜合能源花費　<strong>{num(stats.perKm, 2)} 元/km</strong></p>}
      <div className="pair">
        {vehicle.powertrain !== 'ev' && <div><small>平均油耗{vehicle.powertrain === 'phev' ? '（參考）' : ''}</small><strong>{num(stats.kmPerLiter, 2)} km/L</strong></div>}
        {vehicle.powertrain !== 'gas' && <div><small>平均電耗{vehicle.powertrain === 'phev' ? '（參考）' : ''}</small><strong>{num(stats.kmPerKwh, 2)} km/kWh</strong></div>}
        {vehicle.powertrain !== 'phev' && <div><small>每公里花費</small><strong>{num(stats.perKm, 2)} 元</strong></div>}
      </div>
    </Card>
    <Segments options={{ energy: '能源', service: '保養', all: '全部' }} current={filter} change={setFilter} />
    {!rows.length && <Card>尚無紀錄</Card>}
    {rows.map(row => <Card key={row.id}>
      <div className="between"><strong>{showAt(row.at)}</strong><strong>{money(row.amount)}</strong></div>
      <span>{'kind' in row ? row.kind === 'fuel' ? [row.place, fuels[row.fuel as keyof typeof fuels], row.full ? '加滿' : '未加滿'].filter(Boolean).join('・') : chargeModes[row.chargeMode ?? 'ac'] : row.title}</span>
      <small>{num(row.odometer, 0)} km{'liters' in row && row.liters ? '・' + num(row.liters, 2) + ' L' : ''}{'kwh' in row && row.kwh ? '・' + num(row.kwh, 2) + ' kWh' : ''}</small>
      {row.note && <p>{row.note}</p>}
      {'kind' in row && (row.photoPaths ?? (row.photoPath ? [row.photoPath] : [])).map(path =>
        <StoredImage key={path} blob={data.photos.find(photo => photo.path === path)?.blob} alt="補給照片" />)}
      {'kind' in row && <button type="button" onClick={() => {
        if (window.confirm('刪除這筆能源補給紀錄？')) void repo.remove('energy_logs', row.id).catch(() => window.alert('刪除失敗，請重試'));
      }}>刪除紀錄</button>}
    </Card>)}
  </Page>;
}
