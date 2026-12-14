import { OilIntervalInput } from './oilIntervalInput';
import { MeasureInput } from './measureInput';
import { UnitSettings } from './unitSettings';
import { useLocale as useUILanguage } from './locale';
import { LanguageTools } from './languageTools';
import { SectionMenu } from './sectionMenu';
import { Banner, currentStyle, changeStyle, styles, type Style } from './homeIcon';
import { appVersion } from '../version';
import { useEffect, useState } from 'react';
import { download, exportZip, importZip, sampleJsonl } from '../data/exchange';
import { defaultColors, expenseTypes, type Settings } from '../data/model';
import { repo } from '../data/repo';
import { isPersisted } from '../data/storage';
import { backupVehicle, driveAvailable, driveSignedIn, folderUrl, lastBackup, preloadDrive, rememberBackup, rememberLocalExport, restoreAll, signIn, signOut } from '../sync/drive';
import { isLanguage, languages, useLocale } from './locale';
import { useRide } from './context';
import { Card, Field, Form, Page, Text, Toggle, number, value } from './shared';

const colorLabels = { energy: '加油／充電', maintenance: '保養', dues: '驗車稅金保險', cost: '養車成本', calendar: '月曆' } as const;

export const settingSections = {
  language: '語系／Language',
  appearance: '介面配色',
  units: '單位設定',
  drive: '雲端同步',
  exchange: '匯出／匯入資料',
  preferences: '進階設定',
  about: '關於 RideWell',
} as const;

export function SettingsMenu() {
  const { t: trUI } = useUILanguage();
  return <SectionMenu title={trUI("設定")} icon="settings" items={[
    { label: '車輛資訊管理', path: 'settings/vehicle' },
    ...Object.entries(settingSections).map(([key, label]) => ({ label, path: 'settings/' + key })),
  ]} />;
}

export function SettingsPage({ section }: { section: keyof typeof settingSections }) {
  const { t: trUI } = useUILanguage();
  const { language, setLanguage, t } = useLocale();
  const { vehicle, root, data, settings, saveSettings } = useRide();
  const [look, setLook] = useState(currentStyle);
  const [temporary, setTemporary] = useState(false);
  const [status, setStatus] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (section === 'drive') preloadDrive(); }, [section]);
  const [driveTask, setDriveTask] = useState<'backup' | 'backupAll' | 'restore' | 'signout' | 'signin'>();
  const [driveNote, setDriveNote] = useState<{ kind: 'progress' | 'ok' | 'error'; text: string; link?: string }>();
  const [last, setLast] = useState(() => lastBackup(vehicle.id));
  const [persisted, setPersisted] = useState<boolean>();
  useEffect(() => { setLast(lastBackup(vehicle.id)); setDriveNote(undefined); }, [vehicle.id]);
  useEffect(() => {
    if (section !== 'drive' && section !== 'exchange') return;
    let active = true;
    void isPersisted().then(result => { if (active) setPersisted(result); });
    return () => { active = false; };
  }, [section]);
  async function driveRun(kind: 'backup' | 'backupAll' | 'restore' | 'signout' | 'signin', operation: () => Promise<{ text: string; link?: string }>) {
    setDriveTask(kind);
    setDriveNote({ kind: 'progress', text: kind === 'signout' ? '登出中…' : '連線 Google…' });
    try { setDriveNote({ kind: 'ok', ...(await operation()) }); }
    catch (error) { setDriveNote({ kind: 'error', text: error instanceof Error ? error.message : '處理失敗，請重試' }); }
    finally { setDriveTask(undefined); }
  }
  const persistenceNote = persisted === undefined ? null : <small>{t(persisted
    ? '這台裝置已設為持久儲存，瀏覽器不會自動清除資料'
    : '瀏覽器在空間不足或久未使用時可能清除資料，請定期備份。iPhone 請把 RideWell 加到主畫面。')}</small>;
  const clock = (iso: string) => new Date(iso).toLocaleString(language === 'zh-Hant' ? 'zh-TW' : language, { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false });
  async function task(operation: () => Promise<string>) {
    setBusy(true);
    setStatus('');
    try { setStatus(await operation()); }
    catch (error) { setStatus(error instanceof Error ? error.message : trUI("處理失敗，請重試")); }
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
    setStatus(trUI("已儲存設定"));
  }
  return <Page title={settingSections[section]} back={root + '/settings'} layout="settings-page">
    {section === 'appearance' && <Card className="look-card">
      <h2>{t('外觀風格')}</h2>
      <div className="look-grid" role="group" aria-label={t('外觀風格')}>
        {(Object.keys(styles) as Style[]).map(id =>
          <button type="button" key={id} data-look={id} aria-pressed={look === id}
            onClick={() => {setLook(id); setTemporary(!changeStyle(id));}}>
            <Banner name="maintenance" style={id}/><span>{t(styles[id])}</span>
            {look === id && <b aria-hidden="true">✓</b>}
          </button>)}
      </div>
      <small role="status">{t(temporary ? '僅本次有效' : '已套用至本機')} · {t(styles[look])}</small>
    </Card>}
    {section === 'language' && <Card className="language-card">
      <Field label="語系">
        <select value={language} onChange={event => {
          const selected = event.currentTarget.value;
          if (isLanguage(selected)) setLanguage(selected);
        }}>
          {Object.entries(languages).map(([code, label]) => <option key={code} value={code} lang={code}>{label}</option>)}
        </select>
      </Field><LanguageTools/>
    </Card>}
    {section === 'units' && <UnitSettings/>}
    {section === 'preferences' && <Form key={settings.updatedAt} save={save} label="儲存設定">
      <Card><h2>{t('保養與提醒')}</h2>
        <Toggle name="advanced" label="進階保養模式" checked={settings.advanced} />
        <Toggle name="reminders" label="主選單顯示重要提醒" checked={settings.reminders} />
        {vehicle.powertrain !== 'ev' && <OilIntervalInput initial={settings.oilKm} />}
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
        <MeasureInput label="家用電價" measure="electricPrice" name="homeRate" initial={settings.homeRate} />
        <MeasureInput label="換電月租預設金額" measure="money" name="swapFee" initial={settings.monthlySwapAmount} />
        <Text label="換電月租每月自動入帳日（選填）" name="swapDay" type="number" initial={settings.monthlySwapDay} max={31} />
        <small>{t('到設定日期後開啟這台車時入帳；當月已有換電月租紀錄時略過。')}</small>
      </Card>}
      <Card><h2>{t('計入養車成本')}</h2>
        {(Object.keys(expenseTypes) as (keyof typeof expenseTypes)[]).map(key =>
          <Toggle key={key} name={key} label={expenseTypes[key]} checked={settings.include[key] !== false} />)}
      </Card>
      <Card><h2>{t('辨識學習資料')}</h2>
        <Toggle label="同意在這台裝置保存辨識樣本" name="learning" checked={settings.learning} />
        <small>{t('樣本含照片、辨識座標及修正數字，最多保留 300 筆。照片會移除 EXIF，影像內可見文字仍會留存。')}</small>
      </Card>
    </Form>}
    {section === 'exchange' && <Card><h2>{t('匯出與匯入')}</h2>
      <button disabled={busy} onClick={() => void task(async () => {
        const zip = await exportZip(repo, vehicle.id);
        download('ridewell-' + vehicle.id + '.zip', Uint8Array.from(zip).buffer, 'application/zip');
        rememberLocalExport(vehicle.id);
        return '已匯出車輛備份';
      })}>{t('匯出車輛備份 ZIP')}</button>
      <label className="upload button">{t('匯入車輛備份 ZIP')}<input type="file" accept=".zip,application/zip" disabled={busy}
        onChange={event => {
          const file = event.target.files?.[0];
          event.target.value = '';
          if (file) void task(async () => t('已匯入 {count} 台車', { count: await importZip(repo, file) }));
        }} /></label>
      {persistenceNote}
    </Card>}
    {section === 'drive' && <Card><h2>{t('Google 雲端硬碟')}</h2>
      {driveAvailable() ? <>
        <p>{t(driveSignedIn() ? '已登入 Google' : '尚未登入')}・{last ? <>{t('上次備份：')}<strong>{clock(last.at)}</strong>（<a href={folderUrl(last.folderId)} target="_blank" rel="noopener">{t('在雲端硬碟打開')}</a>）</> : t('這台車還沒備份過')}</p>
        <small>{t('備份會放在你雲端硬碟的「RideWell／車輛名稱」資料夾：一份完整備份 ZIP（還原用），加上每類紀錄一份 Google 試算表（方便閱讀）。RideWell 只能存取自己建立的檔案。')}</small>
        {!driveSignedIn() && <button type="button" disabled={!!driveTask} onClick={() => void driveRun('signin', async () => {
          await signIn();
          return { text: t('已登入 Google') };
        })}>{t('登入 Google')}</button>}
        <button className="primary" disabled={!!driveTask} onClick={() => void driveRun('backup', async () => {
          await signIn();
          const dir = await backupVehicle(repo, vehicle, text => setDriveNote({ kind: 'progress', text }));
          const saved = rememberBackup(vehicle.id, dir);
          setLast(saved);
          return { text: t('✓ 已備份完成 {time}', { time: clock(saved.at) }), link: folderUrl(dir) };
        })}>{t(driveTask === 'backup' ? '備份中…' : '備份這台車到雲端硬碟')}</button>
        <button disabled={!!driveTask} onClick={() => void driveRun('backupAll', async () => {
          await signIn();
          const vehicles = await repo.list('vehicles');
          for (const [index, item] of vehicles.entries()) {
            const prefix = t('第 {current}／{total} 台：{name}', { current: index + 1, total: vehicles.length, name: item.name || t('車輛') });
            setDriveNote({ kind: 'progress', text: prefix });
            const dir = await backupVehicle(repo, item, text => setDriveNote({ kind: 'progress', text: prefix + ' · ' + text }));
            const saved = rememberBackup(item.id, dir);
            if (item.id === vehicle.id) setLast(saved);
          }
          return { text: t('✓ 已備份 {count} 台車', { count: vehicles.length }) };
        })}>{t(driveTask === 'backupAll' ? '備份中…' : '備份全部車輛到雲端硬碟')}</button>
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
        {persistenceNote}
      </> : <p>{t('尚未設定')}</p>}
    </Card>}
    {section === 'about' && <Card><h2>{t('隱私權')}</h2><a href="/privacy.html" target="_blank" rel="noopener">{t('隱私權政策')}</a></Card>}
    {section === 'preferences' && <Card><h2>{t('辨識樣本管理')}</h2><small>{t('已保存 {count} 筆', { count: data.ocr_samples.length })}</small>
      <button disabled={busy} onClick={() => download('ocr_samples.jsonl', sampleJsonl(data.ocr_samples), 'application/x-ndjson')}>{t('匯出辨識樣本 JSONL')}</button>
      <button disabled={busy || !data.ocr_samples.length} onClick={() => {
        if (window.confirm(t('清除這台車的所有辨識學習樣本與學習照片？'))) {
          void task(async () => { await repo.clearLearning(vehicle.id); return '已清除學習資料'; });
        }
      }}>{t('刪除所有學習樣本')}</button>
    </Card>}
    {status && <p className="card" role="status">{t(status)}</p>}
    {section === 'about' && <p className="app-version">RideWell {appVersion} {trUI("預覽版")}</p>}
  </Page>;
}
