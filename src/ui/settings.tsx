import { appVersion } from '../version';
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { download, exportZip, importZip, sampleJsonl } from '../data/exchange';
import { defaultColors, expenseTypes, type Settings } from '../data/model';
import { repo } from '../data/repo';
import { backupVehicle, driveAvailable, driveSignedIn, folderUrl, lastBackup, preloadDrive, rememberBackup, restoreAll, signIn, signOut } from '../sync/drive';
import { isLanguage, languages, useLocale } from './locale';
import { useRide } from './context';
import { Card, Field, Form, Page, Text, Toggle, number, value } from './shared';

const colorLabels = { energy: '加油／充電', maintenance: '保養', dues: '驗車稅金保險', cost: '養車成本', calendar: '月曆' } as const;

export function SettingsPage() {
  const { language, setLanguage, t } = useLocale();
  const { vehicle, root, data, settings, saveSettings } = useRide();
  const [status, setStatus] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(preloadDrive, []);
  const [driveTask, setDriveTask] = useState<'backup' | 'restore' | 'signout'>();
  const [driveNote, setDriveNote] = useState<{ kind: 'progress' | 'ok' | 'error'; text: string; link?: string }>();
  const [last, setLast] = useState(() => lastBackup(vehicle.id));
  useEffect(() => { setLast(lastBackup(vehicle.id)); setDriveNote(undefined); }, [vehicle.id]);
  async function driveRun(kind: 'backup' | 'restore' | 'signout', operation: () => Promise<{ text: string; link?: string }>) {
    setDriveTask(kind);
    setDriveNote({ kind: 'progress', text: kind === 'backup' ? '連線 Google…' : kind === 'restore' ? '連線 Google…' : '登出中…' });
    try { setDriveNote({ kind: 'ok', ...(await operation()) }); }
    catch (error) { setDriveNote({ kind: 'error', text: error instanceof Error ? error.message : '處理失敗，請重試' }); }
    finally { setDriveTask(undefined); }
  }
  const clock = (iso: string) => new Date(iso).toLocaleString(language === 'zh-Hant' ? 'zh-TW' : language, { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false });
  async function task(operation: () => Promise<string>) {
    setBusy(true);
    setStatus('');
    try { setStatus(await operation()); }
    catch (error) { setStatus(error instanceof Error ? error.message : '處理失敗，請重試'); }
    finally { setBusy(false); }
  }

  async function save(form: FormData) {
    const reminderDays = [...new Set(value(form, 'days').split(/[,，\s]+/).filter(Boolean).map(Number))].sort((a, b) => b - a);
    if (!reminderDays.length || reminderDays.some(day => !Number.isInteger(day) || day < 0 || day > 365)) {
      throw new Error('提醒天數請填 0 到 365 的整數，以逗號分隔');
    }
    const day = number(form, 'swapDay');
    if (day !== undefined && (!Number.isInteger(day) || day < 1 || day > 31 || number(form, 'swapFee') === undefined)) {
      throw new Error('自動入帳請填月租金額，並設定每月 1 到 31 日');
    }
    const colors = Object.fromEntries(Object.keys(colorLabels).map(key => [key, value(form, key).toUpperCase()])) as Settings['colors'];
    const include = Object.fromEntries(Object.keys(expenseTypes).map(key => [key, form.has(key)])) as Settings['include'];
    await saveSettings({
      ...settings, advanced: form.has('advanced'), reminders: form.has('reminders'),
      learning: form.has('learning'), colors, include, reminderDays,
      palette: [...new Set([...settings.palette, ...Object.values(colors).filter(color => !Object.values(defaultColors).includes(color))])],
      oilKm: number(form, 'oilKm') || undefined, homeRate: number(form, 'homeRate'),
      monthlySwapAmount: number(form, 'swapFee'), monthlySwapDay: day,
    });
    setStatus('已儲存設定');
  }
  return <Page title="設定" back={root} layout="settings-page">
    <Card className="language-card">
      <Field label="語系">
        <select value={language} onChange={event => {
          const selected = event.currentTarget.value;
          if (isLanguage(selected)) setLanguage(selected);
        }}>
          {Object.entries(languages).map(([code, label]) => <option key={code} value={code} lang={code}>{label}</option>)}
        </select>
      </Field>
    </Card>
    <Link className="button" to={root + '/settings/vehicle'}>{t('車輛資料與規格 ›')}</Link>
    <Form key={settings.updatedAt} save={save} label="儲存設定">
      <Card><h2>{t('保養與提醒')}</h2>
        <Toggle name="advanced" label="進階保養模式" checked={settings.advanced} />
        <Toggle name="reminders" label="主選單顯示重要提醒" checked={settings.reminders} />
        {vehicle.powertrain !== 'ev' && <Text label="機油提醒里程（km，可留空）" name="oilKm" type="number" initial={settings.oilKm} />}
        <Text label="到期前提醒天數（逗號分隔）" name="days" initial={settings.reminderDays.join(', ')} required />
      </Card>
      <Card><h2>{t('選項方塊顏色')}</h2>
        {(Object.keys(colorLabels) as (keyof typeof colorLabels)[]).map(key =>
          <Field key={key} label={colorLabels[key]}><input aria-label={t(colorLabels[key])} name={key} type="color" list="ride-palette" defaultValue={settings.colors[key]} /></Field>)}
        <datalist id="ride-palette">{[...new Set([...Object.values(defaultColors), ...settings.palette])].map(color => <option key={color} value={color} />)}</datalist>
        <button type="button" disabled={busy} onClick={() => {
          const next = { ...settings, colors: { ...defaultColors } };
          void task(async () => { await saveSettings(next); return '已恢復預設顏色'; });
        }}>{t('恢復預設顏色')}</button>
      </Card>
      {vehicle.powertrain !== 'gas' && <Card><h2>{t('充電與換電')}</h2>
        <Text label="家用電價（元／度）" name="homeRate" type="number" initial={settings.homeRate} />
        <Text label="換電月租預設金額（元）" name="swapFee" type="number" initial={settings.monthlySwapAmount} />
        <Text label="換電月租每月自動入帳日（選填）" name="swapDay" type="number" initial={settings.monthlySwapDay} max={31} />
        <small>{t('到設定日期後開啟這台車時入帳；當月已有換電月租紀錄時略過。')}</small>
      </Card>}
      <Card><h2>{t('計入養車成本')}</h2>
        {(Object.keys(expenseTypes) as (keyof typeof expenseTypes)[]).map(key =>
          <Toggle key={key} name={key} label={expenseTypes[key]} checked={settings.include[key]} />)}
      </Card>
      <Card><h2>{t('辨識學習資料')}</h2>
        <Toggle label="同意在這台裝置保存辨識樣本" name="learning" checked={settings.learning} />
        <small>{t('樣本含照片、辨識座標及修正數字，最多保留 300 筆。照片會移除 EXIF，影像內可見文字仍會留存。')}</small>
      </Card>
    </Form>
    <Card><h2>{t('匯出與匯入')}</h2>
      <button disabled={busy} onClick={() => void task(async () => {
        const zip = await exportZip(repo, vehicle.id);
        download('ridewell-' + vehicle.id + '.zip', Uint8Array.from(zip).buffer, 'application/zip');
        return '已匯出車輛備份';
      })}>{t('匯出車輛備份 ZIP')}</button>
      <label className="upload button">{t('匯入車輛備份 ZIP')}<input type="file" accept=".zip,application/zip" disabled={busy}
        onChange={event => {
          const file = event.target.files?.[0];
          event.target.value = '';
          if (file) void task(async () => t('已匯入 {count} 台車', { count: await importZip(repo, file) }));
        }} /></label>
    </Card>
    <Card><h2>{t('Google 雲端硬碟')}</h2>
      {driveAvailable() ? <>
        <p>{t(driveSignedIn() ? '已登入 Google' : '尚未登入')}・{last ? <>{t('上次備份：')}<strong>{clock(last.at)}</strong>（<a href={folderUrl(last.folderId)} target="_blank" rel="noopener">{t('在雲端硬碟打開')}</a>）</> : t('這台車還沒備份過')}</p>
        <small>{t('備份會放在你雲端硬碟的「RideWell／車輛名稱」資料夾：一份完整備份 ZIP（還原用），加上每類紀錄一份 Google 試算表（方便閱讀）。RideWell 只能存取自己建立的檔案。')}</small>
        <button className="primary" disabled={!!driveTask} onClick={() => void driveRun('backup', async () => {
          await signIn();
          const dir = await backupVehicle(repo, vehicle, text => setDriveNote({ kind: 'progress', text }));
          const saved = rememberBackup(vehicle.id, dir);
          setLast(saved);
          return { text: t('✓ 已備份完成 {time}', { time: clock(saved.at) }), link: folderUrl(dir) };
        })}>{t(driveTask === 'backup' ? '備份中…' : '備份這台車到雲端硬碟')}</button>
        <button disabled={!!driveTask} onClick={() => {
          if (window.confirm(t('從雲端硬碟還原所有車輛？相同紀錄會以較新的版本為準。'))) {
            void driveRun('restore', async () => { await signIn(); setDriveNote({ kind: 'progress', text: '下載備份中…' }); return { text: t('✓ 已從雲端還原 {count} 台車', { count: await restoreAll(repo) }) }; });
          }
        }}>{t(driveTask === 'restore' ? '還原中…' : '從雲端硬碟還原')}</button>
        {driveSignedIn() && <button disabled={!!driveTask} onClick={() => void driveRun('signout', async () => { await signOut(); return { text: '已登出 Google' }; })}>{t('登出 Google')}</button>}
        {driveNote && <p className={'drive-note ' + driveNote.kind} role={driveNote.kind === 'error' ? 'alert' : 'status'}>
          {driveNote.kind === 'progress' && <span className="spinner" aria-hidden="true" />}{t(driveNote.text)}
          {driveNote.link && <> <a href={driveNote.link} target="_blank" rel="noopener">{t('在雲端硬碟打開')}</a></>}
        </p>}
      </> : <p>{t('尚未設定')}</p>}
    </Card>
    <Card><h2>{t('隱私權')}</h2><a href="/privacy.html" target="_blank" rel="noopener">{t('隱私權政策')}</a></Card>
    <Card><h2>{t('辨識樣本管理')}</h2><small>{t('已保存 {count} 筆', { count: data.ocr_samples.length })}</small>
      <button disabled={busy} onClick={() => download('ocr_samples.jsonl', sampleJsonl(data.ocr_samples), 'application/x-ndjson')}>{t('匯出辨識樣本 JSONL')}</button>
      <button disabled={busy || !data.ocr_samples.length} onClick={() => {
        if (window.confirm(t('清除這台車的所有辨識學習樣本與學習照片？'))) {
          void task(async () => { await repo.clearLearning(vehicle.id); return '已清除學習資料'; });
        }
      }}>{t('刪除所有學習樣本')}</button>
    </Card>
    {status && <p className="card" role="status">{t(status)}</p>}
    <p className="app-version">RideWell {appVersion}</p>
  </Page>;
}
