import { MeasureInput } from './measureInput';
import { useDisplayUnits } from './displayUnits';
import { useLocale as useUILanguage } from './locale';
import { SectionMenu } from './sectionMenu';
import { useEffect, useRef, useState, type PointerEvent } from 'react';
import { Link, Navigate, Route, Routes, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { fuelDiscount } from '../core/discount';
import { chronological, energyStatsInRange, fuelSavings, homeChargeKwh, lastFuelGrade, sinceLastFill, type SinceLastFill, lastUnitPrice, latestFuel, mileageWarning, previousMileage, recentPlaces } from '../core/energy';
import { comparisonTotals } from '../core/yearly';
import { inPeriod, periodRange, periods, type PeriodKind } from '../core/period';
import { DAY, fromInput, localInput, recordTime, taipei, today, uuid7 } from '../core/time';
import { chargeModes, type Bundle, type EnergyLog, type OcrSample } from '../data/model';
import { photoRow, recordPhotoPaths, type ImageData } from '../data/photos';
import { newRow, repo, touch } from '../data/repo';
import { ocr, type OcrResult } from '../ocr/engine';
import { parseReading, type ParsedReading } from '../ocr/parse';
import { mileageRecords, useRide } from './context';
import { Card, Field, Form, Icon, Toggle, num, number, Page, PhotoPick, Segments, Select, SaveNotice, showAt, StoredImage, Text, fuels, useObjectUrl, value } from './shared';
import { editOcrField, firstParsed, mergeOcr, photoSource, type OcrForm, type PhotoSlot } from './ocrMerge';
import { ChargeImport } from './chargeImport';
import { FuelImport } from './fuelImport';
import { NumberPadField, SignNumber } from './sign';

const signFuels = [
  { value: '92', label: '92 無鉛汽油' },
  { value: '95', label: '95 無鉛汽油' },
  { value: '98', label: '98 無鉛汽油' },
  { value: 'diesel', label: '超級柴油' },
];

const sources = { pump: '加油機', receipt: '單據', odometer: '儀表' } as const;
type Source = keyof typeof sources;
type Capture = { path?: string; image?: ImageData; result?: OcrResult; parsed?: ParsedReading };
type Captures = Partial<Record<PhotoSlot, Capture>>;
function photoLabel(slot: PhotoSlot) {
  const source = photoSource(slot);
  return source ? sources[source] : '補給照片';
}

function storedCaptures(row: EnergyLog | undefined, photos: ReturnType<typeof useRide>['data']['photos']): Captures {
  const captures: Captures = {};
  for (const path of recordPhotoPaths(row)) {
    const blob = photos.find(photo => photo.path === path)?.blob;
    const source = (Object.keys(sources) as Source[]).find(key => path.endsWith('-' + key + '.jpg'));
    const slot: PhotoSlot = source ? (captures[source] ? `${source}:${path}` : source) : `stored:${path}`;
    captures[slot] = { path, image: blob ? { blob, width: 0, height: 0 } : undefined };
  }
  return captures;
}

export function EnergyRoutes() {
  const { t: trUI } = useUILanguage();
  const { vehicle, root, data } = useRide();
  const [search] = useSearchParams();
  const editId = search.get('edit');
  const record = data.energy_logs.find(row => row.id === editId);
  const entry = editId && !record ? <Navigate replace to={root + '/energy/history'} /> :
    <EnergyEntry key={JSON.stringify([vehicle.id, editId, search.get('mode'), search.get('kind')])} record={record} />;
  const menu = <SectionMenu title={trUI("加油／充電")} icon={vehicle.powertrain === 'ev' ? 'charge' : 'energy'} items={[
    ...(vehicle.powertrain !== 'ev' ? [{ label: '新增加油紀錄', path: 'energy/new?kind=fuel' }] : []),
    ...(vehicle.powertrain !== 'gas' ? [{ label: '新增充電紀錄', path: 'energy/new?kind=charge' }] : []),
    { label: '加油／充電紀錄', path: 'energy/history' },
    { label: '油耗／電耗分析', path: 'energy/efficiency' },
    { label: '費用統計', path: 'energy/cost' },
  ]} />;
  return <Routes>
    <Route index element={editId || search.has('mode') || search.has('manual') ? entry : menu} />
    <Route path="new" element={entry} />
    <Route path="confirm" element={<Navigate replace to={root + '/energy/new' + (search.toString() ? '?' + search.toString() : '')} />} />
    <Route path="import" element={<FuelImport />} />
    <Route path="import-charge" element={<ChargeImport />} />
    <Route path="history" element={<History key="records" view="records" />} />
    <Route path="efficiency" element={<History key="efficiency" view="efficiency" />} />
    <Route path="cost" element={<History key="cost" view="cost" />} />
  </Routes>;
}

const shortAt = (at: string) => showAt(at).slice(5).replace('-', '/');

function PhotoTile({ source, capture, expanded, disabled, open, remove, fuelTile, dateMismatch }: {
  source: PhotoSlot; capture?: Capture; expanded: boolean; fuelTile: boolean; disabled: boolean; open: () => void; remove: () => void; dateMismatch: boolean;
}) {
  const { t: trUI } = useUILanguage();
  const url = useObjectUrl(capture?.image?.blob);
  const label = trUI(photoLabel(source));
  return <div className="energy-photo-tile" data-stored={source.includes(':') || undefined}>
    <button type="button" className="energy-thumb" onClick={open} disabled={!capture && disabled}
      aria-label={capture ? label + trUI("照片") : trUI("加入") + label + trUI("照片")} aria-pressed={capture ? expanded : undefined}>
      {url ? <img src={url} alt="" /> : <Icon name="camera" />}
      <span>{fuelTile && !capture ? trUI("拍") + label : label}</span>
    </button>
    {fuelTile && capture?.image?.takenAt && <small className={dateMismatch ? 'photo-date warning' : 'photo-date'}>
      📅 {shortAt(capture.image.takenAt)}
    </small>}
    {capture && <button type="button" className="energy-photo-remove" aria-label={trUI("移除") + label + trUI("照片")}
      disabled={disabled} onClick={remove}><span aria-hidden="true">×</span></button>}
  </div>;
}

function PhotoViewer({ source, blob, close }: { source: PhotoSlot; blob: Blob; close: () => void }) {
  const { t: trUI } = useUILanguage();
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
  return <section className="energy-viewer" aria-label={photoLabel(source) + trUI("照片預覽")}>
    <div className={'energy-viewer-image' + (zoom ? ' zoomed' : '')}
      onPointerDown={startDrag} onPointerMove={moveDrag} onLostPointerCapture={() => { drag.current = undefined; }}>
      {url && <img src={url} alt={photoLabel(source)} draggable={false} />}
    </div>
    <div className="energy-viewer-actions">
      <button type="button" onClick={() => setZoom(!zoom)}>{zoom ? trUI("原始大小") : trUI("放大 2 倍")}</button>
      <button type="button" onClick={close}>{trUI("收起")}</button>
    </div>
  </section>;
}

const commonOcrFields = ['at', 'odometer', 'amount'] as const;
const fuelOcrFields = [...commonOcrFields, 'liters', 'unitPrice'] as const;

function photoReadings(captures: Captures, kind: EnergyLog['kind']) {
  return {
    at: firstParsed(captures, 'at', kind),
    odometer: firstParsed(captures, 'odometer', kind),
    amount: firstParsed(captures, 'amount', kind),
    liters: firstParsed(captures, 'liters', kind),
    unitPrice: firstParsed(captures, 'unitPrice', kind),
  };
}

function EnergyEntry({ record }: { record?: EnergyLog }) {
  const { road, units, money, fuelVolume, perFuelVolume } = useDisplayUnits();
  const { t: trUI } = useUILanguage();
  const { vehicle, root, odometer, settings, data } = useRide();
  const [search] = useSearchParams();
  const mode = search.get('mode');
  const quick = !record && (mode === 'home' || mode === 'swap') ? mode : undefined;
  const [chargeMode, setChargeMode] = useState<keyof typeof chargeModes>(record ? record.chargeMode ?? 'ac' : quick ?? 'dc');
  const [kind, setKind] = useState<EnergyLog['kind']>(record?.kind ?? (quick || vehicle.powertrain === 'ev' || (vehicle.powertrain === 'phev' && search.get('kind') === 'charge') ? 'charge' : 'fuel'));
  const showPhotos = kind === 'fuel' || Boolean(record) || !quick && !search.has('manual') && chargeMode !== 'home' && chargeMode !== 'swap';
  const [place, setPlace] = useState(record?.place ?? '');
  const [note, setNote] = useState(record?.note ?? '');
  const [full, setFull] = useState(record ? Boolean(record.full) : true);
  const [more, setMore] = useState(Boolean(record?.note || record?.dashEfficiency !== undefined || record?.listPrice !== undefined));
  const [menu, setMenu] = useState<'fuel' | 'place'>();
  const [customPlace, setCustomPlace] = useState(false);
  const places = recentPlaces(data.energy_logs);
  const previousFuel = latestFuel(record ? data.energy_logs.filter(row =>
    row.id !== record.id && recordTime(row.at) < recordTime(record.at)) : data.energy_logs);
  const previousLiters = previousFuel?.liters;
  const previousAmount = previousFuel && !previousFuel.amountMissing ? num(previousFuel.amount, 2) + ' 元' : '';
  const [fuel, setFuel] = useState(() => record?.fuel ??
    lastFuelGrade(data.energy_logs, vehicle.defaultFuel || '95'));
  const fuelOptions = signFuels.some(option => option.value === fuel)
    ? signFuels : [...signFuels, { value: fuel, label: fuel === 'other' ? fuels.other : fuel }];
  const numericFuel = fuel === '92' || fuel === '95' || fuel === '98';
  const [defaultAt] = useState(localInput);
  const [inputs, setInputs] = useState<OcrForm>(() => {
    let form: OcrForm = { values: {}, edited: {}, filled: {} };
    if (!record) return form;
    const values = {
      at: taipei(new Date(recordTime(record.at))).slice(0, 16), odometer: record.odometerMissing ? undefined : record.odometer,
      amount: record.amountMissing ? undefined : record.amount, liters: record.liters, unitPrice: record.unitPrice,
      dashEfficiency: record.dashEfficiency, listPrice: record.listPrice,
    };
    for (const field of Object.keys(values) as (keyof typeof values)[]) {
      const initial = values[field];
      if (initial !== undefined) form = editOcrField(form, field, String(initial));
    }
    return form;
  });
  const [captures, setCaptures] = useState<Captures>(() => storedCaptures(record, data.photos));
  const [keptPhotos, setKeptPhotos] = useState<Partial<Record<PhotoSlot, ImageData>>>({});
  const [dismissedPhotoTime, setDismissedPhotoTime] = useState(false);
  const [expanded, setExpanded] = useState<PhotoSlot>();
  const [picking, setPicking] = useState<{ slot: PhotoSlot; replace: boolean }>();
  const picker = useRef<typeof picking>();
  const [progress, setProgress] = useState('');
  const [ocrMessage, setOcrMessage] = useState('');
  const navigate = useNavigate();
  const entry = root + '/energy';
  const visibleSources: PhotoSlot[] = (Object.keys(sources) as Source[])
    .filter(source => source !== 'pump' || kind === 'fuel' || vehicle.powertrain !== 'ev' || captures.pump);
  visibleSources.push(...(Object.keys(captures) as PhotoSlot[]).filter(slot => slot.includes(':')));
  const displayedPhoto = expanded ? captures[expanded] : undefined;

  function selectPhoto(slot?: PhotoSlot, replace = false) {
    picker.current = slot ? { slot, replace } : undefined;
    setPicking(picker.current);
  }

  function pick(selection: NonNullable<typeof picking>, images: ImageData[], failed = false) {
    if (picker.current !== selection) return;
    const { slot, replace } = selection;
    const source = photoSource(slot);
    const additions = images.map(image => {
      const extraSlot: PhotoSlot = `${source ?? 'stored'}:${uuid7()}`;
      return { slot: extraSlot, image };
    });
    setCaptures(current => {
      const next = { ...current };
      for (const [index, addition] of additions.entries()) {
        const target = index === 0 && replace ? slot : source && !next[source] ? source : addition.slot;
        next[target] = { image: addition.image };
      }
      return next;
    });
    setOcrMessage(failed ? trUI('部分照片未載入，可重新選擇。') : '');
    selectPhoto();
  }

  function removePhoto(source: PhotoSlot) {
    setCaptures(current => {
      const next = { ...current };
      delete next[source];
      return next;
    });
    if (expanded === source) setExpanded(undefined);
    setOcrMessage('');
  }

  async function recognize() {
    const selected = (Object.entries(captures) as [PhotoSlot, Capture][]).flatMap(([source, capture]) =>
      capture.image ? [{ source, capture, image: capture.image }] : []);
    if (progress || picking || !selected.length) return;
    const next: Captures = { ...captures };
    const unreadable: string[] = [];
    for (const [index, { source, capture, image }] of selected.entries()) {
      setProgress(`辨識中 ${index + 1}／${selected.length} 張（${photoLabel(source)}）`);
      try {
        const result = await ocr.recognize(image.blob);
        const parsed = parseReading(result.text);
        next[source] = { ...capture, result, parsed };
        if (!fuelOcrFields.some(field => parsed[field] !== undefined)) unreadable.push(photoLabel(source));
      } catch {
        next[source] = { ...capture, result: undefined, parsed: undefined };
        unreadable.push(photoLabel(source));
      }
    }
    const reading = photoReadings(next, kind);
    const fields = kind === 'fuel' ? fuelOcrFields : commonOcrFields;
    setCaptures(next);
    setInputs(current => mergeOcr(current, reading, fields));
    setOcrMessage(unreadable.length ? `${unreadable.join('、')}未辨識到資料，可手動輸入。` :
      fields.some(field => reading[field] !== undefined) ? '' : '未辨識到適用欄位，可手動輸入。');
    setProgress('');
  }

  const atValue = inputs.values.at ?? defaultAt;
  const kmValue = inputs.values.odometer ?? (kind === 'fuel' ? '' : String(odometer));
  const amountValue = inputs.values.amount ??
    (kind === 'charge' && chargeMode === 'swap' ? String(settings.monthlySwapAmount ?? '') : '');
  const mileage = mileageRecords(data, vehicle);
  const priorMileage = (at: string) => previousMileage(mileage, at, record?.id);
  const originalAt = record ? taipei(new Date(recordTime(record.at))).slice(0, 16) : undefined;
  const at = record && atValue === originalAt ? record.at : atValue ? atValue + '+08:00' : '';
  const previous = at ? priorMileage(at) : undefined;
  const kmWarning = at && kmValue !== '' ? mileageWarning({ at, odometer: Number(kmValue) }, previous, vehicle.type) : undefined;
  const convertedEntry = units.distance !== 'km' || units.volume !== 'L' || units.currency !== 'TWD';
  const litersValue = Number(inputs.values.liters ?? 0);
  const priceValue = Number(inputs.values.unitPrice ?? lastUnitPrice(data.energy_logs, fuel));
  const previousPrice = chronological(data.energy_logs.filter(row =>
    !row.deletedAt && row.id !== record?.id && row.kind === 'fuel' && row.fuel === fuel &&
    row.unitPrice !== undefined && row.unitPrice > 0 && (!at || recordTime(row.at) <= recordTime(at)))).at(-1)?.unitPrice;
  const priceWarning = previousPrice && Math.abs(priceValue - previousPrice) / previousPrice > 0.2;
  const listPriceValue = inputs.values.listPrice ?? '';
  const listPrice = listPriceValue === '' ? undefined : Number(listPriceValue);
  const paidAmount = amountValue === '' ? undefined : Number(amountValue);
  const { receiptTotal, mismatch, discount, perLiter } = fuelDiscount({
    liters: litersValue, unitPrice: priceValue, listPrice, amount: paidAmount,
  });
  const receiptWarning = mismatch && receiptTotal !== undefined && paidAmount !== undefined
    ? `單價 × 公升 = ${num(receiptTotal, 0)} 元，和實付 ${num(paidAmount, 2)} 元差 ${num(Math.round(Math.abs(priceValue * litersValue - paidAmount)), 0)} 元，請確認`
    : undefined;
  const previousKm = previous ? '上次 ' + num(previous.odometer, 0) : undefined;
  function editNumber(field: 'liters' | 'unitPrice' | 'odometer' | 'amount' | 'listPrice', next: string | number) {
    setInputs(current => editOcrField(current, field, String(next)));
  }
  function applyPreviousFuel() {
    if (!previousFuel) return;
    setInputs(current => {
      let next = editOcrField(current, 'amount', previousFuel.amountMissing ? '' : String(previousFuel.amount));
      if (previousFuel.liters !== undefined) next = editOcrField(next, 'liters', String(previousFuel.liters));
      if (previousFuel.unitPrice !== undefined) next = editOcrField(next, 'unitPrice', String(previousFuel.unitPrice));
      return next;
    });
  }
  function changeKind(next: EnergyLog['kind']) {
    if (next === kind || progress) return;
    setKind(next);
    setMenu(undefined);
    const fields = next === 'fuel' ? fuelOcrFields : commonOcrFields;
    const reading = photoReadings(captures, next);
    setInputs(current => mergeOcr(current, reading, fields.filter(field => current.filled[field])));
  }
  function changeFuel(next: string) {
    if (next === fuel) return;
    setFuel(next);
    setInputs(current => current.edited.unitPrice ? current : mergeOcr(current, {}, ['unitPrice']));
  }
  const measureEdit = (name: 'odometer' | 'amount' | 'unitPrice' | 'liters' | 'listPrice' | 'dashEfficiency', measure: Parameters<typeof MeasureInput>[0]['measure'], label: string, current: string | number, required = false) =>
    <MeasureInput name={name} measure={measure} label={label} value={current} required={required}
      onChange={next => setInputs(state => editOcrField(state, name, next))} />;
  const edit = (name: keyof OcrForm['values'], fieldValue: string, type = 'number', required = false, placeholder?: string) =>
    <>
      <input name={name} type={type} required={required} placeholder={placeholder} min={type === 'number' ? 0 : undefined}
        step={type === 'number' ? 'any' : undefined} value={fieldValue}
        className={inputs.filled[name] ? 'ocr-filled' : undefined}
        aria-describedby={inputs.filled[name] ? 'energy-ocr-' + name : undefined}
        onChange={event => {
          const next = event.target.value;
          setInputs(current => editOcrField(current, name, next));
        }} />
      {inputs.filled[name] && <small id={'energy-ocr-' + name}>{trUI("辨識，請確認")}</small>}
    </>;

  async function save(form: FormData) {
    const inputAt = value(form, 'at');
    const at = record && inputAt === originalAt
      ? record.at : fromInput(inputAt);
    const enteredKm = number(form, 'odometer');
    const odometerMissing = kind === 'fuel' && enteredKm === undefined;
    let km = enteredKm ?? odometer;
    if (odometerMissing) {
      const timestamp = recordTime(at);
      const beforeReset = vehicle.meterResetAt && timestamp < recordTime(vehicle.meterResetAt);
      const candidates = beforeReset
        ? mileageRecords(data, { ...vehicle, meterResetAt: undefined, meterResetKm: undefined })
        : mileage;
      const earlier = candidates.filter(row => recordTime(row.at) < timestamp);
      km = previousMileage(earlier, at, record?.id)?.odometer ?? vehicle.odometer;
    }
    const warning = mileageWarning({ at, odometer: km, odometerMissing }, priorMileage(at), vehicle.type);
    const enteredLiters = number(form, 'liters');
    const liters = enteredLiters && enteredLiters > 0 ? enteredLiters : undefined;
    const unitPrice = number(form, 'unitPrice');
    const before = number(form, 'before');
    const after = number(form, 'after');
    if (kind === 'charge' && before !== undefined && after !== undefined && after < before) throw new Error('充電後電量須大於或等於充電前電量');
    const kwh = kind === 'charge' && chargeMode !== 'swap'
      ? homeChargeKwh(number(form, 'kwh'), before, after, vehicle.batteryKwh) : undefined;
    const paid = number(form, 'amount') ?? (kind === 'charge' && chargeMode === 'home' && kwh !== undefined && settings.homeRate !== undefined
      ? Math.round(kwh * settings.homeRate * 100) / 100 : undefined);
    if (kind === 'charge' && paid === undefined) throw new Error('請填寫實付金額');
    const amountMissing = kind === 'fuel' && paid === undefined;
    const messages = [warning, kind === 'fuel' && receiptWarning].filter(Boolean);
    if (messages.length && !window.confirm(messages.join('\n') + "\n"+trUI("仍要儲存這筆紀錄？"))) return;

    const attached = Object.entries(showPhotos ? captures : {}) as [PhotoSlot, Capture][];
    const photos: NonNullable<Bundle['photos']> = [];
    const photoPaths = attached.flatMap(([slot, capture]) => {
      if (capture.path) return [capture.path];
      if (!capture.image) return [];
      const photo = photoRow(vehicle.id, capture.image.blob);
      const source = photoSource(slot);
      if (source) photo.path = photo.path.replace(/\.jpg$/, '-' + source + '.jpg');
      photos.push(photo);
      return [photo.path];
    });
    const saved: EnergyLog = {
      ...(record ? touch(record) : newRow(vehicle.id)), at, odometer: km, amount: paid ?? 0, place: value(form, 'place'),
      odometerMissing: odometerMissing || undefined, amountMissing: amountMissing || undefined,
      note: value(form, 'note'), kind, photoPath: photoPaths[0], photoPaths, dashEfficiency: number(form, 'dashEfficiency'),
      fuel: kind === 'fuel' ? value(form, 'fuel') : undefined,
      liters, unitPrice, listPrice: number(form, 'listPrice'),
      full: kind === 'fuel' ? form.has('full') : undefined,
      chargeMode: kind === 'charge' ? chargeMode : undefined,
      kwh, socBefore: before, socAfter: after,
    };
    const bundle: Bundle = { energy_logs: [saved], photos, ocr_samples: [] };
    if (settings.learning) {
      for (const [slot, capture] of attached) {
        const source = photoSource(slot);
        if (capture.path || !capture.image || !capture.result || !capture.parsed || !source) continue;
        const samplePhoto = photoRow(vehicle.id, capture.image.blob, true);
        const sample: OcrSample = {
          ...newRow(vehicle.id), photoPath: samplePhoto.path, source, engine: capture.result.engine,
          width: capture.image.width, height: capture.image.height, blocks: capture.result.blocks,
          parsed: { ...capture.parsed },
          corrected: { at, odometer: odometerMissing ? undefined : km, amount: kind === 'fuel' && source === 'pump' ? undefined : paid, liters, unitPrice },
        };
        bundle.ocr_samples?.push(sample);
        photos.push(samplePhoto);
      }
    }
    setSaving(true);
    try {
      await repo.save(bundle);
      const missing = [odometerMissing && '里程', amountMissing && '金額', liters === undefined && '公升數'].filter(Boolean);
      const notice = kind === 'fuel' && missing.length
        ? '已儲存。' + missing.join('、') + '沒填' + (odometerMissing || liters === undefined ? '，這筆不會算進油耗。' : '。')
        : undefined;
      navigate(entry + '/history', { state: notice ? { notice } : undefined });
    } finally {
      setSaving(false);
    }
  }
  const [deleting, setDeleting] = useState(false);
  const [saving, setSaving] = useState(false);
  async function removeRecord() {
    if (!record || saving || deleting || !window.confirm(kind === 'fuel' ? trUI("刪除這筆加油紀錄？") : trUI("刪除這筆充電紀錄？"))) return;
    setDeleting(true);
    try {
      await repo.remove('energy_logs', record.id);
      navigate(entry + '/history');
    } catch {
      setDeleting(false);
      window.alert(trUI("刪除失敗，請重試"));
    }
  }
  const photoTime = (takenAt: string) => recordTime(fromInput(takenAt));
  const dateMismatch = (image?: ImageData) =>
    Boolean(image?.takenAt && at && Math.abs(photoTime(image.takenAt) - recordTime(at)) > DAY);
  const firstTakenAt = Object.values(captures)[0]?.image?.takenAt;
  const suggestedAt = kind === 'fuel' && !record && !inputs.edited.at && !dismissedPhotoTime &&
    firstTakenAt && Date.now() - photoTime(firstTakenAt) > 3_600_000 ? firstTakenAt : undefined;

  const photoPanel = <>
    <div className="energy-photo-row">
      {visibleSources.map(source => <PhotoTile key={source} source={source} capture={captures[source]} fuelTile={kind === 'fuel'}
        expanded={expanded === source} disabled={Boolean(progress) || saving || deleting} dateMismatch={dateMismatch(captures[source]?.image)}
        open={() => captures[source]?.image ? setExpanded(expanded === source ? undefined : source) : selectPhoto(source, Boolean(captures[source]))}
        remove={() => removePhoto(source)} />)}
      <button type="button" className="energy-recognize" onClick={() => void recognize()}
        disabled={Boolean(progress || picking) || saving || deleting || !Object.values(captures).some(capture => capture?.image)}>{trUI("辨識")}</button>
    </div>
    {expanded && displayedPhoto?.image && <>
      <PhotoViewer key={expanded} source={expanded} blob={displayedPhoto.image.blob} close={() => setExpanded(undefined)} />
      <div className="wrap">
        <button type="button" disabled={Boolean(progress) || saving || deleting} onClick={() => selectPhoto(expanded)}>{trUI("追加照片")}</button>
        <button type="button" disabled={Boolean(progress) || saving || deleting} onClick={() => selectPhoto(expanded, true)}>{trUI("替換照片")}</button>
      </div>
    </>}
    {picking && <Card key={picking.slot + picking.replace}>
      <div className="between"><h2>{trUI(photoLabel(picking.slot))}</h2><button type="button" onClick={() => selectPhoto()}>{trUI("取消")}</button></div>
      {picking.replace ? <PhotoPick compact onPick={image => pick(picking, [image])} /> :
        <PhotoPick compact onPickMany={(images, failed) => pick(picking, images, failed)} />}
    </Card>}
    {kind === 'fuel' && visibleSources.map(source => {
      const image = captures[source]?.image;
      if (!image?.takenAt || !dateMismatch(image) || keptPhotos[source] === image) return null;
      return <div key={source} className="photo-advice warning">
        <p>「{photoLabel(source)}{trUI("」照片是")} {shortAt(image.takenAt).slice(0, 5)} {trUI("拍的，和這筆紀錄的日期（")}{shortAt(atValue).slice(0, 5)}{trUI("）不一樣，是不是選錯照片了？")}</p>
        <button type="button" disabled={Boolean(progress) || saving || deleting} onClick={() => selectPhoto(source, true)}>{trUI("換一張")}</button>
        <button type="button" onClick={() => setKeptPhotos(current => ({ ...current, [source]: image }))}>{trUI("沒錯，保留")}</button>
      </div>;
    })}
    {suggestedAt && <div className="photo-advice">
      <p>{trUI("照片拍攝時間是")} {shortAt(suggestedAt)}{trUI("，要把這筆紀錄的日期改成這個時間嗎？")}</p>
      <button type="button" onClick={() => setInputs(current => editOcrField(current, 'at', suggestedAt))}>
        {trUI("改成")} {shortAt(suggestedAt)}
      </button>
      <button type="button" onClick={() => setDismissedPhotoTime(true)}>{trUI("不用")}</button>
    </div>}
    <div role="status" className="energy-ocr-status">{progress || ocrMessage}</div>
  </>;

  return <Page title={kind === 'fuel' ? record ? trUI("編輯加油") : trUI("加油") :
    record ? trUI("編輯能源補給") : vehicle.powertrain === 'ev' ? trUI("充電紀錄") : trUI("能源補給")}
    layout="energy-entry-page" back={record ? entry + '/history' : entry}
    action={<Link to={entry + '/history'}>{trUI("紀錄與統計 ›")}</Link>}>
    {kind === 'charge' && showPhotos && photoPanel}
    {!record && (kind === 'charge' || vehicle.powertrain !== 'gas') && <nav className="segments" aria-label={trUI("補給輸入方式")}>
      {kind === 'charge' && <Link className="button" to={showPhotos ? entry + '/new?kind=charge&manual=1' : entry + '/new?kind=charge'} onClick={() => {
        selectPhoto();
        if (!showPhotos && !quick && (chargeMode === 'home' || chargeMode === 'swap')) setChargeMode('dc');
      }}>{showPhotos ? trUI("手動輸入") : trUI("照片輸入")}</Link>}
      {vehicle.powertrain !== 'gas' && <>
        <Link className="button" to={entry + '?mode=home'} aria-current={quick === 'home' ? 'page' : undefined}>{trUI("家用充電")}</Link>
        <Link className="button" to={entry + '?mode=swap'} aria-current={quick === 'swap' ? 'page' : undefined}>{trUI("換電月租")}</Link>
      </>}
    </nav>}
    {vehicle.powertrain === 'phev' && <Segments options={{ fuel: '這次是加油', charge: '這次是充電' }} current={kind} change={changeKind} />}
    <Form save={save} disabled={deleting || (showPhotos && Boolean(progress || picking))}>
      {kind === 'fuel' ? <div className="fuel-entry">
        {!convertedEntry && <div className="fuel-signs">
          <div className="sign price" data-fuel={fuel}
            onBlur={event => {
              if (!event.currentTarget.contains(event.relatedTarget)) setMenu(current => current === 'fuel' ? undefined : current);
            }}>
            <button type="button" className="sign-grade" aria-label={trUI("換油品，目前")+" " + (fuelOptions.find(option => option.value === fuel)?.label ?? fuel)}
              aria-expanded={menu === 'fuel'} onClick={() => setMenu(menu === 'fuel' ? undefined : 'fuel')}
              onKeyDown={event => { if (event.key === 'Escape') setMenu(undefined); }}>
              <b className={numericFuel ? 'sign-segments' : undefined}>{fuel === 'diesel' ? fuels.diesel : fuel === 'other' ? fuels.other : fuel}</b>
              <span aria-hidden="true">▾</span>
            </button>
            <input type="hidden" name="fuel" value={fuel} />
            <SignNumber label="單據單價" name="unitPrice" value={priceValue} min={15} max={45.9} precision={1}
              filled={inputs.filled.unitPrice} onChange={next => editNumber('unitPrice', next)} />
            <span className="sign-unit">{trUI("元/公升")}</span>
            {menu === 'fuel' && <div className="fuel-menu">
              {fuelOptions.map(option => <button key={option.value} type="button" data-fuel={option.value}
                onClick={() => { changeFuel(option.value); setMenu(undefined); }}>{trUI(option.label)}</button>)}
            </div>}
          </div>
          <div className="fuel-liter-row">
            <button type="button" className="fuel-previous" disabled={!previousFuel} onClick={applyPreviousFuel}
              aria-label={previousFuel
                ? trUI("帶入上次加油：") + (previousLiters === undefined ? '' : previousLiters.toFixed(2) + " "+trUI("公升，")) + previousAmount
                : undefined}>
              {trUI("上次加")}
              <small>{previousFuel ? <>
                {previousLiters !== undefined && <>{previousLiters.toFixed(2)} L<br /></>}
                {previousAmount}
              </> : trUI("尚無紀錄")}</small>
            </button>
            <div className="sign liter">
              <span className="sign-stripe" aria-hidden="true" />
              <SignNumber label="公升數" name="liters" value={litersValue} min={0} max={99.99} precision={2}
                filled={inputs.filled.liters} onChange={next => editNumber('liters', next)} />
              <div className="sign-unit">
                <button type="button" className="sign-full" aria-label={trUI("加滿")} aria-pressed={full} onClick={() => setFull(!full)}>
                  <span aria-hidden="true" />
                </button>
                {trUI("公升")}
              </div>
              {full && <input type="hidden" name="full" value="on" />}
            </div>
          </div>
        </div>
        }
        {!convertedEntry && <p className="fuel-hint">{trUI("紅色是單據上的元/公升，預設上次的數字。點數字跳出鍵盤輸入")}</p>}
        {convertedEntry && <Card>
          <Select label="油品" name="fuel" current={fuel} options={fuels} onChange={changeFuel} />
          <div className="pair">
            {measureEdit('unitPrice','unitPrice','單據單價',priceValue)}
            {measureEdit('liters','volume','油量',inputs.values.liters ?? '')}
          </div>
          <Toggle name="full" label="加滿" checked={full} onChange={setFull}/>
          <button type="button" disabled={!previousFuel} onClick={applyPreviousFuel}>{trUI("帶入上次加油：")}</button>
        </Card>}
        {convertedEntry ? <Card className="fuel-pair">
          {measureEdit('odometer','distance','里程',kmValue)}
          {measureEdit('amount','money','實付金額',amountValue)}
          {kmWarning && <small className="warning">{kmWarning}</small>}
        </Card> :
        <div className="fuel-pair">
          <Field label="里程 km">
            <NumberPadField name="odometer" label="里程（km）" value={kmValue} hint={previousKm ?? trUI("看儀表上的里程")}
              placeholder={previousKm ?? trUI("點這裡輸入")} filled={inputs.filled.odometer} onChange={next => editNumber('odometer', next)} />
            {kmWarning && <small className="warning">{kmWarning}</small>}
          </Field>
          <Field label="實付金額（單據）">
            <NumberPadField name="amount" label="實付金額（元）" value={amountValue} hint={trUI("看單據上的金額")}
              placeholder={trUI("點這裡輸入")} filled={inputs.filled.amount} onChange={next => editNumber('amount', next)} />
          </Field>
        </div>
        }
        <div className="fuel-pair">
          {customPlace ? <Field label="地點（選填）">
            <input name="place" autoFocus value={place} onChange={event => setPlace(event.target.value)} />
          </Field> : <div className="field fuel-place"
            onBlur={event => {
              if (!event.currentTarget.contains(event.relatedTarget)) setMenu(current => current === 'place' ? undefined : current);
            }}>
            <span>{trUI("地點（選填）")}</span>
            <button type="button" className="fuel-place-toggle" aria-label={trUI("地點（選填）")+" " + place}
              aria-expanded={menu === 'place'} onClick={() => setMenu(menu === 'place' ? undefined : 'place')}
              onKeyDown={event => { if (event.key === 'Escape') setMenu(undefined); }}>
              <span>{place || trUI("選擇地點")}</span><span aria-hidden="true">▾</span>
            </button>
            <input type="hidden" name="place" value={place} />
            {menu === 'place' && <div className="fuel-menu">
              {place && <button type="button" onClick={() => { setPlace(''); setMenu(undefined); }}>{trUI("清除地點")}</button>}
              {places.map(name => <button key={name} type="button"
                onClick={() => { setPlace(name); setMenu(undefined); }}>{name}</button>)}
              <button type="button" onClick={() => { setCustomPlace(true); setMenu(undefined); }}>{trUI("＋ 輸入新地點")}</button>
            </div>}
          </div>}
          <Field label="日期時間（自動）">{edit('at', atValue, 'datetime-local', true)}</Field>
        </div>
        <div className="fuel-result">
          {receiptTotal !== undefined && <strong>
            {trUI("單據")} {perFuelVolume(priceValue)} × {fuelVolume(litersValue)} = {money(receiptTotal)}
            {paidAmount !== undefined && !mismatch && " "+trUI("✓ 和實付相符")}
          </strong>}
          {receiptWarning && <small className="fuel-receipt-warning">{receiptWarning}</small>}
          {listPrice === undefined ? <small>{trUI("在「更多」填中油牌價，才會算折扣")}</small> :
            discount !== undefined && perLiter !== undefined && <div className="between fuel-discount">
              {perLiter > 0.05 + 1e-10 ? <>
                <span>{trUI("比中油牌價")} {listPrice.toFixed(1)} {trUI("每公升便宜")} {perLiter.toFixed(1)} {trUI("元")}</span>
                <strong>{trUI("省")} {num(discount, 0)} {trUI("元")}</strong>
              </> : <>
                <span>{trUI("和中油牌價")} {listPrice.toFixed(1)} {trUI("相比")}</span><strong>{trUI("沒有折扣")}</strong>
              </>}
            </div>}
          {priceWarning && <small className="warning">{trUI("單價與上次同油品的紀錄相差超過 20%，請確認單價。")}</small>}
        </div>
        <button className="fuel-more" type="button" aria-expanded={more} onClick={() => setMore(!more)}>
          {trUI("更多（中油牌價、車上油耗、備註）")}{more ? '▲' : '▼'}
        </button>
        <div className="fuel-pair fuel-extra" hidden={!more}>
          {convertedEntry ? measureEdit('listPrice','unitPrice','中油牌價（選填）',listPriceValue) : <Field label="中油牌價（選填）">
            <NumberPadField name="listPrice" label="中油牌價（元/公升）" value={listPriceValue}
              hint={trUI("看中油公告或站外看板")} placeholder={trUI("選填")} precision={1} maxDigits={3}
              onChange={next => editNumber('listPrice', next)} />
          </Field>}
          {measureEdit('dashEfficiency','economy','車上顯示油耗',inputs.values.dashEfficiency ?? '')}
          <Field label="備註"><textarea name="note" value={note} onChange={event => setNote(event.target.value)} /></Field>
        </div>
        <section className="fuel-photos">
          <p>{trUI("照片（選填，拍了可以按「辨識」自動填數字）")}</p>
          {photoPanel}
        </section>
      </div> : <>
        <Card><h2>{trUI("共用欄位")}</h2>
          <Field label="日期時間">{edit('at', atValue, 'datetime-local', true)}</Field>
          <div>
            {measureEdit('odometer','distance','里程',kmValue,true)}
            {previous && <small>{trUI("上次")} {road(previous.odometer)}（{previous.at.slice(0, 10)}）</small>}
            {kmWarning && <small className="warning">{kmWarning}</small>}
          </div>
          {measureEdit('amount','money','實付金額',amountValue, !(chargeMode === 'home' && settings.homeRate !== undefined))}
          <Field label="地點"><input name="place" value={place} onChange={event => setPlace(event.target.value)} /></Field>
          <Field label="備註"><textarea name="note" value={note} onChange={event => setNote(event.target.value)} /></Field>
        </Card>
        <Card><h2>{trUI("充電資料")}</h2>
          <Select label="充電方式" name="chargeMode" options={chargeModes} current={chargeMode} onChange={mode => {
            setChargeMode(mode);
            selectPhoto();
          }} />
          {chargeMode !== 'swap' && <>
            <Text label="度數（kWh）" name="kwh" type="number" initial={record?.kwh} />
            <div className="pair"><Text label="充電前（%）" name="before" type="number" initial={record?.socBefore} max={100} /><Text label="充電後（%）" name="after" type="number" initial={record?.socAfter} max={100} /></div>
          </>}
          {chargeMode === 'home' && settings.homeRate !== undefined && <small>{trUI("金額留空時依")} {settings.homeRate} {trUI("元／度計算；有電池容量時，也可用電量差估算度數。")}</small>}
        </Card>
        <Card>{measureEdit('dashEfficiency','electricEconomy','車上顯示電耗',inputs.values.dashEfficiency ?? '')}</Card>
      </>}
    </Form>
    {!record && kind === 'fuel' && vehicle.powertrain !== 'ev' &&
      <Link className="fuel-import-link" to={root + '/energy/import'}>{trUI("📥 批次匯入過去加油紀錄")}</Link>}
    {!record && kind === 'charge' && vehicle.powertrain !== 'gas' &&
      <Link className="fuel-import-link" to={root + '/energy/import-charge'}>{trUI("📥 批次匯入過去充電紀錄")}</Link>}
    {record && <button type="button" disabled={saving || deleting || Boolean(progress || picking)}
      onClick={() => void removeRecord()}>{trUI("刪除這筆紀錄")}</button>}
  </Page>;
}

function Efficiency({ actual, dash, diff, unit }: { actual?: number; dash?: number; diff?: number; unit: string }) {
  const { convertEfficiency, efficiencyUnit } = useDisplayUnits();
  const { t: trUI } = useUILanguage();
  const percent = diff === undefined ? undefined : Math.round(Math.abs(diff));
  return <div>
    <small>{trUI("實際算出")} <strong>{num(actual === undefined ? undefined : convertEfficiency(actual, unit === 'km/kWh'), 2)} {efficiencyUnit(unit === 'km/kWh')}</strong></small>
    <small>{trUI("車上顯示")} <strong>{num(dash === undefined ? undefined : convertEfficiency(dash, unit === 'km/kWh'), 2)} {efficiencyUnit(unit === 'km/kWh')}</strong></small>
    {percent !== undefined && <small>{percent === 0 ? trUI("車上儀表差異 0%") :
      '車上儀表' + ((diff ?? 0) < 0 ? '少報 ' : '多報 ') + percent + '%'}</small>}
  </div>;
}

const periodPreference = 'ride.history.period';
type PeriodSelection = { kind: PeriodKind; years?: number[] };

function readPeriod(): PeriodSelection {
  try {
    const saved = JSON.parse(localStorage.getItem(periodPreference) ?? 'null');
    if (saved && Object.hasOwn(periods, saved.kind)) {
      return { kind: saved.kind, years: Array.isArray(saved.years) ? saved.years.filter(Number.isInteger) : undefined };
    }
  } catch {
    // The period picker still works when storage is unavailable.
  }
  return { kind: 'month' };
}

const taipeiAt = (at: string) => taipei(new Date(recordTime(at)));
const slashDate = (day: string) => day.replaceAll('-', '/');

function HistoryEnergyRow({ row, editUrl, photos, gap }: {
  row: EnergyLog; editUrl: string; photos: ReturnType<typeof useRide>['data']['photos']; gap?: SinceLastFill;
}) {
  const { money, road, fuelVolume, perFuelVolume } = useDisplayUnits();
  const { t: trUI } = useUILanguage();
  const [expanded, setExpanded] = useState(false);
  const paths = recordPhotoPaths(row);
  const fuel = row.kind === 'fuel';
  const details = [
    !row.odometerMissing && road(row.odometer),
    gap && trUI("距上次 +") + road(gap.km),
    fuel && row.liters && fuelVolume(row.liters),
    fuel && row.unitPrice !== undefined && perFuelVolume(row.unitPrice),
    fuel && row.listPrice !== undefined && '牌價 ' + num(row.listPrice, 1),
    !fuel && row.kwh && num(row.kwh, 2) + ' kWh',
  ].filter(Boolean);
  return <Card className="history-energy-row">
    <Link className="history-edit" to={editUrl}>
      <div className="between"><strong>{shortAt(taipeiAt(row.at))}</strong>
        <strong>{row.amountMissing ? '—' : money(row.amount)}</strong></div>
      <span>{fuel
        ? [row.place, row.fuel && (fuels[row.fuel as keyof typeof fuels] ?? row.fuel), row.full ? '加滿' : '未加滿'].filter(Boolean).join('・')
        : [row.place, chargeModes[row.chargeMode ?? 'ac']].filter(Boolean).join('・')}</span>
      <small className="history-details">
        {details.join('・')}
        {row.odometerMissing && <span className="history-missing">{trUI("缺里程")}</span>}
        {row.amountMissing && <span className="history-missing">{trUI("缺金額")}</span>}
        {fuel && !row.liters && <span className="history-missing">{trUI("缺公升")}</span>}
        {gap?.missed && <span className="history-missing">{fuel ? trUI("可能漏記加油，這段不算油耗") : trUI("可能漏記充電，這段不算電耗")}</span>}
      </small>
      {!fuel && row.note && <p>{row.note}</p>}
    </Link>
    {paths.length > 0 && <button className="history-photos-button" type="button" aria-expanded={expanded}
      onClick={() => setExpanded(!expanded)}>📷 {paths.length} {trUI("張")}</button>}
    {expanded && <div className="history-photos">
      {paths.map(path => <StoredImage key={path} blob={photos.find(photo => photo.path === path)?.blob} alt={trUI("補給照片")} />)}
    </div>}
  </Card>;
}

type CompareMode = 'months' | 'years';
const comparePreference = 'ride.history.compare';
const compareYearsPreference = 'ride.history.compareYears';
const compareColorsPreference = 'ride.history.compareColors';
/** 預設兩色：藍、橘，色盲也分得出來。 */
const defaultCompareColors = ['#2563eb', '#f59e0b'] as const;

function readStored<T>(key: string, check: (value: unknown) => value is T): T | undefined {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(key) ?? 'null');
    return check(value) ? value : undefined;
  } catch {
    return undefined;
  }
}
function writeStored(key: string, value: unknown) {
  try {
    localStorage.setItem(key, typeof value === 'string' ? value : JSON.stringify(value));
  } catch {
    // Keep the current selection for this visit.
  }
}
const isColor = (value: unknown): value is string => typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value);
const isColorPair = (value: unknown): value is [string, string] =>
  Array.isArray(value) && value.length === 2 && value.every(isColor);
const isYearPair = (value: unknown): value is [number, number] =>
  Array.isArray(value) && value.length === 2 && value.every(Number.isInteger);

function ComparisonChart({ title, unit, labels, series }: {
  title: string; unit: string; labels: string[]; series: { label: string; color: string; values: number[] }[];
}) {
  const width = 360;
  const left = 56;
  const top = 10;
  const baseline = 100;
  const slot = (width - left - 5) / labels.length;
  const barWidth = Math.min(24, (slot - Math.min(slot * 0.22, 7)) / series.length);
  const max = Math.max(0, ...series.flatMap(item => item.values));
  const magnitude = 10 ** Math.floor(Math.log10((max || 3) / 3));
  const step = Math.ceil((max || 3) / (3 * magnitude)) * magnitude;
  const scale = (baseline - top) / (step * 3);
  const labelEvery = Math.max(1, Math.ceil(labels.length / 9));

  return <figure className="comparison-chart">
    <figcaption>{title}（{unit}）</figcaption>
    <svg viewBox={`0 0 ${width} 122`} role="img" aria-label={title + '（' + unit + '）'}>
      {[0, 1, 2, 3].map(tick => {
        const y = baseline - tick * (baseline - top) / 3;
        return <g key={tick}>
          <line x1={left} x2={width - 5} y1={y} y2={y} />
          <text x={left - 4} y={y + 3} textAnchor="end">{num(tick * step, 2)}</text>
        </g>;
      })}
      {labels.map((label, index) => {
        const center = left + (index + 0.5) * slot;
        const showLabel = series.length === 2 || index % labelEvery === 0;
        return <g key={label}>
          {showLabel && <text x={center} y={115} textAnchor="middle">{label}</text>}
          {series.map(({ label: year, color, values }, seriesIndex) => {
            const value = values[index];
            if (value <= 0) return null;
            const height = value * scale;
            const description = (series.length === 2 ? year + ' 年 ' + label + ' 月' : label + ' 年') +
              '，' + num(value, 2) + ' ' + unit;
            return <rect key={seriesIndex} fill={color}
              x={center + (seriesIndex - series.length / 2) * barWidth + barWidth * 0.08}
              y={baseline - height} width={barWidth * 0.84} height={height} rx={Math.min(2, barWidth / 3)}
              tabIndex={0} aria-label={description}>
              <title>{description}</title>
            </rect>;
          })}
        </g>;
      })}
    </svg>
  </figure>;
}

function HistoryComparison({ logs, statsLogs, currentDay, availableYears }: {
  logs: readonly EnergyLog[]; statsLogs: readonly EnergyLog[]; currentDay: string; availableYears: number[];
}) {
  const { money, units, convertDistance, convertVolume, convertMoney, convertEfficiency, efficiencyUnit } = useDisplayUnits();
  const { t: trUI } = useUILanguage();
  const { vehicle } = useRide();
  const [mode, setMode] = useState<CompareMode>(() => {
    try {
      return localStorage.getItem(comparePreference) === 'years' ? 'years' : 'months';
    } catch {
      return 'months';
    }
  });
  const [storedYears, setStoredYears] = useState(() => readStored(compareYearsPreference, isYearPair));
  const [colors, setColors] = useState<[string, string]>(() =>
    readStored(compareColorsPreference, isColorPair) ?? [...defaultCompareColors]);
  function selectMode(next: CompareMode) {
    setMode(next);
    writeStored(comparePreference, next);
  }
  const electric = vehicle.powertrain === 'ev';
  const unit = electric ? 'kWh' : 'L';
  const totals = comparisonTotals(logs, electric ? 'charge' : 'fuel', vehicle.meterResetAt);
  // 只能選有紀錄的年份；預設最新一年對上前一個有紀錄的年份。
  const dataYears = availableYears.filter(y => totals.years.has(y));
  const fallback = Number(currentDay.slice(0, 4));
  const defaults: [number, number] = [dataYears[0] ?? fallback, dataYears[1] ?? dataYears[0] ?? fallback];
  const pair = defaults.map((year, index) => {
    const stored = storedYears?.[index];
    return stored !== undefined && dataYears.includes(stored) ? stored : year;
  }) as [number, number];
  function pickYear(index: 0 | 1, year: number) {
    const next: [number, number] = [...pair];
    next[index] = year;
    setStoredYears(next);
    writeStored(compareYearsPreference, next);
  }
  function pickColor(index: 0 | 1, color: string) {
    const next: [string, string] = [...colors];
    next[index] = color;
    setColors(next);
    writeStored(compareColorsPreference, next);
  }
  function resetColors() {
    setColors([...defaultCompareColors]);
    try {
      localStorage.removeItem(compareColorsPreference);
    } catch {
      // Nothing saved to clear.
    }
  }
  const labels = mode === 'months'
    ? Array.from({ length: 12 }, (_, index) => String(index + 1))
    : [...availableYears].reverse().map(String);
  const metrics = [
    { field: 'km', title: '行駛里程', unit: units.distance, transform: convertDistance },
    { field: 'quantity', title: electric ? '充電度數' : '油量', unit: electric ? 'kWh' : units.volume, transform: electric ? (value: number) => value : convertVolume },
    { field: 'amount', title: electric ? '電費' : '油錢', unit: units.currency, transform: convertMoney },
  ] as const;
  const shown = mode === 'months' ? [0, 1] as const : [0] as const;

  return <Card className="history-comparison">
    <h2>{trUI("歷年比較")}</h2>
    <div className="history-periods" role="group" aria-label={trUI("比較方式")}>
      <button type="button" aria-pressed={mode === 'months'} onClick={() => selectMode('months')}>{trUI("兩年逐月比較")}</button>
      <button type="button" aria-pressed={mode === 'years'} onClick={() => selectMode('years')}>{trUI("歷年")}</button>
    </div>
    <div className="comparison-pickers">
      {shown.map(index => <div key={index} className="comparison-picker">
        <input type="color" value={colors[index]} aria-label={(index ? '第二個' : '第一個') + trUI("顏色")}
          onChange={event => pickColor(index, event.target.value)} />
        {mode === 'months'
          ? <select value={pair[index]} aria-label={index ? trUI("比較年份") : trUI("年份")}
            onChange={event => pickYear(index, Number(event.target.value))}>
            {dataYears.length ? dataYears.map(y => <option key={y} value={y}>{y} {trUI("年")}</option>)
              : <option value={pair[index]}>{pair[index]} {trUI("年")}</option>}
          </select>
          : <span>{trUI("每年合計")}</span>}
        {mode === 'months' && index === 0 && <span className="comparison-vs">vs</span>}
      </div>)}
      {(colors[0] !== defaultCompareColors[0] || colors[1] !== defaultCompareColors[1]) &&
        <button type="button" className="comparison-reset" onClick={resetColors}>{trUI("恢復預設顏色")}</button>}
    </div>
    <div className="comparison-charts">
      {metrics.map(metric => <ComparisonChart key={metric.field} title={trUI(metric.title)} unit={trUI(metric.unit)} labels={labels}
        series={mode === 'months' ? pair.map((y, index) => ({
          label: String(y), color: colors[index],
          values: labels.map(month => metric.transform(totals.months.get(y + '-' + month.padStart(2, '0'))?.[metric.field] ?? 0)),
        })) : [{ label: trUI('歷年'), color: colors[0], values: labels.map(label => metric.transform(totals.years.get(Number(label))?.[metric.field] ?? 0)) }]} />)}
    </div>
    <table className="comparison-table">
      <caption>{trUI("年度合計")}</caption>
      <thead><tr>
        <th scope="col">{trUI("年份")}</th><th scope="col">{trUI("里程")}<br />{units.distance}</th>
        <th scope="col">{electric ? trUI("度數") : trUI("油量")}<br />{electric ? unit : units.volume}</th><th scope="col">{trUI("金額")}</th>
        <th scope="col">{electric ? trUI("平均電耗") : trUI("平均油耗")}<br />{efficiencyUnit(electric)}</th>
      </tr></thead>
      <tbody>{dataYears.map(y => {
        const total = totals.years.get(y);
        const stats = energyStatsInRange(statsLogs, periodRange('years', currentDay, [y]));
        const meanEfficiency = electric ? stats.kmPerKwh : stats.kmPerLiter;
        return <tr key={y}>
          <th scope="row">{y}</th><td>{num(convertDistance(total?.km ?? 0))}</td><td>{num(electric ? total?.quantity ?? 0 : convertVolume(total?.quantity ?? 0), 2)}</td>
          <td>{money(total?.amount ?? 0)}</td><td>{num(meanEfficiency === undefined ? undefined : convertEfficiency(meanEfficiency, electric), 2)}</td>
        </tr>;
      })}</tbody>
    </table>
  </Card>;
}

function History({ view }: { view: 'records' | 'efficiency' | 'cost' }) {
  const { money, road, fuelVolume, perDistance, perFuelVolume } = useDisplayUnits();
  const { t: trUI } = useUILanguage();
  const { vehicle, root, data } = useRide();
  const location = useLocation();
  const [filter, setFilter] = useState<'energy' | 'service' | 'all'>('energy');
  const [selection, setSelection] = useState<PeriodSelection>(() => {
    const kind: unknown = location.state?.period;
    return typeof kind === 'string' && Object.hasOwn(periods, kind)
      ? { kind: kind as PeriodKind }
      : readPeriod();
  });
  const currentDay = today();
  const thisYear = Number(currentDay.slice(0, 4));
  function selectPeriod(next: PeriodSelection) {
    setSelection(next);
    try {
      localStorage.setItem(periodPreference, JSON.stringify(next));
    } catch {
      // Keep the current selection for this visit.
    }
  }

  const logs = data.energy_logs.filter(log => !log.deletedAt &&
    (!vehicle.meterResetAt || recordTime(log.at) >= recordTime(vehicle.meterResetAt)));
  const services = [...data.services, ...data.adv_checks].filter(row => !row.deletedAt);
  const yearsWithRecords = [...data.energy_logs.filter(row => !row.deletedAt), ...services]
    .map(row => Number(taipeiAt(row.at).slice(0, 4)));
  const earliestYear = Math.min(thisYear, ...yearsWithRecords);
  const availableYears = Array.from({ length: thisYear - earliestYear + 1 }, (_, index) => thisYear - index);
  const selectedYears = selection.years ?? [thisYear, thisYear - 1];
  const years = selectedYears.filter(year => availableYears.includes(year));
  const range = periodRange(selection.kind, currentDay, years);
  const periodLogs = logs.filter(row => inPeriod(row.at, range));
  const stats = energyStatsInRange(logs, range);
  const gaps = sinceLastFill(logs);
  const savings = fuelSavings(logs, range);
  const liters = periodLogs.reduce((sum, row) => sum + (row.kind === 'fuel' ? row.liters ?? 0 : 0), 0);
  const energyLabel = vehicle.powertrain === 'ev' ? '充電' : vehicle.powertrain === 'phev' ? '加油/充電' : '加油';
  const costLabel = vehicle.powertrain === 'phev' ? '能源' : energyLabel;
  const rows = chronological([
    ...(filter !== 'service' ? periodLogs : []),
    ...(filter !== 'energy' ? services.filter(row => inPeriod(row.at, range)) : []),
  ]).reverse();
  const months = new Map<string, typeof rows>();
  for (const row of rows) {
    const month = taipeiAt(row.at).slice(0, 7);
    if (!months.has(month)) months.set(month, []);
    months.get(month)?.push(row);
  }
  const firstLog = chronological(periodLogs)[0];
  const dateRange = range.start && range.end
    ? slashDate(range.start) + ' – ' + slashDate(range.end.slice(range.start.slice(0, 4) === range.end.slice(0, 4) ? 5 : 0))
    : firstLog ? slashDate(taipeiAt(firstLog.at).slice(0, 10)) + ' 起' : '—';

  return <Page title={{ records: '加油／充電紀錄', efficiency: '油耗／電耗分析', cost: '費用統計' }[view]} back={root + '/energy'}>
    <SaveNotice />
    {vehicle.powertrain !== 'ev' &&
      <Link className="fuel-import-link" to={root + '/energy/import'}>{trUI("📥 批次匯入過去加油紀錄")}</Link>}
    {vehicle.powertrain !== 'gas' &&
      <Link className="fuel-import-link" to={root + '/energy/import-charge'}>{trUI("📥 批次匯入過去充電紀錄")}</Link>}
    <div className="history-periods" role="group" aria-label={trUI("統計期間")}>
      {(Object.keys(periods) as PeriodKind[]).map(kind => <button type="button" key={kind}
        aria-pressed={selection.kind === kind} onClick={() => selectPeriod({ ...selection, kind })}>{trUI(periods[kind])}</button>)}
    </div>
    {selection.kind === 'years' && <div className="history-periods" role="group" aria-label={trUI("選擇年份")}>
      {availableYears.map(year => <button type="button" key={year} aria-pressed={years.includes(year)}
        onClick={() => selectPeriod({ kind: 'years', years: years.includes(year)
          ? years.filter(selected => selected !== year) : [...years, year] })}>{year}</button>)}
    </div>}
    {view !== 'records' && <><Card className="energy-tone">
      <small>{trUI(range.label)}{selection.kind === 'years' && years.length > 1 ? ' ' : ''}{trUI(costLabel)} {trUI("花費")}</small>
      <strong className="big">{money(stats.cost)}</strong>
      <small>{dateRange}・{periodLogs.length} {trUI("次")}{trUI(energyLabel)}</small>
      {vehicle.powertrain === 'phev' && <p>{trUI("每單位距離")}　<strong>{perDistance(stats.perKm)}</strong></p>}
      {view === 'efficiency' && <div className="pair">
        {vehicle.powertrain !== 'ev' && <Efficiency actual={stats.kmPerLiter} dash={stats.dashKmPerLiter}
          diff={stats.dashFuelDiffPercent} unit="km/L" />}
        {vehicle.powertrain !== 'gas' && <Efficiency actual={stats.kmPerKwh} dash={stats.dashKmPerKwh}
          diff={stats.dashChargeDiffPercent} unit="km/kWh" />}
        {vehicle.powertrain !== 'phev' && <div><small>{trUI("每單位距離")}</small><strong>{perDistance(stats.perKm)}</strong></div>}
      </div>}
      {view === 'cost' && vehicle.powertrain !== 'ev' && <div className="pair">
        <div>{trUI("加了")} <strong>{fuelVolume(liters)}</strong></div>
        <div>{trUI("自助共省")} <strong>{money(savings.total)}</strong></div>
        <div>{trUI("平均每單位油量省")} <strong>{savings.perLiter === undefined ? '—' : perFuelVolume(savings.perLiter)}</strong></div>
      </div>}
    </Card>
    <HistoryComparison logs={data.energy_logs} statsLogs={logs} currentDay={currentDay} availableYears={availableYears} /></>}
    {view === 'records' && <>
    <Segments options={{ energy: energyLabel, service: '保養', all: '全部' }} current={filter} change={setFilter} />
    {!rows.length && <Card>{trUI("尚無紀錄")}</Card>}
    {months.size > 0 && <div className="history-months">
      {[...months].map(([month, group]) => <section key={month} className="history-month">
        <h2>{new Intl.DateTimeFormat(document.documentElement.lang||'zh-Hant',{month:'long',year:'numeric'}).format(new Date(month+'-01T12:00:00'))}</h2>
        {group.map(row => 'kind' in row
          ? <HistoryEnergyRow key={row.id} row={row} photos={data.photos} gap={gaps.get(row.id)} editUrl={root + '/energy?edit=' + encodeURIComponent(row.id)} />
          : <Card key={row.id}>
            <div className="between"><strong>{showAt(taipeiAt(row.at))}</strong><strong>{money(row.amount)}</strong></div>
            <span>{row.title}</span>
            <small>{road(row.odometer)}</small>
            {row.note && <p>{row.note}</p>}
          </Card>)}
      </section>)}
    </div>}</>}
  </Page>;
}
