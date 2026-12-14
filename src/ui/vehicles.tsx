import { MeasureInput } from './measureInput';
import { useDisplayUnits } from './displayUnits';
import { useLocale as useUILanguage } from './locale';
import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { fromInput, localInput } from '../core/time';
import { download, exportZip, importZip } from '../data/exchange';
import type { Photo, Vehicle } from '../data/model';
import { photoRow, type ImageData } from '../data/photos';
import { newRow, repo, touch } from '../data/repo';
import { driveAvailable, rememberLocalExport, restoreAll, signIn } from '../sync/drive';
import { useRide } from './context';
import { SpecList } from './specs';
import { Card, Field, Form, Icon, Page, PhotoPick, Segments, Select, Text, fuels, num, number, powers, useObjectUrl, value, vehicleTypes } from './shared';

function VehicleCard({ vehicle, photo }: { vehicle: Vehicle; photo?: Photo }) {
  const { road } = useDisplayUnits();
  const { t: trUI } = useUILanguage();
  const url = useObjectUrl(photo?.blob);
  return <Link className="vehicle-card list-card" to={'/v/' + vehicle.id}>
    <div className="vehicle-image">{url ? <img src={url} alt={vehicle.name + trUI("的車輛照片")} /> : <Icon name="car" />}</div>
    <div className="vehicle-caption"><div><strong>{vehicle.name}</strong><small>{[vehicle.plate, trUI(vehicleTypes[vehicle.type]), road(vehicle.odometer)].filter(Boolean).join('・')}</small></div><span aria-hidden="true">›</span></div>
  </Link>;
}

export function Vehicles({ vehicles, photos }: { vehicles: Vehicle[]; photos: Photo[] }) {
  const { t: trUI } = useUILanguage();
  const [restoring, setRestoring] = useState(false);
  const [error, setError] = useState('');
  async function restore(operation: () => Promise<number>) {
    setRestoring(true);
    setError('');
    try {
      if (!await operation()) setError(trUI("找不到可還原的車輛備份"));
    }
    catch (error) { setError(error instanceof Error ? error.message : trUI("還原失敗，請重試")); }
    finally { setRestoring(false); }
  }
  return <Page title={trUI("選擇車輛")} sub={trUI("點選車輛查看維護紀錄")} layout="card-list-page">
    {vehicles.map(vehicle => <VehicleCard key={vehicle.id} vehicle={vehicle} photo={photos.find(photo => photo.path === vehicle.photoPath)} />)}
    <Link className="button primary" to="/vehicles/new">{trUI("＋ 拍照新增車輛")}</Link>
    {!vehicles.length && <Card><h2>{trUI("還原車輛")}</h2>
      <label className="upload button">{trUI("匯入車輛備份 ZIP")}<input type="file" accept=".zip,application/zip" disabled={restoring}
        onChange={event => {
          const file = event.target.files?.[0];
          event.target.value = '';
          if (file) void restore(() => importZip(repo, file));
        }} /></label>
      {driveAvailable() && <button type="button" disabled={restoring} onClick={() => {
        if (window.confirm(trUI("從雲端硬碟還原所有車輛？相同紀錄會以較新的版本為準。"))) {
          void restore(async () => { await signIn(); return restoreAll(repo); });
        }
      }}>{trUI("從雲端硬碟還原")}</button>}
      {restoring && <p role="status">{trUI("還原中…")}</p>}
      {error && <p className="warning" role="alert">{error}</p>}
    </Card>}
  </Page>;
}

export function VehicleEditor({ existing, photo, back }: { existing?: Vehicle; photo?: Photo; back: string }) {
  const { t: trUI } = useUILanguage();
  const navigate = useNavigate();
  const [type, setType] = useState(existing?.type ?? 'car');
  const [powertrain, setPowertrain] = useState(existing?.powertrain ?? 'gas');
  const [image, setImage] = useState<ImageData>();
  const [specs, setSpecs] = useState(existing?.specs ?? []);
  const [deleteConfirmation, setDeleteConfirmation] = useState('');
  const [task, setTask] = useState<'export' | 'delete'>();
  const [error, setError] = useState('');
  async function runTask(kind: 'export' | 'delete', operation: () => Promise<void>) {
    setTask(kind);
    setError('');
    try { await operation(); }
    catch (error) { setError(error instanceof Error ? error.message : trUI("處理失敗，請重試")); }
    finally { setTask(undefined); }
  }
  async function save(data: FormData) {
    const row = existing ? touch(existing) : newRow();
    const picture = image ? photoRow(row.vehicleId, image.blob) : undefined;
    const reset = value(data, 'meterResetAt');
    const vehicle: Vehicle = {
      ...row, name: value(data, 'name'), plate: value(data, 'plate'), type, powertrain,
      odometer: number(data, 'odometer') ?? 0, displacementCc: powertrain !== 'ev' ? number(data, 'cc') : undefined,
      manufactureMonth: value(data, 'month') || undefined, firstRegisteredOn: value(data, 'registered') || undefined,
      purchasedOn: value(data, 'purchased') || existing?.purchasedOn,
      purchasePrice: number(data, 'purchasePrice'),
      purchaseCondition: (value(data, 'purchaseCondition') || undefined) as Vehicle['purchaseCondition'],
      valuations: existing?.valuations,
      defaultFuel: powertrain !== 'ev' ? value(data, 'fuel') : undefined,
      tankLiters: powertrain !== 'ev' ? number(data, 'tank') : undefined,
      batteryKwh: powertrain !== 'gas' ? number(data, 'battery') : undefined,
      photoPath: picture?.path ?? existing?.photoPath, specs,
      horsepower: number(data, 'hp'), weightKg: number(data, 'weight'),
      warrantyEndsOn: value(data, 'warranty'), warrantyEndsKm: number(data, 'warrantyKm'),
      batteryWarrantyEndsOn: value(data, 'batteryWarranty'), batteryWarrantyEndsKm: number(data, 'batteryWarrantyKm'),
      recallNote: value(data, 'recall'),
      meterResetAt: reset ? fromInput(reset) : undefined,
      meterResetKm: reset ? number(data, 'meterResetKm') ?? 0 : undefined,
    };
    if (!vehicle.name) throw new Error('請輸入車輛名稱');
    await repo.save({ vehicles: [vehicle], photos: picture ? [picture] : [] });
    navigate('/v/' + vehicle.id);
  }
  return <Page title={existing ? trUI("車輛資料與規格") : trUI("新增車輛")} back={back} layout="form-page">
    <Form save={save} label="儲存車輛" disabled={!!task}>
      <Card><PhotoPick onPick={setImage} blob={image?.blob ?? photo?.blob} /></Card>
      <Card><Segments options={vehicleTypes} current={type} change={setType} />
        <Field label="動力"><span /></Field><Segments options={powers} current={powertrain} change={setPowertrain} />
        <Text label="名稱" name="name" initial={existing?.name} required />
        <Text label="車牌" name="plate" initial={existing?.plate} />
        <MeasureInput label="里程" measure="distance" name="odometer" initial={existing?.odometer} required />
        {powertrain !== 'ev' && <Text label="排氣量（cc）" name="cc" type="number" initial={existing?.displacementCc} />}
        <Text label="出廠年月" name="month" type="month" initial={existing?.manufactureMonth} />
        <Text label="初領牌日" name="registered" type="date" initial={existing?.firstRegisteredOn} />
        <Text label="購車日" name="purchased" type="date" initial={existing?.purchasedOn} />
        <MeasureInput label="購車價格" measure="money" name="purchasePrice" initial={existing?.purchasePrice} />
        <Select label="購入車況（折舊模式）" name="purchaseCondition" options={{ '': '尚未選擇', new: '新車購入（當年實際跌價）', used: '中古車購入（平均年攤提）' }} initial={existing?.purchaseCondition ?? ''} />
      </Card>
      {existing && <Card><h2>{trUI("車輛規格")}</h2>
        {powertrain !== 'ev' && <><Select label="預設油品" name="fuel" options={fuels} initial={existing.defaultFuel || '95'} />
          <MeasureInput label="油箱容量" measure="volume" name="tank" initial={existing.tankLiters} /></>}
        {powertrain !== 'gas' && <Text label="電池容量（kWh）" name="battery" type="number" initial={existing.batteryKwh} />}
        <div className="pair"><Text label="最大馬力" name="hp" type="number" initial={existing.horsepower} />
          <Text label="車重（kg）" name="weight" type="number" initial={existing.weightKg} /></div>
        <SpecList specs={specs} onChange={setSpecs} />
      </Card>}
      {existing && <Card><h2>{trUI("保固與儀表")}</h2>
        <Text label="整車保固到期日" name="warranty" type="date" initial={existing.warrantyEndsOn} />
        <MeasureInput label="整車保固到期里程" measure="distance" name="warrantyKm" initial={existing.warrantyEndsKm} />
        {powertrain !== 'gas' && <><Text label="電池保固到期日" name="batteryWarranty" type="date" initial={existing.batteryWarrantyEndsOn} />
          <MeasureInput label="電池保固到期里程" measure="distance" name="batteryWarrantyKm" initial={existing.batteryWarrantyEndsKm} /></>}
        <Text label="原廠召回備註" name="recall" initial={existing.recallNote} />
        <Text label="更換儀表時間" name="meterResetAt" type="datetime-local" initial={existing.meterResetAt?.slice(0, 16)} />
        <MeasureInput label="更換後起始里程" measure="distance" name="meterResetKm" initial={existing.meterResetKm} />
        <button type="button" onClick={event => {
          const input = event.currentTarget.form?.elements.namedItem('meterResetAt');
          if (input instanceof HTMLInputElement) input.value = localInput();
        }}>{trUI("以現在時間記錄儀表更換")}</button>
      </Card>}
    </Form>
    {existing && <Card><h2>{trUI("刪除車輛")}</h2>
      <p>{trUI("刪除後，這台車的加油、充電、保養、筆記、費用、照片等所有紀錄都會一起刪除。建議先匯出備份，之後可用『匯入車輛備份 ZIP』或雲端還原找回。")}</p>
      <button type="button" disabled={!!task} onClick={() => void runTask('export', async () => {
        const zip = await exportZip(repo, existing.id);
        download('ridewell-' + existing.id + '.zip', Uint8Array.from(zip).buffer, 'application/zip');
        rememberLocalExport(existing.id);
      })}>{task === 'export' ? trUI("匯出中…") : trUI("先匯出備份 ZIP")}</button>
      <Field label="請輸入「確認刪除」以啟用刪除">
        <input type="text" placeholder={trUI("確認刪除")} autoComplete="off" value={deleteConfirmation}
          onChange={event => setDeleteConfirmation(event.target.value)} />
      </Field>
      <button type="button" className="danger" disabled={!!task || deleteConfirmation.trim() !== trUI('確認刪除') || !deleteConfirmation.trim()} onClick={() => void runTask('delete', async () => {
        await repo.removeVehicle(existing.id);
        navigate('/vehicles', { replace: true });
      })}>{task === 'delete' ? trUI("刪除中…") : trUI("刪除這台車")}</button>
      {error && <p className="warning" role="alert">{error}</p>}
    </Card>}
  </Page>;
}

export function VehicleSettings() {
  const { vehicle, data, root } = useRide();
  return <VehicleEditor existing={vehicle} photo={data.photos.find(photo => photo.path === vehicle.photoPath)} back={root + '/settings'} />;
}
