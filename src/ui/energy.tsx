import { useRef, useState, type PointerEvent } from 'react';
import { Link, Navigate, Route, Routes, useNavigate, useSearchParams } from 'react-router-dom';
import { Geolocation } from '@capacitor/geolocation';
import { chronological, energyStats, homeChargeKwh, mileageWarning } from '../core/energy';
import { fromInput, localInput, recordTime, today } from '../core/time';
import { chargeModes, type Bundle, type EnergyLog, type OcrSample } from '../data/model';
import { photoRow, type ImageData } from '../data/photos';
import { newRow, repo } from '../data/repo';
import { ocr, type OcrResult } from '../ocr/engine';
import { checkFuelTotal, parseReading, type ParsedReading } from '../ocr/parse';
import { mileageRecords, useRide } from './context';
import { Card, Field, Form, Icon, money, num, number, Page, PhotoPick, Segments, Select, showAt, StoredImage, Text, Toggle, fuels, useObjectUrl, value } from './shared';
import { editOcrField, mergeOcr, type OcrForm } from './ocrMerge';

const sources = { pump: '加油機', receipt: '單據', odometer: '儀表' } as const;
type Source = keyof typeof sources;
type Capture = { image: ImageData; result?: OcrResult; parsed?: ParsedReading };
type Captures = Partial<Record<Source, Capture>>;

export function EnergyRoutes() {
  const { vehicle, root } = useRide();
  const [search] = useSearchParams();
  return <Routes>
    <Route index element={<EnergyEntry key={vehicle.id + ':' + (search.get('mode') ?? '')} />} />
    <Route path="confirm" element={<Navigate replace to={root + '/energy' + (search.toString() ? '?' + search.toString() : '')} />} />
    <Route path="history" element={<History />} />
  </Routes>;
}

function PhotoTile({ source, capture, expanded, disabled, open, remove }: {
  source: Source; capture?: Capture; expanded: boolean; disabled: boolean; open: () => void; remove: () => void;
}) {
  const url = useObjectUrl(capture?.image.blob);
  const label = sources[source];
  return <div className="energy-photo-tile">
    <button type="button" className="energy-thumb" onClick={open} disabled={!capture && disabled}
      aria-label={capture ? label + '照片' : '加入' + label + '照片'} aria-pressed={capture ? expanded : undefined}>
      {url ? <img src={url} alt="" /> : <Icon name="camera" />}
      <span>{label}</span>
    </button>
    {capture && <button type="button" className="energy-photo-remove" aria-label={'移除' + label + '照片'}
      disabled={disabled} onClick={remove}><span aria-hidden="true">×</span></button>}
  </div>;
}

function PhotoViewer({ source, blob, close }: { source: Source; blob: Blob; close: () => void }) {
  const url = useObjectUrl(blob);
  const [zoom, setZoom] = useState(false);
  const drag = useRef<{ x: number; y: number; left: number; top: number }>();
  function startDrag(event: PointerEvent<HTMLDivElement>) {
    if (!zoom || event.pointerType !== 'mouse' || event.button !== 0) return;
    const view = event.currentTarget;
    view.setPointerCapture(event.pointerId);
    drag.current = { x: event.clientX, y: event.clientY, left: view.scrollLeft, top: view.scrollTop };
  }
  function moveDrag(event: PointerEvent<HTMLDivElement>) {
    if (!drag.current) return;
    event.currentTarget.scrollLeft = drag.current.left + drag.current.x - event.clientX;
    event.currentTarget.scrollTop = drag.current.top + drag.current.y - event.clientY;
  }
  return <section className="energy-viewer" aria-label={sources[source] + '照片預覽'}>
    <div className={'energy-viewer-image' + (zoom ? ' zoomed' : '')}
      onPointerDown={startDrag} onPointerMove={moveDrag} onLostPointerCapture={() => { drag.current = undefined; }}>
      {url && <img src={url} alt={sources[source]} draggable={false} />}
    </div>
    <div className="energy-viewer-actions">
      <button type="button" onClick={() => setZoom(!zoom)}>{zoom ? '原始大小' : '放大 2 倍'}</button>
      <button type="button" onClick={close}>收起</button>
    </div>
  </section>;
}

function firstParsed<K extends 'odometer' | 'liters' | 'amount' | 'at' | 'unitPrice'>(captures: Captures, field: K): ParsedReading[K] | undefined {
  const priority: Source[] = field === 'odometer' ? ['odometer', 'receipt', 'pump'] :
    field === 'amount' || field === 'at' ? ['receipt', 'pump', 'odometer'] : ['pump', 'receipt', 'odometer'];
  return priority.map(source => captures[source]?.parsed?.[field] as ParsedReading[K] | undefined).find(item => item !== undefined);
}

const commonOcrFields = ['at', 'odometer', 'amount'] as const;
const fuelOcrFields = [...commonOcrFields, 'liters', 'unitPrice'] as const;

function EnergyEntry() {
  const { vehicle, root, odometer, settings, data } = useRide();
  const [search] = useSearchParams();
  const mode = search.get('mode');
  const quick = mode === 'home' || mode === 'swap' ? mode : undefined;
  const [chargeMode, setChargeMode] = useState<keyof typeof chargeModes>(quick ?? 'dc');
  const [kind, setKind] = useState<EnergyLog['kind']>(quick || vehicle.powertrain === 'ev' ? 'charge' : 'fuel');
  const showPhotos = !quick && !search.has('manual') && (kind === 'fuel' || (chargeMode !== 'home' && chargeMode !== 'swap'));
  const [gps, setGps] = useState<EnergyLog['gps']>();
  const [location, setLocation] = useState('');
  const [fuel, setFuel] = useState<keyof typeof fuels>(() =>
    vehicle.defaultFuel && Object.hasOwn(fuels, vehicle.defaultFuel) ? vehicle.defaultFuel as keyof typeof fuels : '95');
  const [defaultAt] = useState(localInput);
  const [inputs, setInputs] = useState<OcrForm>({ values: {}, edited: {}, filled: {} });
  const [captures, setCaptures] = useState<Captures>({});
  const [expanded, setExpanded] = useState<Source>();
  const [picking, setPicking] = useState<{ source: Source }>();
  const picker = useRef<typeof picking>();
  const [progress, setProgress] = useState('');
  const [ocrMessage, setOcrMessage] = useState('');
  const navigate = useNavigate();
  const entry = root + '/energy';
  const visibleSources = (Object.keys(sources) as Source[]).filter(source => source !== 'pump' || vehicle.powertrain !== 'ev');
  const displayedPhoto = expanded ? captures[expanded] : undefined;

  function selectPhoto(source?: Source) {
    picker.current = source ? { source } : undefined;
    setPicking(picker.current);
  }

  function pick(selection: NonNullable<typeof picking>, image: ImageData) {
    if (picker.current !== selection) return;
    const { source } = selection;
    setCaptures(current => ({ ...current, [source]: { image } }));
    setOcrMessage('');
    selectPhoto();
  }

  function removePhoto(source: Source) {
    setCaptures(current => {
      const next = { ...current };
      delete next[source];
      return next;
    });
    if (expanded === source) setExpanded(undefined);
    setOcrMessage('');
  }

  async function recognize() {
    const selected = Object.entries(captures) as [Source, Capture][];
    if (progress || picking || !selected.length) return;
    const next: Captures = {};
    const unreadable: string[] = [];
    for (const [index, [source, capture]] of selected.entries()) {
      setProgress(`辨識中 ${index + 1}／${selected.length} 張（${sources[source]}）`);
      try {
        const result = await ocr.recognize(capture.image.blob);
        const parsed = parseReading(result.text);
        next[source] = { image: capture.image, result, parsed };
        if (!fuelOcrFields.some(field => parsed[field] !== undefined)) unreadable.push(sources[source]);
      } catch {
        next[source] = { image: capture.image };
        unreadable.push(sources[source]);
      }
    }
    const reading = {
      at: firstParsed(next, 'at'),
      odometer: firstParsed(next, 'odometer'),
      amount: firstParsed(next, 'amount'),
      liters: firstParsed(next, 'liters'),
      unitPrice: firstParsed(next, 'unitPrice'),
    };
    const fields = kind === 'fuel' || vehicle.powertrain === 'phev' ? fuelOcrFields : commonOcrFields;
    setCaptures(next);
    setInputs(current => mergeOcr(current, reading, fields));
    setOcrMessage(unreadable.length ? `${unreadable.join('、')}未辨識到資料，可手動輸入。` :
      fields.some(field => reading[field] !== undefined) ? '' : '未辨識到適用欄位，可手動輸入。');
    setProgress('');
  }

  const atValue = inputs.values.at ?? defaultAt;
  const kmValue = inputs.values.odometer ?? String(odometer);
  const amountValue = inputs.values.amount ??
    (kind === 'charge' && chargeMode === 'swap' ? String(settings.monthlySwapAmount ?? '') : '');
  const previousMileage = (at: string) =>
    mileageRecords(data, vehicle).filter(row => recordTime(row.at) <= recordTime(at)).at(-1);
  const at = atValue ? atValue + '+08:00' : '';
  const previous = at ? previousMileage(at) : undefined;
  const kmWarning = at && kmValue !== '' ? mileageWarning({ at, odometer: Number(kmValue) }, previous, vehicle.type) : undefined;
  const previousPrice = chronological(data.energy_logs.filter(row =>
    row.kind === 'fuel' && row.fuel === fuel && (!at || recordTime(row.at) <= recordTime(at))))
    .map(row => row.unitPrice).filter((price): price is number => price !== undefined && price > 0).at(-1);
  const litersValue = inputs.values.liters ?? '';
  const priceValue = inputs.values.unitPrice ?? '';
  const priceWarning = previousPrice && priceValue !== '' && Math.abs(Number(priceValue) - previousPrice) / previousPrice > 0.2;
  const totalWarning = litersValue !== '' && priceValue !== '' && amountValue !== '' &&
    !checkFuelTotal(Number(litersValue), Number(priceValue), Number(amountValue));
  const totalMessage = '單價 × 公升與金額不一致，可能有折扣。';
  const edit = (name: keyof OcrForm['values'], fieldValue: string, type = 'number', required = false) =>
    <>
      <input name={name} type={type} required={required} min={type === 'number' ? 0 : undefined}
        step={type === 'number' ? 'any' : undefined} value={fieldValue}
        className={inputs.filled[name] ? 'ocr-filled' : undefined}
        aria-describedby={inputs.filled[name] ? 'energy-ocr-' + name : undefined}
        onChange={event => {
          const next = event.target.value;
          setInputs(current => editOcrField(current, name, next));
        }} />
      {inputs.filled[name] && <small id={'energy-ocr-' + name}>辨識，請確認</small>}
    </>;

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
    const previous = previousMileage(at);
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
    if (liters && unitPrice !== undefined && !checkFuelTotal(liters, unitPrice, paid)) checks.push(totalMessage);
    const messages = checks.filter(Boolean);
    if (messages.length && !window.confirm(messages.join('\n') + '\n仍要儲存這筆紀錄？')) return;

    const attached = Object.entries(showPhotos ? captures : {}) as [Source, Capture][];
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
    navigate(root + '/energy/history');
  }
  return <Page title={vehicle.powertrain === 'ev' ? '充電紀錄' : '能源補給'} back={root}
    action={<Link to={entry + '/history'}>紀錄與統計 ›</Link>}>
    {showPhotos && <>
      <div className="energy-photo-row">
        {visibleSources.map(source => <PhotoTile key={source} source={source} capture={captures[source]}
          expanded={expanded === source} disabled={Boolean(progress)}
          open={() => captures[source] ? setExpanded(expanded === source ? undefined : source) : selectPhoto(source)}
          remove={() => removePhoto(source)} />)}
        <button type="button" className="energy-recognize" onClick={() => void recognize()}
          disabled={Boolean(progress || picking) || !Object.keys(captures).length}>辨識</button>
      </div>
      {expanded && displayedPhoto && <PhotoViewer key={expanded} source={expanded}
        blob={displayedPhoto.image.blob} close={() => setExpanded(undefined)} />}
      {picking && <Card>
        <div className="between"><h2>{sources[picking.source]}</h2><button type="button" onClick={() => selectPhoto()}>取消</button></div>
        <PhotoPick key={picking.source} compact onPick={image => pick(picking, image)} />
      </Card>}
      <div role="status" className="energy-ocr-status">{progress || ocrMessage}</div>
    </>}
    <nav className="segments" aria-label="補給輸入方式">
      <Link className="button" to={showPhotos ? entry + '?manual=1' : entry} onClick={() => {
        selectPhoto();
        if (!showPhotos && !quick && kind === 'charge' && (chargeMode === 'home' || chargeMode === 'swap')) setChargeMode('dc');
      }}>{showPhotos ? '手動輸入' : '照片輸入'}</Link>
      {vehicle.powertrain !== 'gas' && <>
        <Link className="button" to={entry + '?mode=home'} aria-current={quick === 'home' ? 'page' : undefined}>家用充電</Link>
        <Link className="button" to={entry + '?mode=swap'} aria-current={quick === 'swap' ? 'page' : undefined}>換電月租</Link>
      </>}
    </nav>
    {vehicle.powertrain === 'phev' && <Segments options={{ fuel: '這次是加油', charge: '這次是充電' }} current={kind} change={setKind} />}
    <Form save={save} disabled={showPhotos && Boolean(progress || picking)}>
      <Card><h2>共用欄位</h2>
        <Field label="日期時間">{edit('at', atValue, 'datetime-local', true)}</Field>
        <Field label="總里程（km）">
          {edit('odometer', kmValue, 'number', true)}
          {previous && <small>上次 {num(previous.odometer, 0)} km（{previous.at.slice(0, 10)}）</small>}
          {kmWarning && <small className="warning">{kmWarning}</small>}
        </Field>
        <Field label="總金額（元）">{edit('amount', amountValue, 'number',
          !(kind === 'charge' && chargeMode === 'home' && settings.homeRate !== undefined))}</Field>
        <Text label="地點" name="place" />
        <button type="button" onClick={() => void locate()}>{gps ? '更新 GPS' : '加入 GPS'}</button>
        {location && <small role="status">{location}</small>}
        <Field label="備註"><textarea name="note" /></Field>
      </Card>
      {kind === 'fuel' ? <Card><h2>加油資料</h2>
        <Select label="油品種類" name="fuel" options={fuels} current={fuel} onChange={setFuel} />
        <Field label="公升數（L）">{edit('liters', litersValue, 'number', true)}</Field>
        <Field label="單價（元／L）">
          {edit('unitPrice', priceValue)}
          {priceWarning && <small className="warning">單價與上次同油品的紀錄相差超過 20%，請確認單價。</small>}
          {totalWarning && <small className="warning">{totalMessage}</small>}
        </Field>
        <Toggle label="這次有加滿" name="full" />
      </Card> : <Card><h2>充電資料</h2>
        <Select label="充電方式" name="chargeMode" options={chargeModes} current={chargeMode} onChange={mode => {
          setChargeMode(mode);
          selectPhoto();
        }} />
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
