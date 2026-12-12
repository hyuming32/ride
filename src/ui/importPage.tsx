import { useLocale as useUILanguage } from './locale';
import { Fragment, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import { writeCsv } from '../core/csv';
import { readImportFile, xlsxMime, type DuplicateChoice, type ImportRow, type ImportTable } from '../core/importTable';
import { today } from '../core/time';
import { writeXlsx } from '../core/xlsx';
import { download } from '../data/exchange';
import type { Bundle, Vehicle } from '../data/model';
import { repo } from '../data/repo';
import { useRide } from './context';
import { Card, Field, num, Page } from './shared';

export type ImportColumn<P> = {
  label: string;
  cell: (row: P) => ReactNode;
  required?: boolean;
  heading?: string;
};

export const importYesNo = (value: boolean | undefined) =>
  value === undefined ? undefined : value ? '是' : '否';

export const importOptionalNumber = (value: number | undefined, calculated = false) =>
  value === undefined ? undefined : importNumber(value, calculated);

interface ImportConfig<R, P extends ImportRow> {
  label: string;
  templateName: string;
  section: 'energy' | 'maintenance';
  destination: 'history' | 'service';
  help: string;
  duplicateKey: string;
  template: ImportTable;
  columns: readonly ImportColumn<P>[];
  eligible?: (vehicle: Vehicle) => boolean;
  load: (id: string) => Promise<R[]>;
  build: (table: ImportTable, existing: R[], vehicle: Vehicle, defaultYear: number) => P[];
  convert: (rows: P[], existing: R[], vehicle: Vehicle, choice: DuplicateChoice) =>
    { bundle: Bundle; added: number; overwritten: number; skipped: number };
}

const importStatuses = {
  error: { symbol: '✕', label: '有錯誤' },
  warning: { symbol: '!', label: '有警告' },
  duplicate: { symbol: '⧉', label: '已有紀錄' },
  ready: { symbol: '✓', label: '可匯入' },
} as const;

export function importNumber(value: number | undefined, calculated = false) {
  const shown = value !== undefined && Number.isFinite(value) ? num(value, 2) : '—';
  return calculated ? <span className="fuel-import-calculated">{shown} <small aria-label="自動推算">算</small></span> : shown;
}

export function ImportPage<R, P extends ImportRow>({ config }: { config: ImportConfig<R, P> }) {
  const { t: trUI } = useUILanguage();
  const { vehicle: current, root } = useRide();
  const navigate = useNavigate();
  const [vehicles, setVehicles] = useState<Vehicle[]>();
  const thisYear = Number(today().slice(0, 4));
  const [defaultYear, setDefaultYear] = useState(thisYear);
  const [id, setId] = useState(current.id);
  const [table, setTable] = useState<ImportTable>();
  const [name, setName] = useState('');
  const [snapshot, setSnapshot] = useState<{ id: string; records: R[] }>();
  const [choice, setChoice] = useState<DuplicateChoice>();
  const [fileError, setFileError] = useState('');
  const [loadError, setLoadError] = useState('');
  const [saveError, setSaveError] = useState('');
  const [reading, setReading] = useState(false);
  const [saving, setSaving] = useState(false);
  const savingLock = useRef(false);
  const vehicle = vehicles?.find(row => row.id === id);
  const records = snapshot?.id === id ? snapshot.records : undefined;

  useEffect(() => {
    let active = true;
    void repo.list('vehicles').then(rows => {
      if (active) setVehicles(rows.filter(row => config.eligible?.(row) ?? true));
    }).catch(() => { if (active) setLoadError('無法載入車輛，請返回後重試'); });
    return () => { active = false; };
  }, [config]);

  useEffect(() => {
    let active = true;
    setSnapshot(undefined);
    setLoadError('');
    if (vehicle) {
      void config.load(vehicle.id).then(rows => {
        if (active) setSnapshot({ id: vehicle.id, records: rows });
      }).catch(() => { if (active) setLoadError('無法載入這台車的紀錄，請重新選擇車輛'); });
    }
    return () => { active = false; };
  }, [config, vehicle]);

  const rows = useMemo(() => table && vehicle && records ? config.build(table, records, vehicle, defaultYear) : [],
    [config, table, vehicle, records, defaultYear]);
  const columns: readonly ImportColumn<P>[] = [
    { label: '年度', cell: row => row.year },
    { label: '時間', cell: row => row.time },
    ...config.columns,
  ];
  const preview = columns.map(column => ({ ...column, cells: rows.map(row => column.cell(row) ?? row.entered?.[column.heading ?? column.label]) }))
    .filter(column => column.required || column.cells.some(cell => cell !== undefined));
  const valid = rows.filter(row => !row.errors.length);
  const duplicates = valid.filter(row => row.duplicateOf !== undefined).length;
  const overwriteBlocked = choice === 'overwrite' ? valid.filter(row => row.overwriteErrors?.length).length : 0;
  const needsChoice = duplicates > 0 && !choice;
  const count = valid.length - (choice === 'skip' ? duplicates : overwriteBlocked);
  const busy = saving || reading;

  function template(format: 'csv' | 'xlsx') {
    const file = 'RideWell-' + config.templateName + '匯入範本.' + format;
    if (format === 'csv') {
      download(file, writeCsv(config.template.map(row => row.map(String))), 'text/csv;charset=utf-8');
    } else {
      const bytes = writeXlsx(config.template, { colWidths: config.template[0].map(heading => Math.max(12, String(heading).length * 2 + 4)), sheetName: config.label });
      download(file, Uint8Array.from(bytes).buffer, xlsxMime);
    }
  }

  async function upload(file: File) {
    setReading(true);
    setTable(undefined);
    setName(file.name);
    setChoice(undefined);
    setFileError('');
    setSaveError('');
    try {
      const next = await readImportFile(file);
      if (!next.some(row => row.some(cell => String(cell).trim()))) throw new Error('檔案是空的');
      setTable(next);
    } catch (error) {
      setFileError('讀取檔案失敗。' + (error instanceof Error && /[\u4e00-\u9fff]/.test(error.message)
        ? error.message : '請確認檔案可開啟且格式正確'));
    } finally {
      setReading(false);
    }
  }

  async function save() {
    if (!table || !vehicle || !count || needsChoice || busy || savingLock.current) return;
    const overwriteCount = choice === 'overwrite' ? duplicates - overwriteBlocked : 0;
    const overwrite = overwriteCount ? '\n會覆蓋 ' + overwriteCount + ' 筆現有紀錄。' : '';
    if (!window.confirm(`要把 ${count} 筆${config.label}匯入「${vehicle.name}」嗎？${overwrite}`)) return;
    savingLock.current = true;
    setSaving(true);
    setSaveError('');
    try {
      const [latest, available] = await Promise.all([config.load(id), repo.list('vehicles')]);
      const target = available.find(row => row.id === id && (config.eligible?.(row) ?? true));
      if (!target) {
        setVehicles(available.filter(row => config.eligible?.(row) ?? true));
        setSaveError('這台車輛已無法匯入，請重新選擇');
        return;
      }
      const refreshed = config.build(table, latest, target, defaultYear);
      const changed = JSON.stringify(refreshed) !== JSON.stringify(rows);
      if (changed) {
        setVehicles(previous => previous?.map(row => row.id === id ? target : row));
        setSnapshot({ id, records: latest });
        setChoice(undefined);
        setSaveError('資料比對結果已更新，請重新確認預覽');
        return;
      }
      const result = config.convert(refreshed, latest, target, choice ?? 'skip');
      await repo.save(result.bundle);
      const details = [
        result.overwritten ? '覆蓋 ' + result.overwritten + ' 筆' : '',
        result.skipped ? '跳過 ' + result.skipped + ' 筆' : '',
      ].filter(Boolean);
      const notice = `已匯入 ${result.added + result.overwritten} 筆${config.label}` +
        (details.length ? '（' + details.join('、') + '）' : '');
      navigate('/v/' + id + '/' + config.section + '/' + config.destination, {
        state: config.destination === 'history' ? { notice, period: 'total' } : { notice },
      });
    } catch {
      setSaveError('匯入失敗，請重試');
    } finally {
      savingLock.current = false;
      setSaving(false);
    }
  }

  const issue = fileError || loadError || saveError ||
    (vehicles && !vehicles.length ? '找不到可匯入的車輛' : '') ||
    (table && records && !rows.length ? '找不到任何資料列。請填寫資料並移除範例標記。' : '');

  return <Page title={trUI("批次匯入") + ' ' + trUI(config.label)} back={root + '/' + config.section} layout="import-page">
    <Card>
      <ol className="fuel-import-steps">
        <li>{trUI("下載範本")}</li>
        <li>{trUI("填好存檔")}</li>
        <li>{trUI("選車輛並上傳")}</li>
      </ol>
      <div className="wrap">
        <button type="button" onClick={() => template('xlsx')}>{trUI("下載 Excel 範本")}</button>
        <button type="button" onClick={() => template('csv')}>{trUI("下載 CSV 範本")}</button>
      </div>
      <small>{trUI("日期可輸入 20240315、民國 113/03/15 或月日 0315。只有月日時，優先使用檔案該列的年度。")} {trUI(config.help)}</small>
    </Card>
    <Card>
      <Field label="匯入到車輛">
        <select value={vehicle?.id ?? ''} disabled={busy || !vehicles?.length} onChange={event => {
          setSnapshot(undefined);
          setChoice(undefined);
          setSaveError('');
          setId(event.target.value);
        }}>
          {!vehicle && <option value="" disabled>{vehicles ? trUI("請選擇車輛") : trUI("載入車輛中…")}</option>}
          {vehicles?.map(row => <option key={row.id} value={row.id}>{row.name}</option>)}
        </select>
      </Field>
      <Field label="年度">
        <select value={defaultYear} disabled={busy} onChange={event => {
          setDefaultYear(Number(event.target.value));
          setChoice(undefined);
          setSaveError('');
        }}>
          {Array.from({ length: 21 }, (_, index) => thisYear - index)
            .map(year => <option key={year} value={year}>{year}</option>)}
        </select>
        <small>{trUI("日期只有月日且該列未填年度時使用。")}</small>
      </Field>
      <label className="upload button fuel-import-upload">{trUI("選擇檔案")}
        <input type="file" accept={'.xlsx,.csv,.txt,.xls,text/csv,text/plain,' + xlsxMime} disabled={busy || !vehicle}
          onChange={event => {
            const file = event.currentTarget.files?.[0];
            event.currentTarget.value = '';
            if (file) void upload(file);
          }} />
      </label>
      {name && <small>{name}</small>}
      {(reading || (vehicle && !records && !loadError)) &&
        <small role="status">{reading ? trUI("讀取檔案中…") : trUI("載入車輛紀錄中…")}</small>}
    </Card>
    {issue && <Card className="fuel-import-error"><div role="alert">{trUI(issue)}</div></Card>}
    {!!rows.length && <>
      <Card>
        <p>{trUI("共")} {rows.length} {trUI("列：可匯入")} {valid.length - overwriteBlocked} {trUI("筆、有問題")} {rows.length - valid.length + overwriteBlocked} {trUI("筆（不會匯入）、與現有紀錄重複")} {duplicates} {trUI("筆")}</p>
        <div className="fuel-import-scroll" role="region" aria-label={trUI("匯入預覽")} tabIndex={0}>
          <table className="fuel-import-table">
            <thead><tr>{['列號', '日期', '里程', ...preview.map(column => column.label)].map(label => <th key={label} scope="col">{label}</th>)}</tr></thead>
            <tbody>{rows.map((row, index) => {
              const duplicate = row.duplicateOf !== undefined;
              const errors = choice === 'overwrite' ? [...row.errors, ...(row.overwriteErrors ?? [])] : row.errors;
              const tone = errors.length ? 'error' : duplicate ? 'duplicate' : row.warnings.length ? 'warning' : 'ready';
              const status = importStatuses[tone];
              return <Fragment key={row.line}>
                <tr data-tone={tone}>
                  <th scope="row">
                    <span className="fuel-import-symbol" data-tone={tone} role="img" aria-label={status.label}>{status.symbol}</span>
                    {' '}{row.line}
                  </th>
                  <td>{row.date?.replaceAll('-', '/') ?? '—'}</td>
                  <td>{importNumber(row.odometer)}</td>
                  {preview.map(column => <td key={column.label}>{column.cells[index] ?? '—'}</td>)}
                </tr>
                {tone !== 'ready' && <tr className="fuel-import-reason" data-tone={tone}>
                  <td colSpan={3 + preview.length}>
                    <div className="fuel-import-reason-content">
                      {errors.map(error => <div key={error} data-tone="error">{error}</div>)}
                      {duplicate && <div data-tone="duplicate">{trUI("已有紀錄")}</div>}
                      {row.warnings.map(warning => <div key={warning} data-tone="warning">{warning}</div>)}
                    </div>
                  </td>
                </tr>}
              </Fragment>;
            })}</tbody>
          </table>
        </div>
      </Card>
      {duplicates > 0 && <Card className="fuel-import-duplicates">
        <p>{trUI("有")} {duplicates} {trUI("筆跟現有紀錄")}{trUI(config.duplicateKey)}</p>
        <div className="wrap" role="group" aria-label={trUI("重複紀錄處理方式")}>
          <button type="button" disabled={busy} aria-pressed={choice === 'overwrite'} onClick={() => setChoice('overwrite')}>{trUI("覆蓋現有紀錄")}</button>
          <button type="button" disabled={busy} aria-pressed={choice === 'skip'} onClick={() => setChoice('skip')}>{trUI("跳過這些列")}</button>
        </div>
        {needsChoice && <small>{trUI("請先選擇重複的紀錄要覆蓋還是跳過")}</small>}
      </Card>}
      <button className="primary" type="button" disabled={busy || needsChoice || count === 0} onClick={() => void save()}>
        {saving ? trUI("匯入中…") : trUI("匯入")+" " + count + " "+trUI("筆")}
      </button>
    </>}
  </Page>;
}
