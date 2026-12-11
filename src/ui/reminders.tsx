import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { describeDays, markDone, pendingDate, upcoming } from '../core/reminders';
import { today } from '../core/time';
import { SHARED, type Reminder } from '../data/model';
import { newRow, repo, touch } from '../data/repo';
import { useRide } from './context';
import { checkReminders, notifyPermission, requestNotify } from './notify';
import { Card, Field, Form, Page, Text, Toggle, number, value } from './shared';

export const shortDate = (date: string) => Number(date.slice(5, 7)) + '/' + Number(date.slice(8, 10));

function ReminderForm({ row, date, close }: { row?: Reminder; date?: string; close: (status: string) => void }) {
  async function save(form: FormData) {
    const title = value(form, 'title');
    if (!title) throw new Error('請填寫提醒標題');
    const lead = number(form, 'leadDays') ?? 0;
    if (!Number.isInteger(lead) || lead < 0 || lead > 365) throw new Error('提前天數請填 0 到 365 的整數');
    const on = value(form, 'on');
    const next: Reminder = {
      ...(row ? touch(row) : newRow(SHARED)), vehicleId: SHARED, title, on, leadDays: lead,
      note: value(form, 'note'), yearly: form.get('yearly') === 'on',
      // 改日期就重新開始計算完成狀態
      doneThrough: row && row.on === on ? row.doneThrough : undefined,
    };
    await repo.save({ reminders: [next] });
    close('✓ 已儲存「' + title + '」');
  }
  return <Card className="reminder-form"><h2>{row ? '編輯提醒' : '新增提醒'}</h2>
    <Form save={save}>
      <Text label="標題（例：保險續保、換輪胎、繳停車月租）" name="title" initial={row?.title} required />
      <Text label="日期" name="on" type="date" initial={row?.on ?? date ?? today()} required />
      <Text label="提前幾天提醒（0 = 當天）" name="leadDays" type="number" initial={row?.leadDays ?? 7} required />
      <Field label="備註"><textarea name="note" rows={2} defaultValue={row?.note} /></Field>
      <Toggle label="每年重複（例：保險、驗車、牌照稅）" name="yearly" checked={row?.yearly} />
    </Form>
    {row && <button type="button" onClick={() => {
      if (window.confirm('刪除提醒「' + row.title + '」？')) void repo.remove('reminders', row.id).then(() => close('已刪除'));
    }}>刪除這則提醒</button>}
    <button type="button" onClick={() => close('')}>取消</button>
  </Card>;
}

function NotifyCard() {
  const { data } = useRide();
  const [permission, setPermission] = useState(notifyPermission());
  if (permission === 'unsupported') return null;
  return <Card><h2>手機通知</h2>
    {permission === 'granted' ? <p>已開啟。開啟 App 時會檢查，到提前日與當天各跳一次通知。</p>
      : permission === 'denied' ? <p>通知已被封鎖，請到瀏覽器或手機設定允許 RideWell 通知。</p>
        : <><p>開啟後，到提前日與當天會跳出通知。</p>
          <button className="primary" onClick={() => void requestNotify().then(result => {
            setPermission(result);
            if (result === 'granted') checkReminders(data.reminders);
          })}>開啟通知</button></>}
    <small>iPhone 需先「加入主畫面」再從主畫面開啟 RideWell 才能收到通知。App 完全關閉時不會跳通知，下次開啟時會補提醒。</small>
  </Card>;
}

export function Reminders() {
  const { root, data } = useRide();
  const [params, setParams] = useSearchParams();
  const [status, setStatus] = useState('');
  const editing = data.reminders.find(row => row.id === params.get('edit'));
  const adding = params.get('new') !== null;
  const on = today();
  const list = upcoming(data.reminders, on);
  const finished = data.reminders.filter(row => !pendingDate(row, on)).sort((a, b) => b.on.localeCompare(a.on));
  const close = (text: string) => { setStatus(text); setParams({}, { replace: true }); };
  async function done(row: Reminder, date: string) {
    await repo.save({ reminders: [touch(markDone(row, date))] });
    setStatus('✓ 已完成「' + row.title + '」' + (row.yearly ? '，下次 ' + pendingDate(markDone(row, date), on) : ''));
  }
  return <Page title="重要提醒" back={root} sub="所有車輛共用" layout="card-list-page">
    {adding || editing
      ? <ReminderForm key={editing?.id ?? 'new'} row={editing} date={params.get('date') ?? undefined} close={close} />
      : <button className="primary" onClick={() => { setStatus(''); setParams({ new: '' }); }}>＋ 新增提醒</button>}
    {status && <p className="drive-note ok" role="status">{status}</p>}
    {!list.length && !adding && <Card><p>還沒有提醒。可以記下保險、驗車、停車月租、換輪胎等日期。</p></Card>}
    {list.map(({ reminder, date, daysLeft, active }) => <Card key={reminder.id} className={'reminder-item list-card' + (active ? ' active' : '')}>
      <button type="button" className="reminder-open" onClick={() => { setStatus(''); setParams({ edit: reminder.id }); window.scrollTo({ top: 0 }); }}>
        <span className="between"><strong>{reminder.title}</strong><span className="reminder-when">{describeDays(daysLeft)}</span></span>
        <small>{date}{reminder.yearly ? '・每年' : ''}・{reminder.leadDays ? '提前 ' + reminder.leadDays + ' 天提醒' : '當天提醒'}</small>
        {reminder.note && <small className="reminder-note">{reminder.note}</small>}
      </button>
      <button type="button" onClick={() => void done(reminder, date)}>✓ 標記完成</button>
    </Card>)}
    {!!finished.length && <details className="card"><summary>已完成（{finished.length}）</summary>
      {finished.map(row => <button key={row.id} type="button" className="reminder-open" onClick={() => setParams({ edit: row.id })}>
        <span className="between"><s>{row.title}</s><small>{row.on}</small></span>
      </button>)}
    </details>}
    <NotifyCard />
  </Page>;
}
