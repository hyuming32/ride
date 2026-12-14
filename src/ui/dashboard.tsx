import { MeasureInput } from './measureInput';
import { useDisplayUnits } from './displayUnits';
import { useLocale as useUILanguage } from './locale';
import { CostOverview } from './costOverview';
import { SectionMenu } from './sectionMenu';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { backupReminderDays } from '../core/backupReminder';
import { costs, expenseShares, maxSpreadMonths, spreadMonths } from '../core/cost';
import { dueRules, inspectionWindow, insuranceWarning } from '../core/dues';
import { chronological, distance, distanceInRange } from '../core/energy';
import { maintenanceReminders } from '../core/maintenance';
import { planSeries, seriesRowId, stopSeriesRows } from '../core/recurringDues';
import { addMonths, DAY, taipei, today, uuid7 } from '../core/time';
import { occurrences, upcoming } from '../core/reminders';
import { carValue, depreciation, monthsLabel } from '../core/vehicleValue';
import { coveragePresets, dueTypes, expenseTypes, valuationSources, type Coverage, type Due, type DueSeries, type Expense, type Reminder, type Valuation, type Vehicle } from '../data/model';
import { newRow, repo, touch } from '../data/repo';
import { lastSafeCopy } from '../sync/drive';
import { mileageRecords, useRide, type RideContext } from './context';
import { Banner, Glyph, HomeIcon, currentStyle } from './homeIcon';
import { useLocale } from './locale';
import { shortDate } from './reminders';
import { Card, Field, Form, Header, Icon, num, number, Page, Segments, Select, showAt, Text, Toggle, value } from './shared';

type CalendarRecord = { id: string; at: string; category: string; title: string; color?: string };

function calendarEvents({ vehicle, data }: RideContext, money: (amount: number) => string) {
  return chronological<CalendarRecord>([
    ...((vehicle.purchasedOn || vehicle.createdAt) ? [{
      id: vehicle.id, at: vehicle.purchasedOn || vehicle.createdAt, category: vehicle.purchasedOn ? '買車' : '車輛建檔', title: vehicle.name,
    }] : []),
    ...data.energy_logs.map(row => ({ id: row.id, at: row.at, category: row.kind === 'fuel' ? '加油' : '充電', title: row.place || money(row.amount) })),
    ...[...data.services, ...data.adv_checks].map(row => ({ id: row.id, at: row.at, category: '保養維修', color: 'service', title: row.title })),
    ...data.dues.map(row => ({ id: row.id, at: row.paidOn || row.dueOn, category: row.paidOn ? '已完成' : '到期', color: isInsurance(row.kind) ? 'insurance' :
      row.kind === 'license' || row.kind === 'road' ? 'tax' : 'record', title: dueTypes[row.kind] })),
    ...data.notes.map(row => ({ id: row.id, at: row.at, category: '車況筆記', title: row.title })),
    ...data.note_entries.filter(row => data.notes.some(note => note.id === row.noteId)).map(row =>
      ({ id: row.id, at: row.at, category: '筆記追蹤', title: row.content })),
  ]).reverse();
}

function reminderEvents(reminders: readonly Reminder[], month: string) {
  const last = addMonths(month + '-01', 1);
  return reminders.flatMap(reminder => occurrences(reminder, month + '-01', last).filter(date => date < last).map(date => ({
    id: reminder.id + date, at: date, reminderId: reminder.id, done: date <= (reminder.doneThrough ?? ''),
    category: date <= (reminder.doneThrough ?? '') ? '提醒・已完成' : '提醒', title: reminder.title + (reminder.note ? '・' + reminder.note : ''),
  })));
}

function isInsurance(kind: Due['kind']) {
  return kind === 'insurance' || kind === 'voluntary';
}

function outstanding(ride: RideContext) {
  const on = today();
  const actual = ride.data.dues;
  const rules = dueRules(ride.vehicle, on);
  const pending = actual.filter(row => !row.paidOn || isInsurance(row.kind));
  const placeholders = rules.flatMap(rule => {
    if (!rule.dueOn) return [];
    if (pending.some(row => row.kind === rule.kind && row.dueOn >= on)) return [];
    const year = on.slice(0, 4);
    const alreadyDone = actual.some(row => row.kind === rule.kind && row.paidOn && row.dueOn.startsWith(year));
    const dueOn = rule.dueOn < on || alreadyDone ? rule.dueOn.replace(/^\d{4}/, String(Number(year) + 1)) : rule.dueOn;
    if (!dueRules(ride.vehicle, dueOn).some(row => row.kind === rule.kind && row.dueOn)) return [];
    if (actual.some(row => row.kind === rule.kind && row.dueOn.startsWith(dueOn.slice(0, 4)))) return [];
    return [{ kind: rule.kind, dueOn, amount: undefined }];
  });
  return [...pending, ...placeholders].sort((a, b) => a.dueOn.localeCompare(b.dueOn));
}

export function Dashboard() {
  const { money, road } = useDisplayUnits();
  const { t } = useLocale();
  const ride = useRide();
  const { vehicle, odometer, data, root, settings } = ride;
  const now = taipei();
  const month = now.slice(0, 7);
  const logs = data.energy_logs.filter(row => !vehicle.meterResetAt || row.at >= vehicle.meterResetAt);
  const maintenance = maintenanceReminders(vehicle, data.services, logs, now, odometer, settings, data.adv_checks, data.adv_items);
  const pending = outstanding(ride);
  const next = pending.find(row => row.dueOn >= today()) ?? pending.at(-1);
  const soon = pending.filter(row => Date.parse(row.dueOn) - Date.parse(today()) <= Math.max(0, ...settings.reminderDays) * DAY);
  const events = [...calendarEvents(ride, money).filter(row => row.at.startsWith(month)), ...reminderEvents(data.reminders, month)];
  const custom = upcoming(data.reminders, today()).filter(item => item.active);
  const cost = costs(data, settings.include, Number(now.slice(0, 4)));
  const energyTitle = vehicle.powertrain === 'ev' ? '充電' : vehicle.powertrain === 'gas' ? '加油' : '加油／充電';
  const warranty = [
    { title: '整車保固', date: vehicle.warrantyEndsOn, km: vehicle.warrantyEndsKm },
    { title: '電池保固', date: vehicle.batteryWarrantyEndsOn, km: vehicle.batteryWarrantyEndsKm },
  ].filter(row => (row.date && row.date >= today() && Date.parse(row.date) - Date.parse(today()) <= 30 * DAY) ||
    (row.km !== undefined && row.km >= odometer && row.km - odometer <= 1000));
  const hasRecords = [data.energy_logs, data.services, data.adv_checks, data.dues, data.expenses]
    .some(rows => rows.some(row => !row.deletedAt));
  const backupDays = backupReminderDays(lastSafeCopy(vehicle.id), today(), hasRecords);
  const backupReminder = backupDays === undefined ? [] : [
    Number.isFinite(backupDays)
      ? t('資料已 {days} 天沒備份，到設定備份到雲端硬碟或匯出 ZIP', { days: backupDays })
      : t('這台車還沒備份過，到設定備份到雲端硬碟或匯出 ZIP'),
  ];
  const reminders = [...maintenance.reminders, ...soon.map(row => t(dueTypes[row.kind]) + '・' + row.dueOn),
    ...warranty.map(row => t('{title}即將到期，安排過保前檢查', { title: t(row.title) })), ...backupReminder];
  const tiles = [
    { icon: vehicle.powertrain === 'ev' ? 'charge' : 'energy', path: 'energy', title: energyTitle, label: '能源補給', detail: '', ink: '#78350f', color: settings.colors.energy },
    { icon: 'maintenance', path: 'maintenance', title: '保養', label: '下次保養約', detail: maintenance.nextService ?? t('待建立紀錄'), ink: '#14532d', color: settings.colors.maintenance },
    { icon: 'dues', path: 'dues', title: '驗車稅金保險', label: next ? dueTypes[next.kind] : '下一筆到期', detail: next ? next.dueOn + (next.amount !== undefined ? '・' + money(next.amount) : '') : t('待新增期限'), ink: '#5b3a1a', color: settings.colors.dues },
    { icon: 'cost', path: 'cost', title: '養車成本', label: '今年合計', detail: money(cost.total), ink: '#1e3a8a', color: settings.colors.cost },
    { icon: 'calendar', path: 'calendar', title: '月曆', label: '本月記事', detail: t('{count} 件', { count: events.length }), ink: '#111827', color: settings.colors.calendar },
    { icon: 'reminder', path: 'reminders', title: '重要提醒', label: '全部提醒', detail: '', ink: '#7f1d1d', color: '#ffe1e3' },
  ] as const;
  return <>
    <Header title="RideWell" sub={vehicle.name + ' · ' + road(odometer)} back="/vehicles"
      action={<Link to={root + '/settings'} className="settings-link"><Icon name="settings" />{t('設定')}</Link>} />
    <main className="dashboard-page" data-look={currentStyle()}>
      <div className="tile-grid next-home-grid">{tiles.map(tile =>
        <Link key={tile.path} className="tile" to={root + '/' + tile.path} style={tone(tile.color, tile.ink)}>
          <HomeIcon name={tile.icon} /><div><h2>{t(tile.title)}</h2>
            {tile.detail && <><small>{t(tile.label)}</small><strong>{tile.detail}</strong></>}
          </div>
        </Link>)}</div>
      <Link className="card between next-service" to={root + '/maintenance'}>
        <Glyph id="vehicle"/><span><strong>{t('下次保養約')}</strong><small>{maintenance.nextService ?? t('待建立紀錄')}</small></span>
        <span aria-hidden="true">›</span>
      </Link>
      {settings.reminders && <Card className="reminders"><h2 className="home-reminder-heading"><HomeIcon name="reminder" />{t('重要提醒')}</h2>
        {reminders.length || custom.length ? <ul>
          {custom.map(({ reminder, date, daysLeft }) => <li key={reminder.id}>
            <Link to={root + '/reminders?edit=' + reminder.id}>{reminder.title}・{shortDate(date)}（{t(daysLeft === 0 ? '今天' : daysLeft > 0 ? '還有 {days} 天' : '已過 {days} 天', { days: Math.abs(daysLeft) })}）</Link></li>)}
          {reminders.map(text => <li key={text}>{text.split(/([・：])/).map(x=>t(x)).join('')}</li>)}
        </ul> : <p>{t('目前沒有重要提醒')}</p>}
        <div className="pair"><Link className="button" to={root + '/reminders?new'}>{t('＋ 新增提醒')}</Link><Link className="button" to={root + '/reminders'}>{t('全部提醒 ›')}</Link></div>
      </Card>}
    </main>
  </>;
}

function luminance(hex: string) {
  return [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255)
    .map(c => c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)
    .reduce((sum, component, i) => sum + component * [0.2126, 0.7152, 0.0722][i], 0);
}
function tone(background: string, ink: string) {
  const lum = luminance(background);
  const contrast = (Math.max(lum, luminance(ink)) + 0.05) / (Math.min(lum, luminance(ink)) + 0.05);
  return { background, color: contrast >= 4.5 ? ink : lum > 0.179 ? '#000000' : '#FFFFFF' };
}

export const dueSections = {
  inspection: { title: '驗車紀錄', kinds: ['inspection', 'emission'] },
  license: { title: '牌照稅', kinds: ['license'] },
  road: { title: '燃料費', kinds: ['road'] },
  insurance: { title: '保險管理', kinds: ['insurance', 'voluntary'] },
  history: { title: '歷史紀錄', kinds: Object.keys(dueTypes) as Due['kind'][] },
} satisfies Record<string, { title: string; kinds: Due['kind'][] }>;

export function DuesMenu() {
  const { t: trUI } = useUILanguage();
  return <SectionMenu title={trUI("驗車稅金保險")} icon="dues" items={Object.entries(dueSections)
    .map(([key, section]) => ({ label: section.title, path: 'dues/' + key }))} />;
}

export function Dues({ section }: { section: keyof typeof dueSections }) {
  const { money } = useDisplayUnits();
  const { t: trUI } = useUILanguage();
  const { root, vehicle, data, settings, saveSettings } = useRide();
  const [draft, setDraft] = useState<{ key: string; kind: Due['kind']; edit?: Due }>();
  const [editingSeries, setEditingSeries] = useState<string>();
  const [seriesBusy, setSeriesBusy] = useState(false);
  const { title, kinds } = dueSections[section];
  const history = section === 'history';
  const includes = (kind: Due['kind']) => (kinds as Due['kind'][]).includes(kind);
  const allSeries = settings.dueSeries ?? [];
  const series = allSeries.filter(entry => includes(entry.kind));
  const currentDate = today();
  const currentYear = Number(currentDate.slice(0, 4));
  const [status, setStatus] = useState('');
  const rules = dueRules(vehicle, currentDate);
  const types = Object.fromEntries(rules.filter(rule => includes(rule.kind)).map(rule => [rule.kind, dueTypes[rule.kind]])) as Record<Due['kind'], string>;
  if (draft?.edit) types[draft.edit.kind] = dueTypes[draft.edit.kind];
  const rows = data.dues.filter(row => includes(row.kind)).sort((a, b) => a.dueOn.localeCompare(b.dueOn));
  const insurance = [...data.dues].sort((a, b) => a.dueOn.localeCompare(b.dueOn)).filter(due => due.kind === 'insurance').map(due => due.dueOn).at(-1);
  function start(kind: Due['kind'], edit?: Due) {
    setDraft({ key: uuid7(), kind, edit });
    setStatus('');
    if (edit) window.scrollTo({ top: 0, behavior: 'smooth' });
  }
  function close(message?: string) {
    setDraft(current => current === draft ? undefined : current);
    if (message) setStatus(message);
  }
  async function changeSeries(item: DueSeries) {
    const removing = item.untilYear !== undefined;
    if (!removing && !window.confirm('停止每年固定？已產生的紀錄會保留，尚未到期的預估會刪除。')) return;
    setSeriesBusy(true);
    setStatus('');
    try {
      if (removing) {
        await saveSettings({ ...settings, dueSeries: allSeries.filter(entry => entry.id !== item.id) });
      } else {
        const existing = await repo.list('dues', vehicle.id, true);
        const ids = stopSeriesRows(item.id, existing, currentDate);
        const untilYear = ids.includes(seriesRowId(item.id, currentYear)) ? currentYear - 1 : currentYear;
        await saveSettings({ ...settings, dueSeries: allSeries.map(entry => entry.id === item.id ? { ...entry, untilYear } : entry) });
        await Promise.all(ids.map(id => repo.remove('dues', id)));
      }
      setEditingSeries(undefined);
      setStatus(removing ? trUI("已刪除設定") : trUI("已停止每年固定"));
    } catch {
      setStatus(removing ? trUI("無法刪除設定，請重試") : trUI("無法完成停止，請重新開啟頁面確認紀錄"));
    } finally { setSeriesBusy(false); }
  }

  return <Page title={title} back={root + '/dues'} layout="card-list-page">
    {!history && <Card className="dues-tone"><h2>{trUI("金額與繳費期限")}</h2>
      {rules.filter(rule => includes(rule.kind)).map(rule => <div key={rule.kind} className="rule">
        <button type="button" onClick={() => start(rule.kind)}>{trUI(dueTypes[rule.kind])}　＋</button>
        <small>{trUI(rule.detail)}</small>
      </div>)}
      {vehicle.powertrain === 'ev' && (section === 'license' || section === 'road') && currentYear <= 2030 && <small>{trUI("純電車免牌照稅與公路養管費至 2030/12/31，牌照稅依地方公告。")}</small>}
      {vehicle.powertrain === 'ev' && section === 'inspection' && <small>{trUI("純電車免排氣檢驗。")}</small>}
    </Card>}
    {history && <button className="primary" onClick={() => draft ? close() : start('insurance')}>{draft ? trUI("收起表單") : trUI("＋ 新增驗車、稅費或保險")}</button>}
    {!rows.length && !draft && <Card>{trUI("尚無紀錄")}</Card>}
    {draft && <DueForm key={draft.key} seriesId={draft.key} initialKind={draft.kind} edit={draft.edit} types={types} rules={rules} close={close} />}
    {status && <small role="status">{status}</small>}
    {series.length > 0 && <Card>
      <h2>{trUI("每年固定")}</h2>
      {series.map(item => <div className="rule" key={item.id}>
        <strong>{trUI(dueTypes[item.kind])}{trUI("・每年")} {item.monthDay.split('-').map(Number).join('/')}・{money(item.amount)} · {item.fromYear} {trUI("年起")}{item.untilYear !== undefined && '・至 ' + item.untilYear + " "+trUI("年")}</strong>
        <div className="wrap">
          <button disabled={seriesBusy} onClick={() => {
            setEditingSeries(item.id);
            setStatus('');
          }}>{trUI("編輯")}</button>
          <button disabled={seriesBusy} onClick={() => void changeSeries(item)}>
            {item.untilYear === undefined ? trUI("停止") : trUI("刪除設定")}
          </button>
        </div>
        {editingSeries === item.id && <SeriesForm series={item} disabled={seriesBusy} close={message => {
          setEditingSeries(undefined);
          if (message) setStatus(message);
        }} />}
      </div>)}
    </Card>}
    {rows.map(row => {
      const windowDates = row.kind === 'inspection' ? inspectionWindow(row.dueOn) : undefined;
      const warning = windowDates && !row.paidOn ? insuranceWarning(row.dueOn, insurance) : undefined;
      return <Card key={row.id} className="list-card">
        <div className="between"><strong>{trUI(dueTypes[row.kind])}{row.estimated === true && <span className="badge">{trUI("預估")}</span>}</strong><strong>{row.amount === undefined ? trUI("未填金額") : money(row.amount)}</strong></div>
        {row.seriesId && row.estimated !== true && <small>{trUI("每年固定・已調整")}</small>}
        {(row.insurer || row.policyNo) && <small>{[row.insurer, row.policyNo && '保單 ' + row.policyNo].filter(Boolean).join('・')}</small>}
        <small>{row.startsOn ? '保期 ' + row.startsOn + ' ～ ' + row.dueOn : trUI("到期")+" " + row.dueOn}{row.paidOn && trUI("・完成")+" " + row.paidOn}</small>
        {row.coverages?.map((coverage, index) => <small key={index}>{coverage.item}{coverage.limit && '　' + coverage.limit}
          {coverage.deductible && trUI("・自負額")+" " + coverage.deductible}
          {coverage.premium !== undefined && trUI("・保費")+" " + money(coverage.premium)}{coverage.note && '・' + coverage.note}</small>)}
        {row.note && <small>{row.note}</small>}
        {spreadMonths(row) > 1 && <small>{spreadLabel(row, money)}</small>}
        {!row.paidOn && row.amount !== undefined && <small>{row.estimated === true && row.dueOn > currentDate
          ? trUI("預估，繳費日當天自動計入養車成本") : trUI("未填已繳日，尚未計入養車成本")}</small>}
        {windowDates && <small>{trUI("可驗車")} {windowDates.from} {trUI("至")} {windowDates.to}</small>}
        {warning && <p className="warning">{warning}</p>}
        {windowDates && !row.paidOn && <small>{trUI("驗車前請確認養管費與交通罰單已清繳。")}</small>}
        <button onClick={() => start(row.kind, row)}>{trUI("編輯紀錄")}</button>
      </Card>;
    })}
    {settings.reminders && <Card><small>{trUI("提醒時間")}　{settings.reminderDays.map(day => day ? trUI('提前 {days} 天',{days:day}) : trUI('當天')).join('、')}</small>
      <Link className="button" to={root + '/settings'}>{trUI("調整提醒設定")}</Link>
    </Card>}
  </Page>;
}

async function saveDueSeries(ride: RideContext, item: DueSeries) {
  const { vehicle, settings, saveSettings } = ride;
  const series = settings.dueSeries ?? [];
  const dueSeries = series.some(entry => entry.id === item.id)
    ? series.map(entry => entry.id === item.id ? item : entry) : [...series, item];
  await saveSettings({ ...settings, dueSeries });
  const existing = await repo.list('dues', vehicle.id, true);
  const dues = planSeries([item], existing, vehicle.id, today(), { newRow, touch });
  if (dues.length) await repo.save({ dues });
  return dues.length;
}

function readSeriesFields(form: FormData) {
  const amount = number(form, 'amount');
  const fromYear = number(form, 'fromYear');
  if (amount === undefined || fromYear === undefined) throw new Error('請填寫金額與起始年度');
  const months = spreadMonths({ months: number(form, 'months') });
  const note = value(form, 'note').trim();
  return { amount, fromYear, monthDay: value(form, 'dueOn').slice(5, 10),
    months: months > 1 ? months : undefined, note: note || undefined };
}

function SeriesFields({ series, defaultMonths }: { series?: DueSeries; defaultMonths?: number }) {
  const { t: trUI } = useUILanguage();
  const year = Number(today().slice(0, 4));
  return <>
    <MeasureInput label="金額" measure="money" name="amount" initial={series?.amount} required />
    <Field label="起始年度">
      <input name="fromYear" type="number" min={1990} max={year} step={1} defaultValue={series?.fromYear ?? year} required />
    </Field>
    <small>{trUI("填過去年份可一次補齊")}</small>
    <SpreadFields months={series?.months} defaultMonths={defaultMonths} fixedStart />
    <Text label="備註" name="note" initial={series?.note} />
  </>;
}

function SeriesForm({ series, disabled, close }: { series: DueSeries; disabled: boolean; close: (message?: string) => void }) {
  const { t: trUI } = useUILanguage();
  const ride = useRide();
  const dateYear = series.monthDay === '02-29' ? '2000' : today().slice(0, 4);
  return <Form disabled={disabled} save={async form => {
    await saveDueSeries(ride, { ...series, ...readSeriesFields(form) });
    close('已儲存每年固定設定');
  }}>
    <small>{trUI("只會更新標示「預估」的年份，你調整過的年份不會被改動")}</small>
    <Field label="每年繳費日">
      <input type="date" name="dueOn" defaultValue={dateYear + '-' + series.monthDay} required />
    </Field>
    <small>{trUI("每年繳費日只取月、日")}</small>
    <SeriesFields series={series} />
    <button type="button" disabled={disabled} onClick={() => close()}>{trUI("取消")}</button>
  </Form>;
}

type CoverageDraft = Coverage & { id: string; preset?: string };

function DueForm({ seriesId, initialKind, edit, types, rules, close }: {
  seriesId: string; initialKind: Due['kind']; edit?: Due; types: Record<Due['kind'], string>;
  rules: ReturnType<typeof dueRules>; close: (message?: string) => void;
}) {
  const { money } = useDisplayUnits();
  const { t: trUI } = useUILanguage();
  const ride = useRide();
  const { vehicle } = ride;
  const [kind, setKind] = useState(initialKind);
  const [yearly, setYearly] = useState(false);
  const recurring = !edit && kind !== 'other' && yearly;
  const [startsOn, setStartsOn] = useState(edit?.startsOn ?? (edit ? '' : today()));
  const [dueDate, setDueDate] = useState<string>();
  const [paidOn, setPaidOn] = useState(edit?.paidOn ?? '');
  const [busy, setBusy] = useState(false);
  const [drafts, setDrafts] = useState<CoverageDraft[]>(() => (edit?.coverages ?? []).map(coverage => ({
    ...coverage, id: uuid7(), preset: coveragePresets.find(preset => preset.item === coverage.item)?.item,
  })));
  const insured = isInsurance(kind);
  const dueOn = dueDate ?? (edit?.kind === kind ? edit.dueOn
    : insured && startsOn ? addMonths(startsOn, 12) : rules.find(rule => rule.kind === kind)?.dueOn ?? '');
  const coverages = drafts.flatMap<Coverage>(({ item, limit, deductible, premium, note }) => item.trim() ? [{
    item: item.trim(), ...(limit?.trim() && { limit: limit.trim() }), ...(deductible?.trim() && { deductible: deductible.trim() }),
    ...(premium !== undefined && { premium }), ...(note?.trim() && { note: note.trim() }),
  }] : []);
  const premiumTotal = coverages.some(coverage => coverage.premium !== undefined)
    ? coverages.reduce((total, coverage) => total + (coverage.premium ?? 0), 0) : undefined;
  const at = (!edit && insured && startsOn) || paidOn || (insured && startsOn) || dueOn;
  function addCoverage(preset?: string) {
    setDrafts(current => [...current, { id: uuid7(), item: preset ?? '', preset }]);
  }
  function updateCoverage(id: string, fields: Partial<Coverage>) {
    setDrafts(current => current.map(row => row.id === id ? { ...row, ...fields } : row));
  }
  function removeCoverage(id: string) {
    setDrafts(current => current.filter(row => row.id !== id));
  }
  async function save(form: FormData) {
    if (recurring) {
      setBusy(true);
      try {
        const count = await saveDueSeries(ride, { id: seriesId, kind, ...readSeriesFields(form) });
        close('已建立每年固定，產生 ' + count + ' 筆紀錄');
      } finally { setBusy(false); }
      return;
    }
    const row: Due = { ...(edit ? touch(edit) : newRow(vehicle.id)), kind, dueOn };
    if (edit?.seriesId) delete row.estimated;
    const amount = number(form, 'amount') ?? (insured ? premiumTotal : undefined);
    if (amount !== undefined) row.amount = amount; else delete row.amount;
    const texts = {
      paidOn, note: value(form, 'note'), insurer: insured ? value(form, 'insurer') : '',
      policyNo: insured ? value(form, 'policyNo') : '', startsOn: insured ? startsOn : '',
    };
    for (const key of Object.keys(texts) as (keyof typeof texts)[]) {
      if (texts[key]) row[key] = texts[key]; else delete row[key];
    }
    if (insured && coverages.length) row.coverages = coverages; else delete row.coverages;
    const months = spreadMonths({ months: number(form, 'months') });
    if (months > 1) {
      row.months = months;
      row.startMonth = value(form, 'startMonth') || (paidOn || row.startsOn || dueOn).slice(0, 7);
    } else { delete row.months; delete row.startMonth; }
    setBusy(true);
    try {
      await repo.save({ dues: [row] });
      close('已儲存');
    } finally { setBusy(false); }
  }
  async function remove() {
    if (!edit || busy || !window.confirm('刪除這筆紀錄？')) return;
    setBusy(true);
    try {
      await repo.remove('dues', edit.id);
      close('已刪除');
    } catch { window.alert(trUI("刪除失敗，請重試")); }
    finally { setBusy(false); }
  }
  return <Form key={edit?.id ?? 'new'} save={save} disabled={busy}>
    <Card>
      {edit?.estimated === true && <small>{trUI("這筆是每年固定自動產生的預估，儲存後會保留你的修改，不會再被自動覆蓋")}</small>}
      <Select<Due['kind']> label="類型" name="kind" options={types} current={kind} onChange={next => {
        setKind(next);
        if (next === 'other') setYearly(false);
        if (!insured || !isInsurance(next)) setDueDate(undefined);
      }} />
      {!edit && kind !== 'other' && <Toggle label="每年固定（自動產生每年紀錄）" checked={yearly} onChange={setYearly} />}
      {insured && !recurring && <>
        <Text label="保險公司" name="insurer" initial={edit?.insurer} />
        <Text label="保單號碼" name="policyNo" initial={edit?.policyNo} />
        <Field label="保期起"><input type="date" name="startsOn" value={startsOn} onChange={event => setStartsOn(event.target.value)} /></Field>
      </>}
      <Field label={recurring ? '每年繳費日' : insured ? '保期迄（到期日）' : kind === 'inspection' ? '行照指定檢驗日' : '到期日'}>
        <input type="date" name="dueOn" value={dueOn} required onChange={event => setDueDate(event.target.value)} />
      </Field>
      {recurring ? <>
        <small>{trUI("每年繳費日只取月、日")}</small>
        <SeriesFields defaultMonths={insured ? 12 : 1} />
      </> : <>
        <MeasureInput label={insured ? "保費" : "金額"} measure="money" name="amount" initial={edit?.amount} />
        {kind === 'insurance' && <small>{trUI("強制險法定保額：每人死亡 200 萬、失能最高 200 萬、傷害醫療 20 萬")}</small>}
        {insured && <>
          <h2>{trUI("保障項目")}</h2>
          <div className="wrap">{coveragePresets.map(({ item }) => {
            const selected = drafts.find(row => row.preset === item);
            return <label className="chip" key={item}><input type="checkbox" checked={!!selected}
              onChange={() => selected ? removeCoverage(selected.id) : addCoverage(item)} />{trUI(item)}</label>;
          })}</div>
          {drafts.map(row => <div className="check-item" key={row.id}>
            {row.preset ? <strong>{trUI(row.item)}</strong> : <Field label="項目名稱"><input value={row.item}
              onChange={event => updateCoverage(row.id, { item: event.target.value })} /></Field>}
            <Field label="保額"><input value={row.limit ?? ''} placeholder={trUI(coveragePresets.find(preset => preset.item === row.preset)?.hint??'')}
              onChange={event => updateCoverage(row.id, { limit: event.target.value })} /></Field>
            <Field label="自負額"><input value={row.deductible ?? ''}
              onChange={event => updateCoverage(row.id, { deductible: event.target.value })} /></Field>
            <MeasureInput label="保費" measure="money" name={'premium-' + row.id} value={row.premium ?? ''}
              onChange={next => updateCoverage(row.id, { premium: next === '' ? undefined : Number(next) })} />
            <button type="button" onClick={() => removeCoverage(row.id)}>{trUI("移除")}</button>
          </div>)}
          <button type="button" onClick={() => addCoverage()}>{trUI("＋ 自訂保障項目")}</button>
          {premiumTotal !== undefined && <small>{trUI("各項保費合計")} {money(premiumTotal)}</small>}
        </>}
        <Field label={kind === 'inspection' || kind === 'emission' ? '已驗日' : '已繳日'}>
          <input name="paidOn" type="date" value={paidOn} onChange={event => setPaidOn(event.target.value)} />
        </Field>
        <small>{trUI("填了已繳（驗）日才會計入養車成本")}</small>
        <Text label="備註" name="note" initial={edit?.note} />
        <SpreadFields key={insured ? 'insurance' : 'other'} months={edit?.months} startMonth={edit?.startMonth}
          at={at || undefined} defaultMonths={!edit && insured ? 12 : 1} />
      </>}
      {edit && <button type="button" disabled={busy} onClick={() => void remove()}>{trUI("刪除這筆")}</button>}
      <button type="button" disabled={busy} onClick={() => close()}>{trUI("取消")}</button>
    </Card>
  </Form>;
}

export const costSections = {
  overview: '養車成本總表',
  records: '支出紀錄',
  categories: '支出分類統計',
  yearly: '年度費用統計',
  depreciation: '車輛折舊估算',
  trend: '長期成本分析',
} as const;

export function CostMenu() {
  return <CostOverview initialTab="overview" />;
}

export function Cost({ section }: { section: keyof typeof costSections }) {
  if (section === 'overview' || section === 'yearly' || section === 'trend') return <CostOverview initialTab="overview" />;
  if (section === 'records') return <CostOverview initialTab="records" />;
  return <CostDetail section={section} />;
}

function CostDetail({ section }: { section: keyof typeof costSections }) {
  const { money, perDistance } = useDisplayUnits();
  const { t: trUI } = useUILanguage();
  const { vehicle, root, data, settings, saveSettings } = useRide();
  const nowYear = Number(today().slice(0, 4));
  const [view, setView] = useState<'year' | 'all'>('year');
  const [year, setYear] = useState(nowYear);
  const [adding, setAdding] = useState<{ kind: Expense['kind']; row?: Expense }>();
  const [status, setStatus] = useState('');
  const cost = costs(data, settings.include, view === 'all' ? undefined : year);
  const rideDistance = view === 'all' ? distance(mileageRecords(data, vehicle)) : distanceInRange(mileageRecords(data, vehicle), year + '-01-01', year + '-12-31');
  const years = Object.entries(cost.history).sort(([a], [b]) => b.localeCompare(a));
  const statistical = section === 'yearly' || section === 'categories';
  const groups = { energy: '能源補給', service: '保養維修', dues: '驗車稅金保險', extra: '其他支出' };
  async function save(form: FormData) {
    const base = adding?.row ? touch(adding.row) : newRow(vehicle.id);
    const row: Expense = { ...base, vehicleId: vehicle.id, at: value(form, 'at'), amount: number(form, 'amount') ?? 0,
      kind: value(form, 'kind') as Expense['kind'], note: value(form, 'note') };
    const title = form.has('title') ? value(form, 'title').trim() : '';
    if (title) row.title = title; else delete row.title;
    const months = spreadMonths({ months: number(form, 'months') });
    if (months > 1) { row.months = months; row.startMonth = value(form, 'startMonth') || row.at.slice(0, 7); }
    else { delete row.months; delete row.startMonth; }
    await repo.save({ expenses: [row] });
    setStatus('✓ 已記下 ' + expenseName(row) + ' ' + money(row.amount) + (months > 1 ? trUI("，分")+" " + months + " "+trUI("個月攤提") : ''));
    setAdding(undefined);
  }
  return <Page title={costSections[section]} back={root + '/cost'} layout="card-list-page cost-page">
    {statistical && <><Segments options={{ year: '單年度', all: '累計' }} current={view} change={setView} />
    {view === 'year' && <Field label="年度"><select value={year} onChange={event => setYear(Number(event.target.value))}>
      {[...new Set([nowYear, ...Object.keys(cost.history).map(Number)])].sort((a, b) => b - a).map(value => <option key={value}>{value}</option>)}
    </select></Field>}
    <Card className="cost-tone"><small>{view === 'all' ? trUI("累計養車花費") : year + " "+trUI("年養車花費")}</small>
      <strong className="big">{money(cost.total)}</strong>
      <p>{trUI("每單位距離")} {perDistance(rideDistance ? cost.total / rideDistance : undefined)}</p>
      <Link className="button" to={root + '/energy/history'}>{trUI("看能源紀錄與油耗 ›")}</Link>
    </Card>
    </>}
    {section === 'records' && <><Card className="expense-quick"><h2>{trUI("記一筆停車・ETC・自訂項目")}</h2>
      <div className="expense-kinds">{(['parking', 'etc', 'other'] as Expense['kind'][]).map(kind =>
        <button key={kind} type="button" className={adding?.kind === kind && !adding.row ? 'primary' : ''}
          onClick={() => { setStatus(''); setAdding(adding?.kind === kind && !adding.row ? undefined : { kind }); }}>{trUI(expenseTypes[kind])}</button>)}</div>
      {adding && <Form key={adding.row?.id ?? adding.kind} save={save}>
        {adding.kind === 'other' || adding.kind === 'fine'
          ? <Select label="類型" name="kind" options={{ other: '自訂項目', fine: '罰單' }} initial={adding.kind} />
          : <input type="hidden" name="kind" value={adding.kind} />}
        <Text label="日期" name="at" type="date" initial={adding.row?.at ?? today()} required />
        <MeasureInput label="金額" measure="money" name="amount" initial={adding.row?.amount} required />
        {(adding.kind === 'other' || adding.kind === 'fine') &&
          <Text label="項目名稱（例：全景系統、行車記錄器）" name="title" initial={adding.row?.title} />}
        <SpreadFields {...adding.row} />
        <Text label="備註（例：信義區停車場、國道 3 號）" name="note" initial={adding.row?.note} />
        {adding.row && <button type="button" onClick={() => {
          if (window.confirm(trUI("刪除這筆支出？"))) void repo.remove('expenses', adding.row!.id).then(() => { setAdding(undefined); setStatus(trUI("已刪除")); });
        }}>{trUI("刪除這筆")}</button>}
        <button type="button" onClick={() => setAdding(undefined)}>{trUI("取消")}</button>
      </Form>}
      {status && <p className="drive-note ok" role="status">{status}</p>}
    </Card>
    {data.expenses.some(row => !row.deletedAt) && <h2 className="section-title">{trUI("其他支出紀錄（點一下可修改）")}</h2>}
    {chronological(data.expenses.filter(row => !row.deletedAt)).reverse().map(row =>
      <button key={row.id} type="button" className="card expense-row" onClick={() => { setStatus(''); setAdding({ kind: row.kind, row }); window.scrollTo({ top: 0, behavior: 'smooth' }); }}>
        <span className="between"><strong>{row.title || trUI(expenseName(row))}</strong><strong>{money(row.amount)}</strong></span>
        <small>{row.at}・{settings.include[row.kind] ? trUI("已計入成本") : trUI("未計入成本")}{row.note ? '・' + row.note : ''}</small>
        {spreadMonths(row) > 1 && <small className="expense-spread">{spreadLabel(row, money)}</small>}
      </button>)}</>}
    {section === 'categories' && <Card>{(Object.keys(groups) as (keyof typeof groups)[]).map(key =>
      <div className="between" key={key}>{key === 'dues' ? <Link to={root + '/dues'}>{trUI(groups[key])} ›</Link> : <span>{trUI(groups[key])}</span>}<strong>{money(cost.groups[key])}</strong></div>)}</Card>}
    {section === 'yearly' && view === 'year' && <Card><h2>{trUI("每月花費")}</h2>
      {Array.from({ length: 12 }, (_, i) => year + '-' + String(i + 1).padStart(2, '0')).filter(key => cost.monthly[key]).map(key =>
        <div className="between" key={key}><span>{Number(key.slice(5))} {trUI("月")}</span><strong>{money(cost.monthly[key])}</strong></div>)}
      {!Array.from({ length: 12 }).some((_, i) => cost.monthly[year + '-' + String(i + 1).padStart(2, '0')]) && <p>{trUI("這一年尚無花費")}</p>}
      {[...data.expenses, ...data.dues.filter(row => row.paidOn)].some(row => !row.deletedAt && spreadMonths(row) > 1) && <small>{trUI("有設定攤提的支出已平均分到各月份。")}</small>}
    </Card>}
    {section === 'depreciation' && <CarValue />}
    {section === 'trend' && <Card>
      <div className="between"><h2>{trUI("累計養車花費")}</h2><strong>{money(costs(data, settings.include).total)}</strong></div>
      {!years.length && <p>{trUI("尚無歷年度花費")}</p>}
      {years.map(([key, amount], index) => <div className="between" key={key}>
        <span>{key} {trUI("年")}</span><strong>{money(amount)}</strong>
        {years[index + 1] && Number(years[index + 1][0]) === Number(key) - 1 &&
          <small>{trUI("年差")} {money(amount - years[index + 1][1])}</small>}
      </div>)}
      <small>{trUI("以已記錄的成本比較各年，當年度會隨新紀錄更新。")}</small>
    </Card>}
    {section === 'categories' && <Card><h2>{trUI("計入養車成本")}</h2>
      {(Object.keys(expenseTypes) as Expense['kind'][]).map(kind =>
        <Toggle key={kind} label={trUI(expenseTypes[kind])} checked={settings.include[kind] !== false} onChange={checked => {
          void saveSettings({ ...settings, include: { ...settings.include, [kind]: checked } }).catch(() => setStatus(trUI("更新失敗，請重試")));
        }} />)}
      <small>{trUI("關掉的類型仍會記錄，只是不算進上面的養車花費。")}</small>
    </Card>}
    {section === 'categories' && status && <p role="alert">{status}</p>}
  </Page>;
}

const shortSource = { insurance: '保險現值', market: '中古行情' } as const;

function CarValue() {
  const { money, perDistance } = useDisplayUnits();
  const { t: trUI } = useUILanguage();
  const { vehicle, root, data, settings } = useRide();
  const [editing, setEditing] = useState<{ row?: Valuation }>();
  const [status, setStatus] = useState('');
  const car = carValue(vehicle, today());
  const rows = [...(vehicle.valuations ?? [])].sort((a, b) => b.at.localeCompare(a.at));
  const newest = rows[0];
  const lost = newest && car ? depreciation(vehicle, newest).lost : undefined;
  const allCost = costs(data, settings.include).total;
  const allDistance = distance(mileageRecords(data, vehicle));
  async function store(valuations: Valuation[], message: string) {
    const next: Vehicle = touch({ ...vehicle, valuations });
    await repo.save({ vehicles: [next] });
    setEditing(undefined);
    setStatus(message);
  }
  async function save(form: FormData) {
    const amount = number(form, 'amount');
    if (!amount) throw new Error('請輸入車價');
    const row: Valuation = { id: editing?.row?.id ?? crypto.randomUUID(), at: value(form, 'at'),
      amount, source: value(form, 'source') as Valuation['source'], note: value(form, 'note') || undefined };
    await store([...(vehicle.valuations ?? []).filter(item => item.id !== row.id), row], '✓ 已記下 ' + valuationSources[row.source] + ' ' + money(amount));
  }
  return <Card className="car-value"><h2>{trUI("車價攤提")}</h2>
    <small>{trUI("車價與折舊分開顯示，不算進上方的養車花費。")}</small>
    {!car && <p>{trUI("到")} <Link to={root + '/settings/vehicle'}>{trUI("車輛資料與規格")}</Link> {trUI("填購車日與購車價格，就會自動算持有月數與每月車價成本。")}</p>}
    {car && <>
      <div className="between"><span>{trUI("購車價格（")}{vehicle.purchasedOn}）</span><strong>{money(car.price)}</strong></div>
      <div className="between"><span>{trUI("已持有")}</span><strong>{monthsLabel(car.months)}</strong></div>
      <div className="between"><span>{trUI("每月車價成本")}</span><strong>{money(Math.round(car.perMonth))}</strong></div>
      {car.latest.map(row => <div key={row.source} className="car-value-latest">
        <div className="between"><span>{shortSource[row.source]}</span><strong>{money(row.amount)}</strong></div>
        <small>{row.at} {trUI("估值・已折舊")} {money(Math.round(row.lost))}（{num(row.percent, 1)}{trUI("%）・每月折舊")} {money(Math.round(row.perMonth ?? 0))}</small>
      </div>)}
      {car.latest.length === 2 && <div className="car-value-latest">
        <div className="between"><span>{trUI("保險與行情差")}</span><strong>{money(Math.abs(car.latest[0].amount - car.latest[1].amount))}</strong></div>
        <small>{car.latest[0].amount >= car.latest[1].amount ? trUI("保險現值比中古行情高") : trUI("中古行情比保險現值高")}</small></div>}
      {lost !== undefined && allDistance > 0 && <div className="between"><span>{trUI("含折舊的單位距離成本")}</span>
        <strong>{perDistance((allCost + lost) / allDistance)}</strong></div>}
    </>}
    {!editing && <button type="button" onClick={() => { setStatus(''); setEditing({}); }}>{trUI("＋ 記一筆車價估值")}</button>}
    {editing && <Form key={editing.row?.id ?? 'new'} save={save}>
      <Select label="來源" name="source" options={valuationSources} initial={editing.row?.source ?? 'insurance'} />
      <Text label="日期" name="at" type="date" initial={editing.row?.at ?? today()} required />
      <MeasureInput label="金額" measure="money" name="amount" initial={editing.row?.amount} required />
      <Text label="備註（例：國泰產險續保單、8891 同款行情）" name="note" initial={editing.row?.note} />
      {editing.row && <button type="button" onClick={() => {
        if (window.confirm(trUI("刪除這筆車價估值？"))) void store((vehicle.valuations ?? []).filter(item => item.id !== editing.row!.id), '已刪除');
      }}>{trUI("刪除這筆")}</button>}
      <button type="button" onClick={() => setEditing(undefined)}>{trUI("取消")}</button>
    </Form>}
    {status && <p className="drive-note ok" role="status">{status}</p>}
    {rows.length > 0 && <><h3>{trUI("估值紀錄（點一下可修改）")}</h3>
      {rows.map(row => {
        const change = car ? depreciation(vehicle, row) : undefined;
        return <button key={row.id} type="button" className="expense-row" onClick={() => { setStatus(''); setEditing({ row }); }}>
          <span className="between"><span>{row.at}・{shortSource[row.source]}</span><strong>{money(row.amount)}</strong></span>
          {change && <small>{trUI("已折舊")} {num(change.percent, 1)}%{row.note ? '・' + row.note : ''}</small>}
          {!change && row.note && <small>{row.note}</small>}
        </button>;
      })}</>}
  </Card>;
}

function expenseName(row: Pick<Expense, 'kind' | 'title'>) {
  return row.title || expenseTypes[row.kind];
}

function spreadLabel(row: Expense | Due, money: (amount: number) => string) {
  const at = 'at' in row ? row.at : row.paidOn || row.startsOn || row.dueOn;
  const shares = expenseShares({ ...row, at, amount: row.amount ?? 0 });
  const month = (key: string) => key.replace('-', '/');
  const each = shares.every(share => share.value === shares[0].value) ? '每月 ' + money(shares[0].value) : '每月約 ' + money(shares.at(-1)!.value);
  return '分 ' + shares.length + ' 個月攤提（' + month(shares[0].month) + '～' + month(shares.at(-1)!.month) + '），' + each;
}

function SpreadFields({ months: initialMonths, startMonth, at, defaultMonths = 1, fixedStart = false }: {
  months?: number; startMonth?: string; at?: string; defaultMonths?: number; fixedStart?: boolean;
}) {
  const { t: trUI } = useUILanguage();
  const [text, setText] = useState(String(spreadMonths({ months: initialMonths ?? defaultMonths })));
  const months = spreadMonths({ months: Number(text) });
  const setMonths = (count: number) => setText(String(count));
  const [chosenStart, setStart] = useState<string>();
  const start = chosenStart ?? (startMonth || (at ?? today()).slice(0, 7));
  const end = addMonths(start + '-01', months - 1).slice(0, 7);
  return <>
    <Field label={'攤提月數（1–' + maxSpreadMonths + '，1 = 不攤提）'}>
      <input name="months" type="number" inputMode="numeric" min={1} max={maxSpreadMonths} step={1} value={text} required
        onChange={event => setText(event.target.value)} />
    </Field>
    <div className="spread-presets" role="group" aria-label={trUI("常用攤提月數")}>{[1, 3, 6, 12, 24, 36].map(count =>
      <button key={count} type="button" aria-pressed={months === count} className={months === count ? 'primary' : ''}
        onClick={() => setMonths(count)}>{count === 1 ? trUI("不攤提") : count + " "+trUI("個月")}</button>)}</div>
    {months > 1 && fixedStart && <small>{trUI("從每年繳費日所在月份開始攤提")}</small>}
    {months > 1 && !fixedStart && <>
      <Field label="從哪個月開始攤"><input name="startMonth" type="month" value={start} required
        onChange={event => setStart(event.target.value)} /></Field>
      <small>{/^\d{4}-\d{2}$/.test(start) ? '金額會平均分到 ' + start.replace('-', '/') + '～' + end.replace('-', '/') + '，共 ' + months + " "+trUI("個月；紀錄仍是一筆，保留實際繳費日與總額。") : trUI("請選起始月份")}</small>
    </>}
  </>;
}

export function Calendar() {
  const { money } = useDisplayUnits();
  const {language:calendarLocale}=useLocale();
  const { t: trUI } = useUILanguage();
  const { t } = useLocale();
  const ride = useRide();
  const initial = today().slice(0, 7);
  const [month, setMonth] = useState(initial);
  const [day, setDay] = useState('');
  const [view, setView] = useState<'timeline' | 'calendar'>('calendar');
  const first = month + '-01';
  const offset = new Date(first + 'T00:00:00Z').getUTCDay();
  const days = Math.round((Date.parse(addMonths(first, 1)) - Date.parse(first)) / DAY);
  const records = calendarEvents(ride, money).filter(row => row.at.startsWith(month));
  const marks = reminderEvents(ride.data.reminders, month);
  const events = chronological<CalendarRecord | typeof marks[number]>([...records, ...marks]).reverse();
  const shown = events.filter(row => !day || row.at.startsWith(day));
  function shift(count: number) { setMonth(addMonths(first, count).slice(0, 7)); setDay(''); }
  return <Page title={trUI("車輛月曆")} back={ride.root} layout={view === 'calendar' ? 'calendar-page' : undefined}>
    <Banner name="calendar"/>
    <Segments options={{ calendar: '月曆', timeline: '大事紀' }} current={view} change={next => { setView(next); setDay(''); }} />
    <Card>
      <div className="between"><button aria-label={trUI("上個月")} onClick={() => shift(-1)}>‹</button>
        <strong>{new Intl.DateTimeFormat(calendarLocale,{month:'long',year:'numeric'}).format(new Date(month+'-01T12:00:00'))}</strong><button aria-label={trUI("下個月")} onClick={() => shift(1)}>›</button></div>
      {view === 'calendar' && <div className="month-grid">
        {trUI('日一二三四五六').split('').map((label,i) => <small key={i}>{label}</small>)}
        {Array.from({ length: offset }, (_, i) => <span key={'blank-' + i} />)}
        {Array.from({ length: days }, (_, i) => {
          const date = month + '-' + String(i + 1).padStart(2, '0');
          const dayRecords = records.filter(row => row.at.startsWith(date));
          const colors = [...new Set(dayRecords.map(row => row.color ?? 'record'))];
          const count = dayRecords.length;
          const pending = marks.filter(row => row.at === date && !row.done).length;
          const finished = marks.filter(row => row.at === date && row.done).length;
          return <button key={date} className={[day === date ? 'selected' : '', date === today() ? 'today' : ''].join(' ')} aria-pressed={day === date}
            aria-label={date + '，' + count + " "+trUI("件記事") + (pending + finished ? '，' + (pending + finished) + " "+trUI("則提醒") : '')} onClick={() => setDay(day === date ? '' : date)}>{i + 1}
            {(count > 0 || pending + finished > 0) && <span className="dots" aria-hidden="true">
              {pending > 0 && <i className="dot-reminder" />}{finished > 0 && <i className="dot-done" />}
              {colors.map(color => <i key={color} className={'dot-' + color} />)}</span>}</button>;
        })}
      </div>}
      {view === 'calendar' && <small className="calendar-legend"><i className="dot-service" />{trUI("保養")}　<i className="dot-tax" />{trUI("稅費")}　<i className="dot-insurance" />{trUI("保險")}　<i className="dot-reminder" />{trUI("提醒")}　<i className="dot-done" />{trUI("已完成提醒")}　<i className="dot-record" />{trUI("其他紀錄")}</small>}
    </Card>
    <div className="calendar-events">
      <Link className="button primary" to={ride.root + '/reminders?new&date=' + (day || (month === initial ? today() : first))}>
        ＋ {day ? shortDate(day) + ' ' : ''}{t('新增提醒')}</Link>
      {!shown.length && <Card>{day ? trUI("這天沒有記事") : trUI("這個月沒有記事")}</Card>}
      {shown.map(event => 'reminderId' in event
        ? <Link key={event.id} className={'card calendar-reminder' + (event.done ? ' done' : '')} to={ride.root + '/reminders?edit=' + event.reminderId}>
          <small>{event.at}・{trUI(event.category)}</small><strong>{event.title}</strong></Link>
        : <Card key={event.id}><small>{showAt(event.at)}・{trUI(event.category)}</small><strong>{event.color==='insurance'||event.color==='record'||event.color==='tax'?trUI(event.title):event.title}</strong></Card>)}
    </div>
  </Page>;
}
