import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { fromInput, localInput } from '../core/time';
import type { Photo, Vehicle } from '../data/model';
import { photoRow, type ImageData } from '../data/photos';
import { newRow, repo, touch } from '../data/repo';
import { useRide } from './context';
import { Card, Field, Form, Icon, Page, PhotoPick, Segments, Select, Text, fuels, num, number, pairs, powers, unpairs, useObjectUrl, value, vehicleTypes } from './shared';

function VehicleCard({ vehicle, photo }: { vehicle: Vehicle; photo?: Photo }) {
  const url = useObjectUrl(photo?.blob);
  return <Link className="vehicle-card" to={'/v/' + vehicle.id}>
    <div className="vehicle-image">{url ? <img src={url} alt={vehicle.name + '的車輛照片'} /> : <Icon name="car" />}</div>
    <div className="vehicle-caption"><div><strong>{vehicle.name}</strong><small>{[vehicle.plate, vehicleTypes[vehicle.type], num(vehicle.odometer, 0) + ' km'].filter(Boolean).join('・')}</small></div><span aria-hidden="true">›</span></div>
  </Link>;
}

export function Vehicles({ vehicles, photos }: { vehicles: Vehicle[]; photos: Photo[] }) {
  return <Page title="選擇車輛" sub="點選車輛查看維護紀錄">
    {vehicles.map(vehicle => <VehicleCard key={vehicle.id} vehicle={vehicle} photo={photos.find(photo => photo.path === vehicle.photoPath)} />)}
    <Link className="button primary" to="/vehicles/new">＋ 拍照新增車輛</Link>
  </Page>;
}

export function VehicleEditor({ existing, photo, back }: { existing?: Vehicle; photo?: Photo; back: string }) {
  const navigate = useNavigate();
  const [type, setType] = useState(existing?.type ?? 'car');
  const [powertrain, setPowertrain] = useState(existing?.powertrain ?? 'gas');
  const [image, setImage] = useState<ImageData>();
  const [specs, setSpecs] = useState(unpairs(existing?.specs));
  async function save(data: FormData) {
    const row = existing ? touch(existing) : newRow();
    const picture = image ? photoRow(row.vehicleId, image.blob) : undefined;
    const reset = value(data, 'meterResetAt');
    const vehicle: Vehicle = {
      ...row, name: value(data, 'name'), plate: value(data, 'plate'), type, powertrain,
      odometer: number(data, 'odometer') ?? 0, displacementCc: powertrain !== 'ev' ? number(data, 'cc') : undefined,
      manufactureMonth: value(data, 'month') || undefined, firstRegisteredOn: value(data, 'registered') || undefined,
      purchasedOn: value(data, 'purchased') || existing?.purchasedOn,
      defaultFuel: powertrain !== 'ev' ? value(data, 'fuel') : undefined,
      tankLiters: powertrain !== 'ev' ? number(data, 'tank') : undefined,
      batteryKwh: powertrain !== 'gas' ? number(data, 'battery') : undefined,
      photoPath: picture?.path ?? existing?.photoPath, specs: pairs(specs),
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
  return <Page title={existing ? '車輛資料與規格' : '新增車輛'} back={back}>
    <Form save={save} label="儲存車輛">
      <Card><PhotoPick onPick={setImage} blob={image?.blob ?? photo?.blob} /></Card>
      <Card><Segments options={vehicleTypes} current={type} change={setType} />
        <Field label="動力"><span /></Field><Segments options={powers} current={powertrain} change={setPowertrain} />
        <Text label="名稱" name="name" initial={existing?.name} required />
        <Text label="車牌" name="plate" initial={existing?.plate} />
        <Text label={existing ? '建檔里程（km）' : '目前里程（km）'} name="odometer" type="number" initial={existing?.odometer} required />
        {powertrain !== 'ev' && <Text label="排氣量（cc）" name="cc" type="number" initial={existing?.displacementCc} />}
        <Text label="出廠年月" name="month" type="month" initial={existing?.manufactureMonth} />
        <Text label="初領牌日" name="registered" type="date" initial={existing?.firstRegisteredOn} />
        <Text label="購車日" name="purchased" type="date" initial={existing?.purchasedOn} />
      </Card>
      {existing && <Card><h2>車輛規格</h2>
        {powertrain !== 'ev' && <><Select label="預設油品" name="fuel" options={fuels} initial={existing.defaultFuel || '95'} />
          <Text label="油箱容量（公升）" name="tank" type="number" initial={existing.tankLiters} /></>}
        {powertrain !== 'gas' && <Text label="電池容量（kWh）" name="battery" type="number" initial={existing.batteryKwh} />}
        <div className="pair"><Text label="最大馬力" name="hp" type="number" initial={existing.horsepower} />
          <Text label="車重（kg）" name="weight" type="number" initial={existing.weightKg} /></div>
        <Field label="自訂規格（每行一項，欄位=內容）"><textarea value={specs} onChange={event => setSpecs(event.target.value)} /></Field>
        <div className="wrap">{['機油規格', '雨刷尺寸', '電瓶型號', '胎壓建議值'].map(key =>
          <button key={key} type="button" onClick={() => setSpecs(current => [current, key + '='].filter(Boolean).join('\n'))}>＋ {key}</button>)}</div>
      </Card>}
      {existing && <Card><h2>保固與儀表</h2>
        <Text label="整車保固到期日" name="warranty" type="date" initial={existing.warrantyEndsOn} />
        <Text label="整車保固到期里程" name="warrantyKm" type="number" initial={existing.warrantyEndsKm} />
        {powertrain !== 'gas' && <><Text label="電池保固到期日" name="batteryWarranty" type="date" initial={existing.batteryWarrantyEndsOn} />
          <Text label="電池保固到期里程" name="batteryWarrantyKm" type="number" initial={existing.batteryWarrantyEndsKm} /></>}
        <Text label="原廠召回備註" name="recall" initial={existing.recallNote} />
        <Text label="更換儀表時間" name="meterResetAt" type="datetime-local" initial={existing.meterResetAt?.slice(0, 16)} />
        <Text label="更換後起始里程" name="meterResetKm" type="number" initial={existing.meterResetKm} />
        <button type="button" onClick={event => {
          const input = event.currentTarget.form?.elements.namedItem('meterResetAt');
          if (input instanceof HTMLInputElement) input.value = localInput();
        }}>以現在時間記錄儀表更換</button>
      </Card>}
    </Form>
  </Page>;
}

export function VehicleSettings() {
  const { vehicle, data, root } = useRide();
  return <VehicleEditor existing={vehicle} photo={data.photos.find(photo => photo.path === vehicle.photoPath)} back={root + '/settings'} />;
}
