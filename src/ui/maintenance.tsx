import { useState } from 'react';
import { Link, Navigate, useNavigate, useParams } from 'react-router-dom';
import { chronological, mileageWarning, previousMileage } from '../core/energy';
import { maintenanceRules, preTripItems } from '../core/maintenance';
import { splitServiceTitle } from '../core/serviceTitle';
import { addMonths, fromInput, localInput, today } from '../core/time';
import { archiveCsv, download } from '../data/exchange';
import { actions, entryTypes, type Check, type CheckItem, type Note, type Service } from '../data/model';
import { photoRow, type ImageData } from '../data/photos';
import { newRow, repo, touch } from '../data/repo';
import { mileageRecords, useRide } from './context';
import { Card, Field, Form, money, num, number, Page, pairs, PhotoPick, Segments, Select, SaveNotice, showAt, StoredImage, Text, Toggle, value } from './shared';

const serviceItems = ['機油', '機油芯', '輪胎', '電瓶', '煞車', '濾芯', '冷氣', '雨刷'];
function confirmMileage(ride: ReturnType<typeof useRide>, row: { at: string; odometer: number }, excludeId?: string) {
  const previous = previousMileage(mileageRecords(ride.data, ride.vehicle), row.at, excludeId);
  const warning = mileageWarning(row, previous, ride.vehicle.type);
  return !warning || window.confirm(warning + '\n仍要儲存？');
}

export function Maintenance({ initial = 'service' }: { initial?: 'service' | 'notes' }) {
  const { settings, root } = useRide();
  const [tab, setTab] = useState(initial);
  return <Page title="保養" back={root} layout="card-list-page maintenance-page">
    {settings.advanced ? <>
      <Link className="button maintenance-tone" to={root + '/maintenance/service'}>保養維修紀錄 ›</Link>
      <Link className="fuel-import-link" to={root + '/maintenance/import'}>📥 批次匯入過去保養紀錄</Link>
      <Link className="button note-tone" to={root + '/maintenance/notes'}>車況筆記 ›</Link>
      <Link className="button maintenance-tone" to={root + '/maintenance/advanced'}>進階保養 ›</Link>
      <Link className="button dark" to={root + '/maintenance/report'}>保養報告 ›</Link>
    </> : <>
      <Segments options={{ service: '保養維修紀錄', notes: '車況筆記' }} current={tab} change={setTab} />
      {tab === 'service' ? <ServiceContent /> : <NotesContent />}
    </>}
    <Link className="button" to={root + '/maintenance/trip'}>行前檢查 ›</Link>
  </Page>;
}

export function ServicePage() {
  const { root } = useRide();
  return <Page title="保養維修紀錄" layout="card-list-page" back={root + '/maintenance'}><SaveNotice /><ServiceContent /></Page>;
}

function ServiceContent() {
  const { data, root } = useRide();
  const [editing, setEditing] = useState<{ edit?: Service }>();
  const rows = chronological(data.services).reverse();
  return <>
    <button className="primary" onClick={() => setEditing(editing ? undefined : {})}>{editing ? '收起表單' : '＋ 新增保養維修'}</button>
    <Link className="fuel-import-link" to={root + '/maintenance/import'}>📥 批次匯入過去保養紀錄</Link>
    {editing && <ServiceForm key={editing.edit?.id ?? 'new'} edit={editing.edit}
      close={() => setEditing(current => current === editing ? undefined : current)} />}
    {!rows.length && !editing && <Card>尚無保養維修紀錄</Card>}
    {rows.length > 0 && <><h2 className="section-title">保養維修紀錄</h2><small>點一下可修改</small></>}
    {rows.map(row => <button type="button" key={row.id} className="card expense-row list-card" onClick={() => {
      setEditing({ edit: row });
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }}>
      <span className="between"><strong>{row.title}</strong><strong>{money(row.amount)}</strong></span>
      <small>{[row.at.slice(0, 10), num(row.odometer, 0) + ' km', row.shop].filter(Boolean).join('・')}</small>
      {row.note && <small>{row.note}</small>}
      <StoredImage blob={data.photos.find(photo => photo.path === row.photoPath)?.blob} alt="保養單據" />
    </button>)}
  </>;
}

function ServiceForm({ edit, close }: { edit?: Service; close: () => void }) {
  const ride = useRide();
  const { data, vehicle, odometer } = ride;
  const [image, setImage] = useState<ImageData>();
  const [removed, setRemoved] = useState(false);
  const [busy, setBusy] = useState(false);
  const { picked, other } = splitServiceTitle(edit?.title ?? '', serviceItems);
  const originalPath = removed ? undefined : edit?.photoPath;
  const blob = image?.blob ?? data.photos.find(photo => photo.path === originalPath)?.blob;
  async function save(form: FormData) {
    const title = [...form.getAll('preset').map(String), value(form, 'title')].filter(Boolean).join('、');
    if (!title) throw new Error('請選擇或輸入保養項目');
    const photo = image && photoRow(edit?.vehicleId ?? vehicle.id, image.blob);
    const date = value(form, 'at');
    const row: Service = {
      ...(edit ? touch(edit) : newRow(vehicle.id)), title, at: edit && edit.at.slice(0, 10) === date ? edit.at : date,
      odometer: number(form, 'odometer') ?? odometer,
      amount: number(form, 'amount') ?? 0, shop: value(form, 'shop'), note: value(form, 'note'), photoPath: photo?.path ?? originalPath,
    };
    if (!confirmMileage(ride, row, edit?.id)) return;
    setBusy(true);
    try {
      await repo.save({ services: [row], photos: photo ? [photo] : [] });
      close();
    } finally { setBusy(false); }
  }
  async function remove() {
    if (!edit || busy || !window.confirm('刪除這筆保養維修紀錄？')) return;
    setBusy(true);
    try {
      await repo.remove('services', edit.id);
      close();
    } catch { window.alert('刪除失敗，請重試'); }
    finally { setBusy(false); }
  }
  return <Form key={edit?.id ?? 'new'} save={save} disabled={busy}>
    <Card><h2>{edit ? '編輯保養維修' : '這次做了什麼？'}</h2>
      <div className="wrap">{serviceItems.filter(item => picked.includes(item) || vehicle.powertrain !== 'ev' || !item.startsWith('機油')).map(item =>
        <label className="chip" key={item}><input type="checkbox" name="preset" value={item} defaultChecked={picked.includes(item)} />{item}</label>)}</div>
      <Text label="其他項目" name="title" initial={other} />
      <Text label="日期" name="at" type="date" initial={edit?.at.slice(0, 10) ?? today()} required />
      <Text label="里程（km）" name="odometer" type="number" initial={edit?.odometer ?? odometer} required />
      <Text label="花費（元）" name="amount" type="number" initial={edit?.amount} />
      <Text label="店家" name="shop" initial={edit?.shop} />
      <Field label="備註"><textarea name="note" defaultValue={edit?.note} /></Field>
      <PhotoPick compact blob={blob} onPick={setImage} />
      {(image || originalPath) && <button type="button" onClick={() => { setImage(undefined); setRemoved(true); }}>移除照片</button>}
      {edit && <button type="button" disabled={busy} onClick={() => void remove()}>刪除這筆紀錄</button>}
      <button type="button" disabled={busy} onClick={close}>取消</button>
    </Card>
  </Form>;
}

export function NotesPage() {
  const { root } = useRide();
  return <Page title="車況筆記" layout="card-list-page" back={root + '/maintenance'}><NotesContent /></Page>;
}

function NotesContent() {
  const ride = useRide();
  const { vehicle, root, data, odometer } = ride;
  const [filter, setFilter] = useState<'open' | 'resolved' | 'all'>('open');
  const [adding, setAdding] = useState(false);
  const navigate = useNavigate();
  async function save(form: FormData) {
    const note: Note = { ...newRow(vehicle.id), title: value(form, 'title'), at: fromInput(value(form, 'at')),
      odometer: number(form, 'odometer') ?? odometer, resolved: false };
    if (!note.title) throw new Error('請輸入主題');
    if (!confirmMileage(ride, note)) return;
    await repo.save({ notes: [note] });
    navigate(root + '/maintenance/notes/' + note.id);
  }
  const notes = chronological(data.notes).reverse().filter(note => filter === 'all' || note.resolved === (filter === 'resolved'));
  return <>
    <Segments options={{ open: '處理中', resolved: '已解決', all: '全部' }} current={filter} change={setFilter} />
    <button className="note-tone" onClick={() => setAdding(!adding)}>{adding ? '收起新增表單' : '＋ 新增主題'}</button>
    {adding && <Form save={save}><Card>
      <Text label="主題" name="title" required /><Text label="發生時間" name="at" type="datetime-local" initial={localInput()} required />
      <Text label="里程（km）" name="odometer" type="number" initial={odometer} required />
    </Card></Form>}
    {notes.map(note => <Link key={note.id} className="card note-tone list-card" to={root + '/maintenance/notes/' + note.id}>
      <div className="between"><strong>{note.title}</strong><span aria-hidden="true">›</span></div>
      <small>{showAt(note.at)}・{note.resolved ? '已解決' : '處理中'}・{data.note_entries.filter(entry => entry.noteId === note.id).length} 則</small>
    </Link>)}
    {!notes.length && !adding && <Card>這裡還沒有車況筆記</Card>}
  </>;
}

export function NoteDetail() {
  const { vehicle, root, data, settings } = useRide();
  const { noteId } = useParams();
  const note = data.notes.find(row => row.id === noteId);
  const [kind, setKind] = useState<keyof typeof entryTypes>('symptom');
  const [image, setImage] = useState<ImageData>();
  const [version, setVersion] = useState(0);
  const [status, setStatus] = useState('');
  const back = root + '/maintenance' + (settings.advanced ? '/notes' : '/topics');
  if (!note) return <Navigate to={back} replace />;
  async function add(form: FormData) {
    if (!note) return;
    const content = value(form, 'content');
    if (!content) throw new Error('請輸入筆記內容');
    const photo = image && photoRow(vehicle.id, image.blob);
    await repo.save({ note_entries: [{
      ...newRow(vehicle.id), noteId: note.id, kind, content, at: fromInput(value(form, 'at')), photoPath: photo?.path,
      serviceId: value(form, 'service') || undefined,
    }], photos: photo ? [photo] : [] });
    setVersion(version + 1);
    setImage(undefined);
  }
  const entries = chronological(data.note_entries.filter(row => row.noteId === note.id));
  return <Page title="車況筆記" back={back} layout="card-list-page">
    <Card className="note-tone"><h2>{note.title}</h2><small>{showAt(note.at)}・{num(note.odometer, 0)} km</small>
      <button onClick={() => void repo.save({ notes: [{ ...touch(note), resolved: !note.resolved }] }).catch(() => setStatus('更新失敗，請重試'))}>
        {note.resolved ? '重新開啟' : '標記已解決'}
      </button>{status && <small role="alert">{status}</small>}
    </Card>
    {entries.map(entry => <Card key={entry.id} className="list-card">
      <div className="between"><strong>{entryTypes[entry.kind]}</strong><small>{showAt(entry.at)}</small></div>
      <p>{entry.content}</p>
      <StoredImage blob={data.photos.find(photo => photo.path === entry.photoPath)?.blob} alt="車況照片" />
      {entry.serviceId && <small>保養紀錄・{[...data.services, ...data.adv_checks].find(row => row.id === entry.serviceId)?.title ?? '紀錄已移除'}</small>}
    </Card>)}
    <Segments options={entryTypes} current={kind} change={setKind} />
    <Form key={version} save={add} label="新增筆記">
      <Card><Text label="時間" name="at" type="datetime-local" initial={localInput()} required />
        <Field label={entryTypes[kind]}><textarea name="content" required /></Field>
        <Field label="連到保養紀錄"><select name="service"><option value="">無</option>
          {[...data.services, ...data.adv_checks].map(row => <option key={row.id} value={row.id}>{row.at.slice(0, 10)}　{row.title}</option>)}
        </select></Field>
        <PhotoPick onPick={setImage} blob={image?.blob} compact />
      </Card>
    </Form>
  </Page>;
}

type Draft = { id: string; system: string; name: string; hint?: string; ruleId?: string };
export function Advanced() {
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
    const group = system ?? window.prompt('輸入自訂系統名稱')?.trim();
    if (!group) return;
    const item = window.prompt('輸入自訂項目名稱')?.trim();
    if (!item) return;
    if (drafts.some(row => row.system === group && row.name === item)) { setStatus('已有同名項目'); return; }
    const next = [...custom, { system: group, item }];
    try { await saveSettings({ ...settings, customChecks: next }); setCustom(next); setStatus('已新增自訂項目'); }
    catch { setStatus('新增自訂項目失敗，請重試'); }
  }
  return <Page title="進階保養" layout="advanced-page" back={root + '/maintenance'} sub="依系統勾選這次施作的項目">
    <Form save={save} label="儲存這次保養">
      <Card>
        <Text label="日期" name="at" type="date" initial={today()} required />
        <Text label="里程（km）" name="odometer" type="number" initial={odometer} required />
        <Text label="店家" name="shop" /><Text label="總金額（元）" name="amount" type="number" />
        <Text label="備註" name="note" />
      </Card>
      {groups.map(group => <details className="card" key={group}><summary>{group}</summary>
        {drafts.filter(draft => draft.system === group).map(draft => <div className="check-item" key={draft.id}>
          <strong>{draft.name}</strong>
          <Select name={'action-' + draft.id} label="動作" options={actions} current={picks[draft.id] ?? 'none'} onChange={action => setPicks({ ...picks, [draft.id]: action })} />
          {picks[draft.id] && picks[draft.id] !== 'none' && <>
            <small>{draft.hint}</small>
            <Text label="備註" name={'note-' + draft.id} />
            <Field label="量測值（每行一項，名稱=數值）"><textarea name={'metrics-' + draft.id}
              placeholder={/tire_/.test(draft.id) ? '左前=2.5 mm' : /battery_inspect/.test(draft.id) ? '12V 電壓=12.6 V' : '數值=單位'} /></Field>
            {draft.id.includes('tire_rotation') && <Select label="調胎方式" name={'rotation-' + draft.id}
              options={{ '前後對調': '前後對調', '交叉對調': '交叉對調', '其他': '其他' }} />}
          </>}
        </div>)}
        <button type="button" onClick={() => void addCustom(group)}>＋ 新增自訂項目</button>
      </details>)}
      <button type="button" onClick={() => void addCustom()}>＋ 新增自訂系統</button>
      {status && <p role="status">{status}</p>}
      <Link className="button dark" to={root + '/maintenance/report'}>已儲存的保養報告</Link>
    </Form>
  </Page>;
}

export function Report() {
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
    } catch { window.alert('刪除失敗，請重試'); }
    finally { setBusy(false); }
  }
  if (!settings.advanced) return <Navigate to={root + '/maintenance'} replace />;
  const checks = chronological(data.adv_checks).reverse();
  const options = [...new Set(data.adv_items.map(row => row.item))];
  const selected = options.includes(item) ? item : options[0];
  const shown = view === 'latest' ? checks.slice(0, 1) : view === 'year'
    ? checks.filter(row => row.at.startsWith(today().slice(0, 4))) :
    checks.filter(row => data.adv_items.some(detail => detail.checkId === row.id && detail.item === selected));
  const rules = new Map(maintenanceRules(vehicle).map(rule => [rule.id, rule]));
  return <Page title="保養報告" layout="card-list-page" back={root + '/maintenance'}>
    <Segments options={{ latest: '這次', year: '今年', item: '項目歷史' }} current={view} change={setView} />
    {view === 'item' && options.length > 0 && <Select name="item" label="保養項目" options={Object.fromEntries(options.map(text => [text, text]))}
      current={selected} onChange={setItem} />}
    {!shown.length && <Card>這個範圍內沒有保養報告</Card>}
    {shown.map(row => <Card className="dark list-card" key={row.id}>
      <h2>{vehicle.name}</h2><small>{row.at.slice(0, 10)}・{num(row.odometer, 0)} km・{money(row.amount)}{row.shop ? '・' + row.shop : ''}</small>
      {row.note && <p>{row.note}</p>}
      <div className="wrap">
        <button type="button" disabled={busy} onClick={() => setEdit(row)}>編輯</button>
        <button type="button" disabled={busy} onClick={() => void remove(row)}>刪除這次保養</button>
      </div>
      {edit?.id === row.id && <Form key={row.id} save={save} disabled={busy}>
        <Text label="日期" name="at" type="date" initial={edit.at.slice(0, 10)} required />
        <Text label="里程（km）" name="odometer" type="number" initial={edit.odometer} required />
        <Text label="總金額（元）" name="amount" type="number" initial={edit.amount} />
        <Text label="店家" name="shop" initial={edit.shop} />
        <Field label="備註"><textarea name="note" defaultValue={edit.note} /></Field>
        <button type="button" disabled={busy} onClick={() => setEdit(undefined)}>取消</button>
      </Form>}
      {data.adv_items.filter(detail => detail.checkId === row.id && (view !== 'item' || detail.item === selected)).map(detail => {
        const rule = rules.get(detail.ruleId ?? '');
        return <div className="report-item" key={detail.id}>
          <small>{detail.system}</small><strong>{actions[detail.action]}・{detail.item}</strong>
          {detail.note && <p>{detail.note}</p>}
          {detail.metrics.map(metric => <small key={metric.key}>{metric.key}　{metric.value}</small>)}
          {rule && (rule.intervalKm || rule.intervalMonths) && <small>下次約 {[
            rule.intervalKm ? num(row.odometer + rule.intervalKm, 0) + ' km' : '',
            rule.intervalMonths ? addMonths(row.at, rule.intervalMonths) : '',
          ].filter(Boolean).join(' 或 ')}</small>}
        </div>;
      })}
    </Card>)}
    <button onClick={() => download('adv_checks.csv', archiveCsv('adv_checks', {
      adv_checks: shown, adv_items: data.adv_items.filter(row => shown.some(check => check.id === row.checkId) && (view !== 'item' || row.item === selected)),
    }), 'text/csv;charset=utf-8')}>匯出 CSV</button>
    <button onClick={() => window.print()}>列印／儲存 PDF</button>
  </Page>;
}

export function Trip() {
  const { root, vehicle, odometer } = useRide();
  const [done, setDone] = useState<string[]>([]);
  const navigate = useNavigate();
  const items = preTripItems(vehicle);
  return <Page title="行前檢查" layout="form-page" back={root + '/maintenance'} sub={vehicle.powertrain === 'ev' ? '三電與行車安全' : '五油三水與行車安全'}>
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
