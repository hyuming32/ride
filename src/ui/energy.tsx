import { useRef, useState, type PointerEvent } from 'react';
import { Link, Navigate, Route, Routes, useNavigate, useSearchParams } from 'react-router-dom';
import { fuelDiscount } from '../core/discount';
import { chronological, energyStats, fuelSavings, homeChargeKwh, lastFuelGrade, lastUnitPrice, latestFuel, mileageWarning, previousMileage, recentPlaces } from '../core/energy';
import { fromInput, localInput, recordTime, taipei, today } from '../core/time';
import { chargeModes, type Bundle, type EnergyLog, type OcrSample } from '../data/model';
import { photoRow, type ImageData } from '../data/photos';
import { newRow, repo, touch } from '../data/repo';
import { ocr, type OcrResult } from '../ocr/engine';
import { parseReading, type ParsedReading } from '../ocr/parse';
import { mileageRecords, useRide } from './context';
import { Card, Field, Form, Icon, money, num, number, Page, PhotoPick, Segments, Select, showAt, StoredImage, Text, fuels, useObjectUrl, value } from './shared';
import { editOcrField, firstParsed, mergeOcr, type OcrForm } from './ocrMerge';
import { SignNumber } from './sign';

const signFuels = [
  { value: '92', label: '92 無鉛汽油' },
  { value: '95', label: '95 無鉛汽油' },
  { value: '98', label: '98 無鉛汽油' },
  { value: 'diesel', label: '超級柴油' },
];

const sources = { pump: '加油機', receipt: '單據', odometer: '儀表' } as const;
type Source = keyof typeof sources;
type Capture = { path?: string; image?: ImageData; result?: OcrResult; parsed?: ParsedReading };
type PhotoSlot = Source | `stored:${string}`;
type Captures = Partial<Record<PhotoSlot, Capture>>;
const photoLabel = (slot: PhotoSlot) => slot.startsWith('stored:') ? '補給照片' : sources[slot as Source];

function storedCaptures(row: EnergyLog | undefined, photos: ReturnType<typeof useRide>['data']['photos']): Captures {
  const captures: Captures = {};
  for (const path of row?.photoPaths ?? (row?.photoPath ? [row.photoPath] : [])) {
    const blob = photos.find(photo => photo.path === path)?.blob;
    const source = (Object.keys(sources) as Source[]).find(key => path.endsWith('-' + key + '.jpg') && !captures[key]);
    captures[source ?? `stored:${path}`] = { path, image: blob ? { blob, width: 0, height: 0 } : undefined };
  }
  return captures;
}

export function EnergyRoutes() {
  const { vehicle, root, data } = useRide();
  const [search] = useSearchParams();
  const editId = search.get('edit');
  const record = data.energy_logs.find(row => row.id === editId);
  return <Routes>
    <Route index element={editId && !record ? <Navigate replace to={root + '/energy/history'} /> :
      <EnergyEntry key={JSON.stringify([vehicle.id, editId, search.get('mode')])} record={record} />} />
    <Route path="confirm" element={<Navigate replace to={root + '/energy' + (search.toString() ? '?' + search.toString() : '')} />} />
    <Route path="history" element={<History />} />
  </Routes>;
}

function PhotoTile({ source, capture, expanded, disabled, open, remove, fuelTile }: {
  source: PhotoSlot; capture?: Capture; expanded: boolean; fuelTile: boolean; disabled: boolean; open: () => void; remove: () => void;
}) {
  const url = useObjectUrl(capture?.image?.blob);
  const label = photoLabel(source);
  return <div className="energy-photo-tile" data-stored={source.startsWith('stored:') || undefined}>
    <button type="button" className="energy-thumb" onClick={open} disabled={!capture && disabled}
      aria-label={capture ? label + '照片' : '加入' + label + '照片'} aria-pressed={capture ? expanded : undefined}>
      {url ? <img src={url} alt="" /> : <Icon name="camera" />}
      <span>{fuelTile && !capture ? '拍' + label : label}</span>
    </button>
    {capture && <button type="button" className="energy-photo-remove" aria-label={'移除' + label + '照片'}
      disabled={disabled} onClick={remove}><span aria-hidden="true">×</span></button>}
  </div>;
}

function PhotoViewer({ source, blob, close }: { source: PhotoSlot; blob: Blob; close: () => void }) {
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
  return <section className="energy-viewer" aria-label={photoLabel(source) + '照片預覽'}>
    <div className={'energy-viewer-image' + (zoom ? ' zoomed' : '')}
      onPointerDown={startDrag} onPointerMove={moveDrag} onLostPointerCapture={() => { drag.current = undefined; }}>
      {url && <img src={url} alt={photoLabel(source)} draggable={false} />}
    </div>
    <div className="energy-viewer-actions">
      <button type="button" onClick={() => setZoom(!zoom)}>{zoom ? '原始大小' : '放大 2 倍'}</button>
      <button type="button" onClick={close}>收起</button>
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
  const { vehicle, root, odometer, settings, data } = useRide();
  const [search] = useSearchParams();
  const mode = search.get('mode');
  const quick = !record && (mode === 'home' || mode === 'swap') ? mode : undefined;
  const [chargeMode, setChargeMode] = useState<keyof typeof chargeModes>(record ? record.chargeMode ?? 'ac' : quick ?? 'dc');
  const [kind, setKind] = useState<EnergyLog['kind']>(record?.kind ?? (quick || vehicle.powertrain === 'ev' ? 'charge' : 'fuel'));
  const showPhotos = kind === 'fuel' || Boolean(record) || !quick && !search.has('manual') && chargeMode !== 'home' && chargeMode !== 'swap';
  const [place, setPlace] = useState(record?.place ?? '');
  const [note, setNote] = useState(record?.note ?? '');
  const [full, setFull] = useState(record ? Boolean(record.full) : true);
  const [more, setMore] = useState(Boolean(record?.note || record?.dashEfficiency !== undefined));
  const [menu, setMenu] = useState<'fuel' | 'place'>();
  const [customPlace, setCustomPlace] = useState(false);
  const places = recentPlaces(data.energy_logs);
  const previousFuel = latestFuel(record ? data.energy_logs.filter(row =>
    row.id !== record.id && recordTime(row.at) < recordTime(record.at)) : data.energy_logs);
  const previousLiters = previousFuel?.liters;
  const previousAmount = previousFuel ? num(previousFuel.amount, 2) + ' 元' : '';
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
      at: taipei(new Date(recordTime(record.at))).slice(0, 16), odometer: record.odometer,
      amount: record.amount, liters: record.liters, unitPrice: record.unitPrice,
      dashEfficiency: record.dashEfficiency,
    };
    for (const field of Object.keys(values) as (keyof typeof values)[]) {
      const initial = values[field];
      if (initial !== undefined) form = editOcrField(form, field, String(initial));
    }
    return form;
  });
  const [captures, setCaptures] = useState<Captures>(() => storedCaptures(record, data.photos));
  const [expanded, setExpanded] = useState<PhotoSlot>();
  const [picking, setPicking] = useState<{ source: PhotoSlot }>();
  const picker = useRef<typeof picking>();
  const [progress, setProgress] = useState('');
  const [ocrMessage, setOcrMessage] = useState('');
  const navigate = useNavigate();
  const entry = root + '/energy';
  const visibleSources: PhotoSlot[] = (Object.keys(sources) as Source[])
    .filter(source => source !== 'pump' || kind === 'fuel' || vehicle.powertrain !== 'ev' || captures.pump);
  visibleSources.push(...(Object.keys(captures) as PhotoSlot[]).filter(slot => slot.startsWith('stored:')));
  const displayedPhoto = expanded ? captures[expanded] : undefined;

  function selectPhoto(source?: PhotoSlot) {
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
  const priorMileage = (at: string) =>
    previousMileage(mileageRecords(data, vehicle), at, record?.id);
  const originalAt = record ? taipei(new Date(recordTime(record.at))).slice(0, 16) : undefined;
  const at = record && atValue === originalAt ? record.at : atValue ? atValue + '+08:00' : '';
  const previous = at ? priorMileage(at) : undefined;
  const kmWarning = at && kmValue !== '' ? mileageWarning({ at, odometer: Number(kmValue) }, previous, vehicle.type) : undefined;
  const litersValue = Math.round(Number(inputs.values.liters ?? (record ? 0 : previousFuel?.liters ?? 0)) * 100) / 100;
  const priceValue = Math.round(Number(inputs.values.unitPrice ?? lastUnitPrice(data.energy_logs, fuel)) * 10) / 10;
  const previousPrice = chronological(data.energy_logs.filter(row =>
    !row.deletedAt && row.id !== record?.id && row.kind === 'fuel' && row.fuel === fuel &&
    row.unitPrice !== undefined && row.unitPrice > 0 && (!at || recordTime(row.at) <= recordTime(at)))).at(-1)?.unitPrice;
  const priceWarning = previousPrice && Math.abs(priceValue - previousPrice) / previousPrice > 0.2;
  const listTotal = priceValue * litersValue;
  const discount = fuelDiscount({
    liters: litersValue, unitPrice: priceValue,
    amount: amountValue === '' ? undefined : Number(amountValue),
  });
  const aboveListPrice = litersValue > 0 && amountValue !== '' && Number(amountValue) > listTotal + 1e-8;
  const discountWarning = '實付比牌價計算還高，請確認';
  function changeWheel(field: 'liters' | 'unitPrice', next: number) {
    setInputs(current => editOcrField(current, field, String(next)));
  }
  function applyPreviousFuel() {
    if (!previousFuel) return;
    setInputs(current => {
      let next = editOcrField(current, 'amount', String(previousFuel.amount));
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
      {inputs.filled[name] && <small id={'energy-ocr-' + name}>辨識，請確認</small>}
    </>;

  async function save(form: FormData) {
    const inputAt = value(form, 'at');
    const at = record && inputAt === originalAt
      ? record.at : fromInput(inputAt);
    const km = number(form, 'odometer') ?? odometer;
    const previous = priorMileage(at);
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
    if (paid === undefined) throw new Error('請填寫實付金額');
    if (kind === 'fuel' && (!liters || liters <= 0)) throw new Error('請填寫大於零的公升數');
    const checks = [warning];
    const { pumpAmount } = fuelDiscount({ liters, unitPrice });
    if (liters && unitPrice !== undefined && paid > unitPrice * liters + 1e-8) checks.push(discountWarning);
    const messages = checks.filter(Boolean);
    if (messages.length && !window.confirm(messages.join('\n') + '\n仍要儲存這筆紀錄？')) return;

    const attached = Object.entries(showPhotos ? captures : {}) as [PhotoSlot, Capture][];
    const photos: NonNullable<Bundle['photos']> = [];
    const photoPaths = attached.flatMap(([source, capture]) => {
      if (capture.path) return [capture.path];
      if (!capture.image) return [];
      const photo = photoRow(vehicle.id, capture.image.blob);
      if (!source.startsWith('stored:')) photo.path = photo.path.replace(/\.jpg$/, '-' + source + '.jpg');
      photos.push(photo);
      return [photo.path];
    });
    const saved: EnergyLog = {
      ...(record ? touch(record) : newRow(vehicle.id)), at, odometer: km, amount: paid, place: value(form, 'place'),
      note: value(form, 'note'), kind, photoPath: photoPaths[0], photoPaths, dashEfficiency: number(form, 'dashEfficiency'),
      fuel: kind === 'fuel' ? value(form, 'fuel') : undefined,
      liters, unitPrice, pumpAmount,
      full: kind === 'fuel' ? form.has('full') : undefined,
      chargeMode: kind === 'charge' ? chargeMode : undefined,
      kwh, socBefore: before, socAfter: after,
    };
    const bundle: Bundle = { energy_logs: [saved], photos, ocr_samples: [] };
    if (settings.learning) {
      for (const [source, capture] of attached) {
        if (capture.path || !capture.image || !capture.result || !capture.parsed || source.startsWith('stored:')) continue;
        const samplePhoto = photoRow(vehicle.id, capture.image.blob, true);
        const sample: OcrSample = {
          ...newRow(vehicle.id), photoPath: samplePhoto.path, source: source as Source, engine: capture.result.engine,
          width: capture.image.width, height: capture.image.height, blocks: capture.result.blocks,
          parsed: { ...capture.parsed },
          corrected: { at, odometer: km, amount: kind === 'fuel' && source === 'pump' ? pumpAmount : paid, liters, unitPrice },
        };
        bundle.ocr_samples?.push(sample);
        photos.push(samplePhoto);
      }
    }
    setSaving(true);
    try {
      await repo.save(bundle);
      navigate(entry + '/history');
    } finally {
      setSaving(false);
    }
  }
  const [deleting, setDeleting] = useState(false);
  const [saving, setSaving] = useState(false);
  async function removeRecord() {
    if (!record || saving || deleting || !window.confirm(kind === 'fuel' ? '刪除這筆加油紀錄？' : '刪除這筆充電紀錄？')) return;
    setDeleting(true);
    try {
      await repo.remove('energy_logs', record.id);
      navigate(entry + '/history');
    } catch {
      setDeleting(false);
      window.alert('刪除失敗，請重試');
    }
  }
  const photoPanel = <>
    <div className="energy-photo-row">
      {visibleSources.map(source => <PhotoTile key={source} source={source} capture={captures[source]} fuelTile={kind === 'fuel'}
        expanded={expanded === source} disabled={Boolean(progress)}
        open={() => captures[source]?.image ? setExpanded(expanded === source ? undefined : source) : selectPhoto(source)}
        remove={() => removePhoto(source)} />)}
      <button type="button" className="energy-recognize" onClick={() => void recognize()}
        disabled={Boolean(progress || picking) || !Object.values(captures).some(capture => capture?.image)}>辨識</button>
    </div>
    {expanded && displayedPhoto?.image && <>
      <PhotoViewer key={expanded} source={expanded} blob={displayedPhoto.image.blob} close={() => setExpanded(undefined)} />
      <button type="button" disabled={Boolean(progress)} onClick={() => selectPhoto(expanded)}>替換照片</button>
    </>}
    {picking && <Card>
      <div className="between"><h2>{photoLabel(picking.source)}</h2><button type="button" onClick={() => selectPhoto()}>取消</button></div>
      <PhotoPick key={picking.source} compact onPick={image => pick(picking, image)} />
    </Card>}
    <div role="status" className="energy-ocr-status">{progress || ocrMessage}</div>
  </>;

  return <Page title={kind === 'fuel' ? record ? '編輯加油' : '加油' :
    record ? '編輯能源補給' : vehicle.powertrain === 'ev' ? '充電紀錄' : '能源補給'}
    back={record ? entry + '/history' : root}
    action={<Link to={entry + '/history'}>紀錄與統計 ›</Link>}>
    {kind === 'charge' && showPhotos && photoPanel}
    {!record && (kind === 'charge' || vehicle.powertrain !== 'gas') && <nav className="segments" aria-label="補給輸入方式">
      {kind === 'charge' && <Link className="button" to={showPhotos ? entry + '?manual=1' : entry} onClick={() => {
        selectPhoto();
        if (!showPhotos && !quick && (chargeMode === 'home' || chargeMode === 'swap')) setChargeMode('dc');
      }}>{showPhotos ? '手動輸入' : '照片輸入'}</Link>}
      {vehicle.powertrain !== 'gas' && <>
        <Link className="button" to={entry + '?mode=home'} aria-current={quick === 'home' ? 'page' : undefined}>家用充電</Link>
        <Link className="button" to={entry + '?mode=swap'} aria-current={quick === 'swap' ? 'page' : undefined}>換電月租</Link>
      </>}
    </nav>}
    {vehicle.powertrain === 'phev' && <Segments options={{ fuel: '這次是加油', charge: '這次是充電' }} current={kind} change={changeKind} />}
    <Form save={save} disabled={deleting || (showPhotos && Boolean(progress || picking))}>
      {kind === 'fuel' ? <div className="fuel-entry">
        <div className="fuel-signs">
          <div className="sign price" data-fuel={fuel}
            onBlur={event => {
              if (!event.currentTarget.contains(event.relatedTarget)) setMenu(current => current === 'fuel' ? undefined : current);
            }}>
            <button type="button" className="sign-grade" aria-label={'換油品，目前 ' + (fuelOptions.find(option => option.value === fuel)?.label ?? fuel)}
              aria-expanded={menu === 'fuel'} onClick={() => setMenu(menu === 'fuel' ? undefined : 'fuel')}
              onKeyDown={event => { if (event.key === 'Escape') setMenu(undefined); }}>
              <b className={numericFuel ? 'sign-segments' : undefined}>{fuel === 'diesel' ? fuels.diesel : fuel === 'other' ? fuels.other : fuel}</b>
              <span aria-hidden="true">▾</span>
            </button>
            <input type="hidden" name="fuel" value={fuel} />
            <SignNumber label="牌價" name="unitPrice" value={priceValue} min={15} max={45.9} precision={1}
              filled={inputs.filled.unitPrice} onChange={next => changeWheel('unitPrice', next)} />
            <span className="sign-unit">元/公升</span>
            {menu === 'fuel' && <div className="fuel-menu">
              {fuelOptions.map(option => <button key={option.value} type="button" data-fuel={option.value}
                onClick={() => { changeFuel(option.value); setMenu(undefined); }}>{option.label}</button>)}
            </div>}
          </div>
          <div className="fuel-liter-row">
            <button type="button" className="fuel-previous" disabled={!previousFuel} onClick={applyPreviousFuel}
              aria-label={previousFuel
                ? '帶入上次加油：' + (previousLiters === undefined ? '' : previousLiters.toFixed(2) + ' 公升，') + previousAmount
                : undefined}>
              上次加
              <small>{previousFuel ? <>
                {previousLiters !== undefined && <>{previousLiters.toFixed(2)} L<br /></>}
                {previousAmount}
              </> : '尚無紀錄'}</small>
            </button>
            <div className="sign liter">
              <span className="sign-stripe" aria-hidden="true" />
              <SignNumber label="公升數" name="liters" value={litersValue} min={0} max={99.99} precision={2}
                filled={inputs.filled.liters} onChange={next => changeWheel('liters', next)} />
              <div className="sign-unit">
                <button type="button" className="sign-full" aria-label="加滿" aria-pressed={full} onClick={() => setFull(!full)}>
                  <span aria-hidden="true" />
                </button>
                公升
              </div>
              {full && <input type="hidden" name="full" value="on" />}
            </div>
          </div>
        </div>
        <p className="fuel-hint">點數字跳出鍵盤直接輸入，上下滑動可以微調</p>
        <div className="fuel-pair">
          <Field label="里程 km">
            {edit('odometer', kmValue, 'number', true, previous ? '上次 ' + num(previous.odometer, 0) : undefined)}
            {kmWarning && <small className="warning">{kmWarning}</small>}
          </Field>
          <Field label="實付金額（單據）">{edit('amount', amountValue, 'number', true)}</Field>
        </div>
        <div className="fuel-pair">
          {customPlace ? <Field label="地點（選填）">
            <input name="place" autoFocus value={place} onChange={event => setPlace(event.target.value)} />
          </Field> : <div className="field fuel-place"
            onBlur={event => {
              if (!event.currentTarget.contains(event.relatedTarget)) setMenu(current => current === 'place' ? undefined : current);
            }}>
            <span>地點（選填）</span>
            <button type="button" className="fuel-place-toggle" aria-label={'地點（選填） ' + place}
              aria-expanded={menu === 'place'} onClick={() => setMenu(menu === 'place' ? undefined : 'place')}
              onKeyDown={event => { if (event.key === 'Escape') setMenu(undefined); }}>
              <span>{place || '選擇地點'}</span><span aria-hidden="true">▾</span>
            </button>
            <input type="hidden" name="place" value={place} />
            {menu === 'place' && <div className="fuel-menu">
              {place && <button type="button" onClick={() => { setPlace(''); setMenu(undefined); }}>清除地點</button>}
              {places.map(name => <button key={name} type="button"
                onClick={() => { setPlace(name); setMenu(undefined); }}>{name}</button>)}
              <button type="button" onClick={() => { setCustomPlace(true); setMenu(undefined); }}>＋ 輸入新地點</button>
            </div>}
          </div>}
          <Field label="日期時間（自動）">{edit('at', atValue, 'datetime-local', true)}</Field>
        </div>
        <div className="fuel-result">
          {discount.effectiveUnitPrice === undefined || discount.discount === undefined ? <p>填入實付金額後會算出自助單價</p> :
            <p>牌價 {priceValue.toFixed(1)} → 自助 {(Number(amountValue) / litersValue).toFixed(1)} 元/L
              <span>・這次省 {num(discount.discount, 2)} 元</span></p>}
          {aboveListPrice && <small className="warning">{discountWarning}</small>}
          {priceWarning && <small className="warning">單價與上次同油品的紀錄相差超過 20%，請確認單價。</small>}
        </div>
        <button className="fuel-more" type="button" aria-expanded={more} onClick={() => setMore(!more)}>
          更多（車上油耗、備註）{more ? '▲' : '▼'}
        </button>
        <div className="fuel-pair fuel-extra" hidden={!more}>
          <Field label="車上顯示油耗 km/L">{edit('dashEfficiency', inputs.values.dashEfficiency ?? '')}</Field>
          <Field label="備註"><textarea name="note" value={note} onChange={event => setNote(event.target.value)} /></Field>
        </div>
        <section className="fuel-photos">
          <p>照片（選填，拍了可以按「辨識」自動填數字）</p>
          {photoPanel}
        </section>
      </div> : <>
        <Card><h2>共用欄位</h2>
          <Field label="日期時間">{edit('at', atValue, 'datetime-local', true)}</Field>
          <Field label="總里程（km）">
            {edit('odometer', kmValue, 'number', true)}
            {previous && <small>上次 {num(previous.odometer, 0)} km（{previous.at.slice(0, 10)}）</small>}
            {kmWarning && <small className="warning">{kmWarning}</small>}
          </Field>
          <Field label="實付金額（元）">{edit('amount', amountValue, 'number',
            !(chargeMode === 'home' && settings.homeRate !== undefined))}</Field>
          <Field label="地點"><input name="place" value={place} onChange={event => setPlace(event.target.value)} /></Field>
          <Field label="備註"><textarea name="note" value={note} onChange={event => setNote(event.target.value)} /></Field>
        </Card>
        <Card><h2>充電資料</h2>
          <Select label="充電方式" name="chargeMode" options={chargeModes} current={chargeMode} onChange={mode => {
            setChargeMode(mode);
            selectPhoto();
          }} />
          {chargeMode !== 'swap' && <>
            <Text label="度數（kWh）" name="kwh" type="number" initial={record?.kwh} />
            <div className="pair"><Text label="充電前（%）" name="before" type="number" initial={record?.socBefore} max={100} /><Text label="充電後（%）" name="after" type="number" initial={record?.socAfter} max={100} /></div>
          </>}
          {chargeMode === 'home' && settings.homeRate !== undefined && <small>金額留空時依 {settings.homeRate} 元／度計算；有電池容量時，也可用電量差估算度數。</small>}
        </Card>
        <Card><Field label="車上顯示電耗（km/kWh）">
          {edit('dashEfficiency', inputs.values.dashEfficiency ?? '')}
        </Field></Card>
      </>}
    </Form>
    {record && <button type="button" disabled={saving || deleting || Boolean(progress || picking)}
      onClick={() => void removeRecord()}>刪除這筆紀錄</button>}
  </Page>;
}

function Efficiency({ actual, dash, diff, unit }: { actual?: number; dash?: number; diff?: number; unit: string }) {
  const percent = diff === undefined ? undefined : Math.round(Math.abs(diff));
  return <div>
    <small>實際算出 <strong>{num(actual, 2)} {unit}</strong></small>
    <small>車上顯示 <strong>{num(dash, 2)} {unit}</strong></small>
    {percent !== undefined && <small>{percent === 0 ? '車上儀表差異 0%' :
      '車上儀表' + ((diff ?? 0) < 0 ? '少報 ' : '多報 ') + percent + '%'}</small>}
  </div>;
}

function History() {
  const { vehicle, root, data } = useRide();
  const [filter, setFilter] = useState<'energy' | 'service' | 'all'>('energy');
  const logs = data.energy_logs.filter(log => !vehicle.meterResetAt || log.at >= vehicle.meterResetAt);
  const stats = energyStats(logs);
  const month = today().slice(0, 7);
  const savings = fuelSavings(data.energy_logs, month.slice(0, 4));
  const monthCost = data.energy_logs.filter(row => row.at.startsWith(month)).reduce((sum, row) => sum + row.amount, 0);
  const rows = chronological([
    ...(filter !== 'service' ? data.energy_logs : []), ...(filter !== 'energy' ? [...data.services, ...data.adv_checks] : []),
  ]).reverse();
  return <Page title="紀錄與統計" back={root + '/energy'}>
    <Card className="energy-tone"><small>本月能源花費</small><strong className="big">{money(monthCost)}</strong>
      {vehicle.powertrain === 'phev' && <p>每公里綜合能源花費　<strong>{num(stats.perKm, 2)} 元/km</strong></p>}
      <div className="pair">
        {vehicle.powertrain !== 'ev' && <Efficiency actual={stats.kmPerLiter} dash={stats.dashKmPerLiter}
          diff={stats.dashFuelDiffPercent} unit="km/L" />}
        {vehicle.powertrain !== 'gas' && <Efficiency actual={stats.kmPerKwh} dash={stats.dashKmPerKwh}
          diff={stats.dashChargeDiffPercent} unit="km/kWh" />}
        {vehicle.powertrain !== 'phev' && <div><small>每公里花費</small><strong>{num(stats.perKm, 2)} 元</strong></div>}
      </div>
      {vehicle.powertrain !== 'ev' && <div className="pair">
        <div>今年加油共省 <strong>{money(savings.total)}</strong></div>
        <div>平均每公升省 <strong>{savings.perLiter?.toFixed(2) ?? '—'} 元</strong></div>
      </div>}
    </Card>
    <Segments options={{ energy: '能源', service: '保養', all: '全部' }} current={filter} change={setFilter} />
    {!rows.length && <Card>尚無紀錄</Card>}
    {rows.map(row => {
      const content = <>
        <div className="between"><strong>{showAt(row.at)}</strong><strong>{money(row.amount)}</strong></div>
        <span>{'kind' in row ? row.kind === 'fuel' ? [row.place, fuels[row.fuel as keyof typeof fuels], row.full ? '加滿' : '未加滿'].filter(Boolean).join('・') : chargeModes[row.chargeMode ?? 'ac'] : row.title}</span>
        <small>{num(row.odometer, 0)} km{'liters' in row && row.liters ? '・' + num(row.liters, 2) + ' L' : ''}{'kwh' in row && row.kwh ? '・' + num(row.kwh, 2) + ' kWh' : ''}</small>
        {row.note && <p>{row.note}</p>}
        {'kind' in row && (row.photoPaths ?? (row.photoPath ? [row.photoPath] : [])).map(path =>
          <StoredImage key={path} blob={data.photos.find(photo => photo.path === path)?.blob} alt="補給照片" />)}
      </>;
      return 'kind' in row
        ? <Link key={row.id} className="card"
          to={root + '/energy?edit=' + encodeURIComponent(row.id)}>{content}<small>編輯紀錄 ›</small></Link>
        : <Card key={row.id}>{content}</Card>;
    })}
  </Page>;
}
