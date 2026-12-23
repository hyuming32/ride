import { MeasureInput } from './measureInput';
import { useDisplayUnits } from './displayUnits';
import { useLocale as useUILanguage } from './locale';
import { SectionMenu } from './sectionMenu';
import { useState, type Dispatch, type SetStateAction } from 'react';
import { Link, Navigate, useLocation, useNavigate, useParams } from 'react-router-dom';
import { chronological, mileageWarning, previousMileage } from '../core/energy';
import { maintenanceRules, preTripItems } from '../core/maintenance';
import { reportTopics, showPeriod } from '../core/notes';
import { splitServiceTitle } from '../core/serviceTitle';
import { addMonths, fromInput, localInput, today } from '../core/time';
import { archiveCsv, download } from '../data/exchange';
import { actions, entryTypes, type Bundle, type Check, type CheckItem, type Note, type NoteEntry, type Photo, type Service, type Vehicle } from '../data/model';
import { photoRow, recordPhotoPaths } from '../data/photos';
import { newRow, repo, touch } from '../data/repo';
import { mileageRecords, useRide, type Dataset } from './context';
import { Card, Field, Form, num, number, Page, pairs, PhotoPick, Segments, Select, SaveNotice, showAt, StoredImage, Text, Toggle, value } from './shared';

const serviceItems = ['機油', '機油芯', '輪胎', '電瓶', '煞車', '濾芯', '冷氣', '雨刷', '燈泡'];
const hasReportNotes = (data: Dataset) => data.note_entries.some(entry => entry.inReport);
const linkedTopics = (data: Dataset, serviceId: string) => data.notes.filter(note =>
  data.note_entries.some(entry => entry.noteId === note.id && entry.serviceId === serviceId));

function confirmMileage(ride: ReturnType<typeof useRide>, row: { at: string; odometer: number }, excludeId?: string) {
  const previous = previousMileage(mileageRecords(ride.data, ride.vehicle), row.at, excludeId);
  const warning = mileageWarning(row, previous, ride.vehicle.type);
  return !warning || window.confirm(warning + '\n仍要儲存？');
}

type PhotoDraft = { path: string; photo?: Photo };

function RecordPhotos({ record, photos, alt }: {
  record: Pick<Service, 'photoPath' | 'photoPaths'>; photos: Photo[]; alt: string;
}) {
  const paths = recordPhotoPaths(record);
  return paths.length ? <span className="record-photos">
    {paths.map((path, index) => <StoredImage key={path} blob={photos.find(photo => photo.path === path)?.blob} alt={alt + ' ' + (index + 1)} />)}
  </span> : null;
}

function PhotoAttachments({ drafts, change, onBusyChange, disabled }: {
  drafts: PhotoDraft[]; change: Dispatch<SetStateAction<PhotoDraft[]>>;
  onBusyChange: (busy: boolean) => void; disabled: boolean;
}) {
  const { t } = useUILanguage();
  const { vehicle, data } = useRide();
  return <>
    {drafts.length > 0 && <div className="record-photos">
      {drafts.map(({ path, photo }, index) => <div className="record-photo" key={path}>
        <StoredImage blob={photo?.blob ?? data.photos.find(saved => saved.path === path)?.blob} alt={t('已選照片') + ' ' + (index + 1)} />
        <button type="button" disabled={disabled} aria-label={t('移除照片') + ' ' + (index + 1)}
          onClick={() => change(current => current.filter(draft => draft.path !== path))}>{t('移除照片')}</button>
      </div>)}
    </div>}
    <PhotoPick compact disabled={disabled} onBusyChange={onBusyChange} onPickMany={images => {
      const additions = images.map(image => photoRow(vehicle.id, image.blob));
      change(current => [...current, ...additions.map(photo => ({ path: photo.path, photo }))]);
    }} />
  </>;
}

export const serviceSections = {
  oil: { label: '機油／保養紀錄', keywords: ['機油', '潤滑油'], preset: '機油' },
  tires: { label: '輪胎管理', keywords: ['輪胎', '胎壓', '換胎', '補胎'], preset: '輪胎' },
  brakes: { label: '煞車系統', keywords: ['煞車', '剎車', '來令', '卡鉗', '碟盤'], preset: '煞車' },
  battery: { label: '電瓶紀錄', keywords: ['電瓶', '12v', '蓄電池'], preset: '電瓶' },
  filters: { label: '濾芯更換', keywords: ['濾芯', '濾心', '濾網', '機油芯', '機油心'], preset: '濾芯' },
  bulbs: { label: '燈泡', keywords: ['燈泡', '大燈', '頭燈', '尾燈', '方向燈', '煞車燈', '剎車燈', '霧燈', '倒車燈', '牌照燈', 'bulb', 'headlight', '電球'], preset: '燈泡' },
  aircon: { label: '冷氣', keywords: ['冷氣', '空調', '冷媒', '壓縮機', '蒸發器', '鼓風', 'エアコン'], preset: '冷氣' },
  repairs: { label: '維修／其他保養', keywords: [] },
} as const;

const sectionFor = (key: string, vehicle: Vehicle) =>
  !(key === 'oil' && vehicle.powertrain === 'ev') && !(key === 'aircon' && vehicle.type === 'moto');

export function Maintenance() {
  const { t: trUI } = useUILanguage();
  const { settings, vehicle, data } = useRide();
  return <SectionMenu title={trUI("保養")} icon="maintenance" items={[
    ...Object.entries(serviceSections).filter(([key]) => sectionFor(key, vehicle))
      .map(([key, section]) => ({ label: section.label, path: 'maintenance/category/' + key })),
    { label: '全部保養維修紀錄', path: 'maintenance/service' },
    { label: '車況筆記', path: 'maintenance/notes' },
    ...(settings.advanced ? [{ label: '進階保養', path: 'maintenance/advanced' }] : []),
    ...(settings.advanced || hasReportNotes(data) ? [{ label: '保養報告', path: 'maintenance/report' }] : []),
    { label: '行前檢查', path: 'maintenance/trip' },
  ]} />;
}

type ServiceSection = keyof typeof serviceSections;
const matchesSection = (title: string, section: ServiceSection) =>
  serviceSections[section].keywords.some(keyword => title.toLowerCase().includes(keyword));

export function ServicePage({ section }: { section?: ServiceSection } = {}) {
  const { t: trUI } = useUILanguage();
  const { root } = useRide();
  return <Page title={trUI(section ? serviceSections[section].label : '保養維修紀錄')} layout="card-list-page"
    back={root + '/maintenance'}><SaveNotice /><ServiceContent section={section} /></Page>;
}

function ServiceContent({ section }: { section?: ServiceSection }) {
  const { money, road } = useDisplayUnits();
  const { t: trUI } = useUILanguage();
  const { vehicle, data, root } = useRide();
  const [editing, setEditing] = useState<{ edit?: Service }>();
  const rows = chronological(data.services.filter(row => {
    if (!section) return true;
    if (section === 'repairs') return !(Object.keys(serviceSections) as ServiceSection[])
      .some(key => sectionFor(key, vehicle) && matchesSection(row.title, key));
    return matchesSection(row.title, section);
  })).reverse();
  const preset = section && section !== 'repairs' ? serviceSections[section].preset : undefined;
  return <>
    <button className="primary" onClick={() => setEditing(editing ? undefined : {})}>{editing ? trUI("收起表單") : trUI("＋ 新增保養維修")}</button>
    <Link className="fuel-import-link" to={root + '/maintenance/import'}>{trUI("📥 批次匯入過去保養紀錄")}</Link>
    {editing && <ServiceForm key={editing.edit?.id ?? 'new'} edit={editing.edit} preset={preset}
      close={() => setEditing(current => current === editing ? undefined : current)} />}
    {!rows.length && !editing && <Card>{trUI("尚無保養維修紀錄")}</Card>}
    {rows.length > 0 && <><h2 className="section-title">{trUI("保養維修紀錄")}</h2><small>{trUI("點一下可修改")}</small></>}
    {rows.map(row => <button type="button" key={row.id} className="card expense-row list-card" onClick={() => {
      setEditing({ edit: row });
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }}>
      <span className="between"><strong>{row.preTrip?trUI(row.title):row.title}</strong><strong>{money(row.amount)}</strong></span>
      <small>{[row.at.slice(0, 10), road(row.odometer), row.shop].filter(Boolean).join('・')}</small>
      {row.note && <small>{row.preTrip?row.note.split('、').map(s=>trUI(s)).join(' / '):row.note}</small>}
      {linkedTopics(data, row.id).map(note => <small key={note.id}>{trUI("車況筆記")}・{note.title}</small>)}
      <RecordPhotos record={row} photos={data.photos} alt={trUI("保養照片")} />
    </button>)}
  </>;
}

function ServiceForm({ edit, preset, close }: { edit?: Service; preset?: string; close: () => void }) {
  const { t: trUI } = useUILanguage();
  const ride = useRide();
  const { vehicle, odometer } = ride;
  const [attachments, setAttachments] = useState<PhotoDraft[]>(() => recordPhotoPaths(edit).map(path => ({ path })));
  const [readingPhotos, setReadingPhotos] = useState(false);
  const [busy, setBusy] = useState(false);
  const { picked, other } = splitServiceTitle(edit?.title ?? preset ?? '', serviceItems);
  async function save(form: FormData) {
    const title = [...form.getAll('preset').map(String), value(form, 'title')].filter(Boolean).join('、');
    if (!title) throw new Error('請選擇或輸入保養項目');
    const photoPaths = attachments.map(photo => photo.path);
    const date = value(form, 'at');
    const row: Service = {
      ...(edit ? touch(edit) : newRow(vehicle.id)), title, at: edit && edit.at.slice(0, 10) === date ? edit.at : date,
      odometer: number(form, 'odometer') ?? odometer,
      amount: number(form, 'amount') ?? 0, shop: value(form, 'shop'), note: value(form, 'note'), photoPath: photoPaths[0], photoPaths,
    };
    if (!confirmMileage(ride, row, edit?.id)) return;
    setBusy(true);
    try {
      await repo.save({ services: [row], photos: attachments.flatMap(({ photo }) => photo ? [photo] : []) });
      close();
    } finally { setBusy(false); }
  }
  async function remove() {
    if (!edit || busy || readingPhotos || !window.confirm('刪除這筆保養維修紀錄？')) return;
    setBusy(true);
    try {
      await repo.remove('services', edit.id);
      close();
    } catch { window.alert(trUI("刪除失敗，請重試")); }
    finally { setBusy(false); }
  }
  return <Form key={edit?.id ?? 'new'} save={save} disabled={busy || readingPhotos}>
    <Card><h2>{edit ? trUI("編輯保養維修") : trUI("這次做了什麼？")}</h2>
      <div className="wrap">{serviceItems.filter(item => picked.includes(item) || vehicle.powertrain !== 'ev' || !item.startsWith('機油')).map(item =>
        <label className="chip" key={item}><input type="checkbox" name="preset" value={item} defaultChecked={picked.includes(item)} />{trUI(item)}</label>)}</div>
      <Text label="其他項目" name="title" initial={other} />
      <Text label="日期" name="at" type="date" initial={edit?.at.slice(0, 10) ?? today()} required />
      <MeasureInput label="里程" measure="distance" name="odometer" initial={edit?.odometer ?? odometer} required />
      <MeasureInput label="金額" measure="money" name="amount" initial={edit?.amount} />
      <Text label="店家" name="shop" initial={edit?.shop} />
      <Field label="備註"><textarea name="note" defaultValue={edit?.note} /></Field>
      <PhotoAttachments drafts={attachments} change={setAttachments} onBusyChange={setReadingPhotos} disabled={busy || readingPhotos} />
      {edit && <button type="button" disabled={busy || readingPhotos} onClick={() => void remove()}>{trUI("刪除這筆紀錄")}</button>}
      <button type="button" disabled={busy} onClick={close}>{trUI("取消")}</button>
    </Card>
  </Form>;
}

export function NotesPage() {
  const { t: trUI } = useUILanguage();
  const { root } = useRide();
  return <Page title={trUI("車況筆記")} layout="card-list-page" back={root + '/maintenance'}><NotesContent /></Page>;
}

function NotesContent() {
  const { t: trUI } = useUILanguage();
  const { root, data } = useRide();
  const [filter, setFilter] = useState<'open' | 'resolved' | 'all'>('open');
  const [adding, setAdding] = useState(false);
  const navigate = useNavigate();
  const notes = chronological(data.notes).reverse().filter(note => filter === 'all' || note.resolved === (filter === 'resolved'));
  return <>
    <Segments options={{ open: '處理中', resolved: '已解決', all: '全部' }} current={filter} change={setFilter} />
    <button className="note-tone" onClick={() => setAdding(!adding)}>{adding ? trUI("收起新增表單") : trUI("＋ 新增主題")}</button>
    {adding && <NoteForm close={() => setAdding(false)} saved={note => navigate(root + '/maintenance/notes/' + note.id, { state: { created: true } })} />}
    {notes.map(note => <Link key={note.id} className="card note-tone list-card" to={root + '/maintenance/notes/' + note.id}>
      <div className="between"><strong>{note.title}</strong><span aria-hidden="true">›</span></div>
      <small>{showAt(note.at)}・{note.resolved ? trUI("已解決") : trUI("處理中")}・{data.note_entries.filter(entry => entry.noteId === note.id).length} {trUI("則")}</small>
    </Link>)}
    {!notes.length && !adding && <Card>{trUI("這裡還沒有車況筆記")}</Card>}
  </>;
}

function deletedPhotos(data: Dataset, paths: string[]): Photo[] {
  return data.photos.filter(photo => paths.includes(photo.path)).map(photo => {
    const next = touch(photo);
    return { ...next, blob: new Blob(), deletedAt: next.updatedAt };
  });
}

function NoteForm({ edit, close, saved, remove }: {
  edit?: Note; close: () => void; saved: (note: Note) => void; remove?: () => Promise<void>;
}) {
  const { t: trUI } = useUILanguage();
  const ride = useRide();
  const { vehicle, odometer } = ride;
  const [busy, setBusy] = useState(false);
  async function save(form: FormData) {
    const title = value(form, 'title');
    if (!title) throw new Error('請輸入主題');
    const at = value(form, 'at');
    const note: Note = { ...(edit ? touch(edit) : { ...newRow(vehicle.id), resolved: false }), title,
      at: edit && edit.at.slice(0, 16) === at ? edit.at : fromInput(at),
      odometer: number(form, 'odometer') ?? edit?.odometer ?? odometer, note: value(form, 'note') || undefined };
    if ((!edit || note.at !== edit.at || note.odometer !== edit.odometer) && !confirmMileage(ride, note, edit?.id)) return;
    setBusy(true);
    try {
      await repo.save({ notes: [note] });
      saved(note);
    } finally { setBusy(false); }
  }
  async function removeTopic() {
    setBusy(true);
    try { await remove?.(); }
    catch { window.alert(trUI("刪除失敗，請重試")); }
    finally { setBusy(false); }
  }
  return <Form save={save} disabled={busy}><Card>
    {edit && <h2>{trUI("編輯主題")}</h2>}
    <Text label="主題" name="title" initial={edit?.title} required />
    <Text label="發生時間" name="at" type="datetime-local" initial={edit?.at.slice(0, 16) ?? localInput()} required />
    <MeasureInput label="里程" measure="distance" name="odometer" initial={edit?.odometer ?? odometer} required />
    <Field label="備註"><textarea name="note" defaultValue={edit?.note} /></Field>
    {remove && <button type="button" disabled={busy} onClick={() => void removeTopic()}>{trUI("刪除這個主題")}</button>}
    <button type="button" disabled={busy} onClick={close}>{trUI("取消")}</button>
  </Card></Form>;
}

function NoteEntryForm({ note, edit, inReport, close }: { note: Note; edit?: NoteEntry; inReport: boolean; close: () => void }) {
  const { t: trUI } = useUILanguage();
  const { vehicle, data } = useRide();
  const [kind, setKind] = useState<keyof typeof entryTypes>(edit?.kind ?? 'symptom');
  const [attachments, setAttachments] = useState<PhotoDraft[]>(() => recordPhotoPaths(edit).map(path => ({ path })));
  const [readingPhotos, setReadingPhotos] = useState(false);
  const [saving, setSaving] = useState(false);
  const [serviceId, setServiceId] = useState(edit?.serviceId ?? '');
  const services = chronological([...data.services, ...data.adv_checks]).reverse();
  const servicePaid = (id: string) => !!services.find(row => row.id === id)?.amount;
  const [inCost, setInCost] = useState(edit?.amount ? !!edit.inCost : !servicePaid(serviceId));
  const removedPhotos = (kept: string[]) => deletedPhotos(data, recordPhotoPaths(edit).filter(path => !kept.includes(path)));
  async function save(form: FormData) {
    const content = value(form, 'content');
    if (!content) throw new Error('請輸入筆記內容');
    const at = fromInput(value(form, 'at'));
    const endAt = value(form, 'endAt') ? fromInput(value(form, 'endAt')) : undefined;
    if (endAt && endAt < at) throw new Error('結束時間不能早於開始時間');
    const amount = number(form, 'amount');
    const photoPaths = attachments.map(photo => photo.path);
    setSaving(true);
    try {
      await repo.save({ note_entries: [{
        ...(edit ? touch(edit) : newRow(vehicle.id)), noteId: note.id, kind, content, at, endAt, amount,
        inCost: amount ? inCost : undefined, inReport: form.has('inReport'),
        photoPath: photoPaths[0], photoPaths, serviceId: serviceId || undefined,
      }], photos: [...attachments.flatMap(({ photo }) => photo ? [photo] : []), ...removedPhotos(photoPaths)] });
      close();
    } finally { setSaving(false); }
  }
  async function remove() {
    if (!edit || saving || readingPhotos || !window.confirm(trUI("刪除這筆車況紀錄？"))) return;
    setSaving(true);
    try {
      const next = touch(edit);
      await repo.save({ note_entries: [{ ...next, deletedAt: next.updatedAt }], photos: removedPhotos([]) });
      close();
    } catch { window.alert(trUI("刪除失敗，請重試")); }
    finally { setSaving(false); }
  }
  return <Form save={save} disabled={readingPhotos || saving}>
    <Card><h2>{edit ? trUI("編輯筆記") : trUI("新增紀錄")}</h2>
      <Segments options={entryTypes} current={kind} change={setKind} />
      <Text label="開始時間" name="at" type="datetime-local" initial={edit?.at.slice(0, 16) ?? localInput()} required />
      <Text label="結束時間（可不填）" name="endAt" type="datetime-local" initial={edit?.endAt?.slice(0, 16)} />
      <Field label={entryTypes[kind]}><textarea name="content" required defaultValue={edit?.content} /></Field>
      <Field label="連到保養紀錄"><select value={serviceId} onChange={event => {
        setServiceId(event.target.value);
        setInCost(!servicePaid(event.target.value));
      }}><option value="">{trUI("無")}</option>
        {serviceId && !services.some(row => row.id === serviceId) && <option value={serviceId}>{trUI("紀錄已移除")}</option>}
        {services.map(row => <option key={row.id} value={row.id}>{row.at.slice(0, 10)}　{row.title}</option>)}
      </select></Field>
      <MeasureInput label="金額" measure="money" name="amount" initial={edit?.amount} />
      <Toggle label="計入養車成本" checked={inCost} onChange={setInCost} />
      {servicePaid(serviceId) && <small>{trUI("連結的保養紀錄已有金額，再計入會重複計算")}</small>}
      <Toggle label="納入保養報告" name="inReport" checked={edit ? !!edit.inReport : inReport} />
      <PhotoAttachments drafts={attachments} change={setAttachments} onBusyChange={setReadingPhotos} disabled={readingPhotos || saving} />
      <small>{trUI("照片只存在這台裝置，不會上傳雲端備份。")}</small>
      {edit && <button type="button" disabled={saving || readingPhotos} onClick={() => void remove()}>{trUI("刪除這筆紀錄")}</button>}
      <button type="button" disabled={saving} onClick={close}>{trUI("取消")}</button>
    </Card>
  </Form>;
}

export function NoteDetail() {
  const { money, road } = useDisplayUnits();
  const { t: trUI } = useUILanguage();
  const { root, data, settings } = useRide();
  const { noteId } = useParams();
  const location = useLocation();
  const navigate = useNavigate();
  const note = data.notes.find(row => row.id === noteId);
  const [editing, setEditing] = useState<string>();
  const [status, setStatus] = useState('');
  const back = root + '/maintenance' + (settings.advanced ? '/notes' : '/topics');
  // 剛建立的主題可能還沒讀進畫面，等資料更新，不要退回列表。
  if (!note && location.state?.created) return <Page title={trUI("車況筆記")} back={back}><p role="status">{trUI("讀取本機資料…")}</p></Page>;
  if (!note) return <Navigate to={back} replace />;
  const entries = chronological(data.note_entries.filter(row => row.noteId === note.id));
  const allInReport = entries.length > 0 && entries.every(entry => entry.inReport);
  const total = entries.reduce((sum, entry) => sum + (entry.amount ?? 0), 0);
  const update = (bundle: Bundle) => {
    setStatus('');
    void repo.save(bundle).catch(() => setStatus(trUI("更新失敗，請重試")));
  };
  const close = () => setEditing(undefined);
  async function removeTopic() {
    if (!note || !window.confirm(trUI("刪除這個主題？底下 {count} 則紀錄和照片會一起刪除。", { count: entries.length }))) return;
    const next = touch(note);
    await repo.save({
      notes: [{ ...next, deletedAt: next.updatedAt }],
      note_entries: entries.map(entry => { const row = touch(entry); return { ...row, deletedAt: row.updatedAt }; }),
      photos: deletedPhotos(data, entries.flatMap(recordPhotoPaths)),
    });
    navigate(back, { replace: true });
  }
  return <Page title={trUI("車況筆記")} back={back} layout="card-list-page">
    {editing === 'topic' ? <NoteForm edit={note} close={close} saved={close} remove={removeTopic} /> : <Card className="note-tone">
      <div className="between"><h2>{note.title}</h2><button type="button" onClick={() => setEditing('topic')}>{trUI("編輯")}</button></div>
      <small>{note.resolved ? trUI("已解決") : trUI("處理中")}・{showAt(note.at)}・{road(note.odometer)}</small>
      <small>{entries.length} {trUI("則")}{total > 0 && '・' + trUI("合計") + ' ' + money(total)}</small>
      {note.note && <p className="note-content">{note.note}</p>}
      <button onClick={() => update({ notes: [{ ...touch(note), resolved: !note.resolved }] })}>
        {note.resolved ? trUI("重新開啟") : trUI("標記已解決")}
      </button>
      {entries.length > 0 && <Toggle label="整個主題納入保養報告" checked={allInReport}
        onChange={inReport => update({ note_entries: entries.map(entry => ({ ...touch(entry), inReport })) })} />}
      {entries.some(entry => entry.inReport) && <Link className="button" to={root + '/maintenance/report'}>{trUI("查看保養報告")}</Link>}
      {status && <small role="alert">{status}</small>}
    </Card>}
    {entries.map(entry => entry.id === editing
      ? <NoteEntryForm key={entry.id} note={note} edit={entry} inReport={allInReport} close={close} />
      : <Card key={entry.id} className="list-card">
        <div className="between"><strong>{trUI(entryTypes[entry.kind])}</strong><small>{showPeriod(entry.at, entry.endAt)}</small></div>
        <p className="note-content">{entry.content}</p>
        {!!entry.amount && <div className="between"><strong>{money(entry.amount)}</strong><small>{entry.inCost ? trUI("已計入成本") : trUI("未計入成本")}</small></div>}
        <RecordPhotos record={entry} photos={data.photos} alt={trUI("車況照片")} />
        {entry.serviceId && <Link className="fuel-import-link" to={root + '/maintenance/service'}>{trUI("保養紀錄・")}{[...data.services, ...data.adv_checks].find(row => row.id === entry.serviceId)?.title ?? trUI("紀錄已移除")}</Link>}
        <div className="between"><small>{entry.inReport && trUI("已納入保養報告")}</small>
          <button type="button" onClick={() => setEditing(entry.id)}>{trUI("編輯")}</button></div>
      </Card>)}
    {editing === 'new'
      ? <NoteEntryForm note={note} inReport={allInReport} close={close} />
      : <button className="primary" onClick={() => setEditing('new')}>{trUI("＋ 新增紀錄")}</button>}
  </Page>;
}

type Draft = { id: string; system: string; name: string; hint?: string; ruleId?: string };
export function Advanced() {
  const { t: trUI } = useUILanguage();
  const ride = useRide();
  const { vehicle, root, settings, odometer, saveSettings } = ride;
  const navigate = useNavigate();
  const [custom, setCustom] = useState(settings.customChecks ?? []);
  const [picks, setPicks] = useState<Record<string, keyof typeof actions>>({});
  const [status, setStatus] = useState('');
  const drafts: Draft[] = maintenanceRules(vehicle).map(rule => ({
    id: rule.id, system: rule.system, name: rule.name, hint: rule.note, ruleId: rule.id,
  })).concat(custom.map((row, i) => ({
    id: 'custom-' + i, system: row.system, name: row.item, hint: '', ruleId: '',
  })));
  const groups = [...new Set(drafts.map(draft => draft.system))];
  if (!settings.advanced) return <Navigate to={root + '/maintenance'} replace />;
  async function save(form: FormData) {
    const row = {
      ...newRow(vehicle.id), at: value(form, 'at'), odometer: number(form, 'odometer') ?? odometer,
      title: '進階保養', amount: number(form, 'amount') ?? 0, shop: value(form, 'shop'), note: value(form, 'note'),
    };
    const details: CheckItem[] = drafts.flatMap(draft => {
      const action = picks[draft.id];
      if (!action || action === 'none') return [];
      const metrics = pairs(value(form, 'metrics-' + draft.id));
      const rotation = value(form, 'rotation-' + draft.id);
      if (rotation) metrics.push({ key: '調胎方式', value: rotation });
      if (/^tires_replace/.test(draft.id) && action === 'replace') metrics.push({ key: '換胎起算里程', value: String(row.odometer) });
      return [{ ...newRow(vehicle.id), checkId: row.id, system: draft.system, item: draft.name, ruleId: draft.ruleId,
        action, note: value(form, 'note-' + draft.id), metrics }];
    });
    if (!details.length) throw new Error('請至少選擇一項保養動作');
    if (!confirmMileage(ride, row)) return;
    await repo.save({ adv_checks: [row], adv_items: details });
    navigate(root + '/maintenance/report');
  }
  async function addCustom(system?: string) {
    const group = system ?? window.prompt(trUI("輸入自訂系統名稱"))?.trim();
    if (!group) return;
    const item = window.prompt(trUI("輸入自訂項目名稱"))?.trim();
    if (!item) return;
    if (drafts.some(row => row.system === group && row.name === item)) { setStatus(trUI("已有同名項目")); return; }
    const next = [...custom, { system: group, item }];
    try { await saveSettings({ ...settings, customChecks: next }); setCustom(next); setStatus(trUI("已新增自訂項目")); }
    catch { setStatus(trUI("新增自訂項目失敗，請重試")); }
  }
  return <Page title={trUI("進階保養")} layout="advanced-page" back={root + '/maintenance'} sub={trUI("依系統勾選這次施作的項目")}>
    <Form save={save} label="儲存這次保養">
      <Card>
        <Text label="日期" name="at" type="date" initial={today()} required />
        <MeasureInput label="里程" measure="distance" name="odometer" initial={odometer} required />
        <Text label="店家" name="shop" /><MeasureInput label="金額" measure="money" name="amount" />
        <Text label="備註" name="note" />
      </Card>
      {groups.map(group => <details className="card" key={group}><summary>{drafts.some(r=>r.ruleId && r.system===group)?trUI(group):group}</summary>
        {drafts.filter(draft => draft.system === group).map(draft => <div className="check-item" key={draft.id}>
          <strong>{draft.ruleId ? trUI(draft.name) : draft.name}</strong>
          <Select name={'action-' + draft.id} label="動作" options={actions} current={picks[draft.id] ?? 'none'} onChange={action => setPicks({ ...picks, [draft.id]: action })} />
          {picks[draft.id] && picks[draft.id] !== 'none' && <>
            <small>{trUI(draft.hint??'')}</small>
            <Text label="備註" name={'note-' + draft.id} />
            <Field label="量測值（每行一項，名稱=數值）"><textarea name={'metrics-' + draft.id}
              placeholder={/tire_/.test(draft.id) ? trUI("左前=2.5 mm") : /battery_inspect/.test(draft.id) ? trUI("12V 電壓=12.6 V") : trUI("數值=單位")} /></Field>
            {draft.id.includes('tire_rotation') && <Select label="調胎方式" name={'rotation-' + draft.id}
              options={{ '前後對調': '前後對調', '交叉對調': '交叉對調', '其他': '其他' }} />}
          </>}
        </div>)}
        <button type="button" onClick={() => void addCustom(group)}>{trUI("＋ 新增自訂項目")}</button>
      </details>)}
      <button type="button" onClick={() => void addCustom()}>{trUI("＋ 新增自訂系統")}</button>
      {status && <p role="status">{status}</p>}
      <Link className="button dark" to={root + '/maintenance/report'}>{trUI("已儲存的保養報告")}</Link>
    </Form>
  </Page>;
}

export function Report() {
  const { money, road } = useDisplayUnits();
  const { t: trUI } = useUILanguage();
  const ride = useRide();
  const { root, vehicle, settings, data } = ride;
  const [view, setView] = useState<'latest' | 'year' | 'item'>('latest');
  const [item, setItem] = useState('');
  const [edit, setEdit] = useState<Check>();
  const [busy, setBusy] = useState(false);
  async function save(form: FormData) {
    if (!edit) return;
    const date = value(form, 'at');
    const row: Check = {
      ...touch(edit), at: edit.at.slice(0, 10) === date ? edit.at : date,
      odometer: number(form, 'odometer') ?? edit.odometer,
      amount: number(form, 'amount') ?? 0, shop: value(form, 'shop'), note: value(form, 'note'),
    };
    if (!confirmMileage(ride, row, edit.id)) return;
    setBusy(true);
    try {
      await repo.save({ adv_checks: [row] });
      setEdit(undefined);
    } finally { setBusy(false); }
  }
  async function remove(row: Check) {
    if (busy || !window.confirm('刪除這次保養？')) return;
    setBusy(true);
    try {
      const markDeleted = <T extends Check | CheckItem,>(record: T) => {
        const next = touch(record);
        return { ...next, deletedAt: next.updatedAt };
      };
      const details = (await repo.list('adv_items', row.vehicleId)).filter(detail => detail.checkId === row.id);
      await repo.save({ adv_checks: [markDeleted(row)], adv_items: details.map(markDeleted) });
      if (edit?.id === row.id) setEdit(undefined);
    } catch { window.alert(trUI("刪除失敗，請重試")); }
    finally { setBusy(false); }
  }
  if (!settings.advanced && !hasReportNotes(data)) return <Navigate to={root + '/maintenance'} replace />;
  const checks = chronological(data.adv_checks).reverse();
  const options = [...new Set(data.adv_items.map(row => row.item))];
  const selected = options.includes(item) ? item : options[0];
  const shown = view === 'latest' ? checks.slice(0, 1) : view === 'year'
    ? checks.filter(row => row.at.startsWith(today().slice(0, 4))) :
    checks.filter(row => data.adv_items.some(detail => detail.checkId === row.id && detail.item === selected));
  const topics = view === 'item' ? [] : reportTopics(data.notes, data.note_entries, view === 'year' ? today().slice(0, 4) : undefined);
  const rules = new Map(maintenanceRules(vehicle).map(rule => [rule.id, rule]));
  return <Page title={trUI("保養報告")} layout="card-list-page" back={root + '/maintenance'}>
    <Segments options={{ latest: '這次', year: '今年', item: '項目歷史' }} current={view} change={setView} />
    {view === 'item' && options.length > 0 && <Select name="item" label="保養項目" options={Object.fromEntries(options.map(text => [text, text]))}
      current={selected} onChange={setItem} />}
    {!shown.length && !topics.length && <Card>{trUI("這個範圍內沒有保養報告")}</Card>}
    {shown.map(row => <Card className="dark list-card" key={row.id}>
      <h2>{vehicle.name}</h2><small>{row.at.slice(0, 10)}・{road(row.odometer)}・{money(row.amount)}{row.shop ? '・' + row.shop : ''}</small>
      {row.note && <p>{row.note}</p>}
      <div className="wrap">
        <button type="button" disabled={busy} onClick={() => setEdit(row)}>{trUI("編輯")}</button>
        <button type="button" disabled={busy} onClick={() => void remove(row)}>{trUI("刪除這次保養")}</button>
      </div>
      {edit?.id === row.id && <Form key={row.id} save={save} disabled={busy}>
        <Text label="日期" name="at" type="date" initial={edit.at.slice(0, 10)} required />
        <MeasureInput label="里程" measure="distance" name="odometer" initial={edit.odometer} required />
        <MeasureInput label="金額" measure="money" name="amount" initial={edit.amount} />
        <Text label="店家" name="shop" initial={edit.shop} />
        <Field label="備註"><textarea name="note" defaultValue={edit.note} /></Field>
        <button type="button" disabled={busy} onClick={() => setEdit(undefined)}>{trUI("取消")}</button>
      </Form>}
      {data.adv_items.filter(detail => detail.checkId === row.id && (view !== 'item' || detail.item === selected)).map(detail => {
        const rule = rules.get(detail.ruleId ?? '');
        return <div className="report-item" key={detail.id}>
          <small>{detail.ruleId?trUI(detail.system):detail.system}</small><strong>{trUI(actions[detail.action])}・{detail.ruleId?trUI(detail.item):detail.item}</strong>
          {detail.note && <p>{detail.note}</p>}
          {detail.metrics.map(metric => <small key={metric.key}>{metric.key}　{metric.value}</small>)}
          {rule && (rule.intervalKm || rule.intervalMonths) && <small>{trUI("下次約")} {[
            rule.intervalKm ? road(row.odometer + rule.intervalKm) : '',
            rule.intervalMonths ? addMonths(row.at, rule.intervalMonths) : '',
          ].filter(Boolean).join(' 或 ')}</small>}
        </div>;
      })}
    </Card>)}
    {topics.length > 0 && <h2 className="section-title">{trUI("車況紀錄")}</h2>}
    {topics.map(({ note, entries }) => <Card className="dark list-card" key={note.id}>
      <h2>{note.title}</h2><small>{note.resolved ? trUI("已解決") : trUI("處理中")}・{showAt(note.at)}・{road(note.odometer)}</small>
      {note.note && <p className="note-content">{note.note}</p>}
      {entries.map(entry => <div className="report-item" key={entry.id}>
        <small>{trUI(entryTypes[entry.kind])}・{showPeriod(entry.at, entry.endAt)}</small>
        <p className="note-content">{entry.content}</p>
        {!!entry.amount && <small>{money(entry.amount)}</small>}
        <RecordPhotos record={entry} photos={data.photos} alt={trUI("車況照片")} />
      </div>)}
      <Link className="button" to={root + '/maintenance/notes/' + note.id}>{trUI("查看車況筆記")}</Link>
    </Card>)}
    {topics.length > 0 && <button onClick={() => download('notes.csv', archiveCsv('notes', {
      notes: topics.map(topic => topic.note), note_entries: topics.flatMap(topic => topic.entries),
    }), 'text/csv;charset=utf-8')}>{trUI("匯出車況紀錄 CSV")}</button>}
    <button onClick={() => download('adv_checks.csv', archiveCsv('adv_checks', {
      adv_checks: shown, adv_items: data.adv_items.filter(row => shown.some(check => check.id === row.checkId) && (view !== 'item' || row.item === selected)),
    }), 'text/csv;charset=utf-8')}>{trUI("匯出 CSV")}</button>
    <button onClick={() => window.print()}>{trUI("列印／儲存 PDF")}</button>
  </Page>;
}

export function Trip() {
  const { t: trUI } = useUILanguage();
  const { root, vehicle, odometer } = useRide();
  const [done, setDone] = useState<string[]>([]);
  const navigate = useNavigate();
  const items = preTripItems(vehicle);
  return <Page title={trUI("行前檢查")} layout="form-page" back={root + '/maintenance'} sub={vehicle.powertrain === 'ev' ? trUI("三電與行車安全") : trUI("五油三水與行車安全")}>
    <Card>{items.map(item => <Toggle key={item.id} label={item.name} checked={done.includes(item.id)}
      onChange={checked => setDone(checked ? [...done, item.id] : done.filter(id => id !== item.id))} />)}</Card>
    <Form label="儲存零元檢查紀錄" save={async () => {
      if (!done.length) throw new Error('請先勾選已檢查的項目');
      await repo.save({ services: [{
        ...newRow(vehicle.id), title: '行前檢查', preTrip: true, at: today(), odometer, amount: 0, shop: '',
        note: items.filter(item => done.includes(item.id)).map(item => item.name).join('、'),
      }] });
      navigate(root + '/maintenance');
    }} />
  </Page>;
}
