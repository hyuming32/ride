import { useMemo, useState } from 'react';
import { costBreakdown, type CostRange } from '../core/cost';
import { xlsxMime } from '../core/importTable';
import {
  buildReport, reportCostGroups, type ReportChargeStats, type ReportFuelStats, type ReportMonthlyEntry,
} from '../core/report';
import { reportCsvZip, reportFileName, reportXlsx } from '../core/reportExport';
import { today } from '../core/time';
import { estimateDepreciation } from '../core/vehicleValue';
import { download } from '../data/exchange';
import { useRide } from './context';
import { useDisplayUnits } from './displayUnits';
import { useLocale } from './locale';
import { num, Page, powers } from './shared';
import './report.css';

type Scope = 'year' | 'range' | 'all';

function formatAxisMoney(value: number): string {
  if (value === 0) return '0';
  if (Math.abs(value) >= 1000) {
    const k = value / 1000;
    return (Number.isInteger(k) ? String(k) : k.toFixed(1).replace(/\.0$/, '')) + 'k';
  }
  return String(Math.round(value));
}

function niceUpperBound(rawMax: number): { step: number; top: number } {
  const safe = rawMax > 0 ? rawMax : 4000;
  const rawStep = safe / 4;
  const mag = 10 ** Math.floor(Math.log10(rawStep));
  const norm = rawStep / mag;
  const nice = norm <= 1 ? 1 : norm <= 2 ? 2 : norm <= 2.5 ? 2.5 : norm <= 5 ? 5 : 10;
  const step = nice * mag;
  return { step, top: step * 4 };
}

function formatDiffPct(pct: number | undefined): { text: string; tone: 'up' | 'down' | 'flat' } | undefined {
  if (pct === undefined || !Number.isFinite(pct)) return undefined;
  const rounded = Math.round(pct * 10) / 10;
  if (Math.abs(rounded) < 0.05) return { text: '0.0%', tone: 'flat' };
  return {
    text: (rounded > 0 ? '+' : '') + rounded.toFixed(1) + '%',
    tone: rounded > 0 ? 'up' : 'down',
  };
}

function MonthlyStackedChart({
  monthly,
  convertMoney,
  money,
  t,
}: {
  monthly: readonly ReportMonthlyEntry[];
  convertMoney: (twd: number) => number;
  money: (twd: number) => string;
  t: (key: string, params?: Record<string, string | number>) => string;
}) {
  const width = 690;
  const height = 220;
  const left = 54;
  const right = 14;
  const top = 26;
  const bottom = 28;
  const plotW = width - left - right;
  const plotH = height - top - bottom;
  const baseY = top + plotH;

  const items = monthly.map(entry => {
    const service = entry.categories.service;
    const energy = entry.categories.energy;
    const dues = entry.categories.dues;
    const other =
      entry.categories.monthlyParking +
      entry.categories.loanInterest +
      entry.categories.tollParking +
      entry.categories.other;
    const displayTotal = convertMoney(entry.total);
    return {
      entry,
      displayTotal,
      segments: [
        { key: 'service', label: '保養維修', color: '#2563eb', raw: service, display: convertMoney(service) },
        { key: 'energy', label: '加油／充電', color: '#0ea5a4', raw: energy, display: convertMoney(energy) },
        { key: 'dues', label: '稅金與保險', color: '#d97706', raw: dues, display: convertMoney(dues) },
        { key: 'other', label: '停車與其他', color: '#ec4899', raw: other, display: convertMoney(other) },
      ],
    };
  });

  const maxDisplay = Math.max(0, ...items.map(i => i.displayTotal));
  const { step, top: yTop } = niceUpperBound(maxDisplay);
  const maxItemIndex = maxDisplay > 0 ? items.findIndex(i => i.displayTotal === maxDisplay) : -1;
  const slot = items.length ? plotW / items.length : plotW;
  const barW = Math.min(72, slot * 0.6);
  const labelEvery = items.length > 16 ? Math.ceil(items.length / 12) : 1;

  return (
    <div className="report-chart-wrap">
      <div className="report-legend">
        <span><i style={{ background: '#2563eb' }} />{t('保養維修')}</span>
        <span><i style={{ background: '#0ea5a4' }} />{t('加油／充電')}</span>
        <span><i style={{ background: '#d97706' }} />{t('稅金與保險')}</span>
        <span><i style={{ background: '#ec4899' }} />{t('停車與其他')}</span>
      </div>
      <svg viewBox={`0 0 ${width} ${height}`} className="report-chart-svg" role="img" aria-label={t('每月支出長條圖')}>
        {[0, 1, 2, 3, 4].map(tick => {
          const y = baseY - (tick / 4) * plotH;
          return (
            <g key={tick}>
              <line
                x1={left}
                x2={width - right}
                y1={y}
                y2={y}
                stroke={tick === 0 ? '#cbd5e1' : '#e2e8f0'}
                strokeWidth={1}
              />
              <text x={left - 8} y={y + 3.5} textAnchor="end" className="report-axis-text">
                {formatAxisMoney(tick * step)}
              </text>
            </g>
          );
        })}

        {items.map((item, idx) => {
          const centerX = left + (idx + 0.5) * slot;
          const x = centerX - barW / 2;
          const activeSegs = item.segments.filter(s => s.display > 0);
          const totalH = yTop > 0 ? (item.displayTotal / yTop) * plotH : 0;
          const gap = 2;
          const availableH = Math.max(0, totalH - Math.max(0, activeSegs.length - 1) * gap);
          let cursorY = baseY;

          const tooltipParts = activeSegs.map(s => `${t(s.label)} ${money(s.raw)}`).join('・');
          const titleText = `${item.entry.label}：${t('合計')} ${money(item.entry.total)}${tooltipParts ? `（${tooltipParts}）` : ''}`;
          const showXLabel = idx % labelEvery === 0 || idx === items.length - 1;
          const shortLabel = item.entry.label.length > 5 && item.entry.label.includes('/')
            ? item.entry.label.slice(2)
            : item.entry.label;

          return (
            <g key={item.entry.key}>
              <title>{titleText}</title>
              {activeSegs.map((seg, sIdx) => {
                const segH = item.displayTotal > 0 ? Math.max(1.5, (seg.display / item.displayTotal) * availableH) : 0;
                const y = cursorY - segH;
                cursorY = y - (sIdx < activeSegs.length - 1 ? gap : 0);
                return (
                  <rect
                    key={seg.key}
                    x={x}
                    y={y}
                    width={barW}
                    height={segH}
                    rx={2}
                    fill={seg.color}
                  />
                );
              })}
              {idx === maxItemIndex && item.entry.total > 0 && (
                <text
                  x={centerX}
                  y={Math.max(12, baseY - totalH - 6)}
                  textAnchor="middle"
                  className="report-bar-peak"
                >
                  {money(item.entry.total)}
                </text>
              )}
              {showXLabel && (
                <text x={centerX} y={baseY + 16} textAnchor="middle" className="report-axis-text">
                  {shortLabel}
                </text>
              )}
            </g>
          );
        })}
      </svg>
    </div>
  );
}

function EfficiencyLineChart({
  points,
  average,
  unit,
  color,
  isElectric,
  convertEfficiency,
  t,
}: {
  points: readonly { label: string; value: number | undefined }[];
  average: number | undefined;
  unit: string;
  color: string;
  isElectric: boolean;
  convertEfficiency: (val: number, electric?: boolean) => number;
  t: (key: string, params?: Record<string, string | number>) => string;
}) {
  const width = 690;
  const height = 175;
  const left = 48;
  const right = 18;
  const top = 22;
  const bottom = 26;
  const plotW = width - left - right;
  const plotH = height - top - bottom;
  const baseY = top + plotH;

  const converted = points.map(p => ({
    label: p.label,
    value: p.value !== undefined ? convertEfficiency(p.value, isElectric) : undefined,
  }));
  const avgDisplay = average !== undefined ? convertEfficiency(average, isElectric) : undefined;
  const numericValues = converted.flatMap(p => p.value !== undefined ? [p.value] : []);
  if (avgDisplay !== undefined) numericValues.push(avgDisplay);

  if (!numericValues.length) {
    return <p className="report-empty">{t('此期間尚無足夠的連續紀錄可計算效率趨勢')}</p>;
  }

  const rawMin = Math.min(...numericValues);
  const rawMax = Math.max(...numericValues);
  const spread = Math.max(2, rawMax - rawMin);
  const minVal = Math.max(0, Math.floor(rawMin - spread * 0.25));
  const maxVal = Math.ceil(rawMax + spread * 0.25);
  const span = Math.max(1, maxVal - minVal);

  const slot = converted.length ? plotW / converted.length : plotW;
  const xAt = (idx: number) => left + (idx + 0.5) * slot;
  const yAt = (val: number) => baseY - ((val - minVal) / span) * plotH;

  // 將有資料的連續月份連成線段，無資料月份自動斷開
  const segments: { x: number; y: number; label: string; value: number }[][] = [];
  let current: { x: number; y: number; label: string; value: number }[] = [];
  converted.forEach((p, idx) => {
    if (p.value === undefined) {
      if (current.length) { segments.push(current); current = []; }
    } else {
      current.push({ x: xAt(idx), y: yAt(p.value), label: p.label, value: p.value });
    }
  });
  if (current.length) segments.push(current);

  const labelEvery = converted.length > 16 ? Math.ceil(converted.length / 12) : 1;

  return (
    <div className="report-chart-wrap">
      <svg viewBox={`0 0 ${width} ${height}`} className="report-chart-svg" role="img" aria-label={t('每月效率折線圖')}>
        {[0, 0.5, 1].map(frac => {
          const val = minVal + frac * span;
          const y = baseY - frac * plotH;
          return (
            <g key={frac}>
              <line x1={left} x2={width - right} y1={y} y2={y} stroke="#e2e8f0" strokeWidth={1} />
              <text x={left - 8} y={y + 3.5} textAnchor="end" className="report-axis-text">
                {num(val, 1)}
              </text>
            </g>
          );
        })}

        {avgDisplay !== undefined && (
          <g>
            <line
              x1={left}
              x2={width - right}
              y1={yAt(avgDisplay)}
              y2={yAt(avgDisplay)}
              stroke="#64748b"
              strokeWidth={1.5}
              strokeDasharray="4 4"
            />
            <text
              x={width - right}
              y={Math.max(12, yAt(avgDisplay) - 5)}
              textAnchor="end"
              className="report-avg-label"
            >
              {t('全期平均')} {num(avgDisplay, 2)} {unit}
            </text>
          </g>
        )}

        {segments.map((seg, sIdx) => seg.length > 1 ? (
          <polyline
            key={sIdx}
            fill="none"
            stroke={color}
            strokeWidth={2}
            strokeLinejoin="round"
            strokeLinecap="round"
            points={seg.map(pt => `${pt.x},${pt.y}`).join(' ')}
          />
        ) : null)}

        {converted.map((p, idx) => {
          const cx = xAt(idx);
          const showXLabel = idx % labelEvery === 0 || idx === converted.length - 1;
          const shortLabel = p.label.length > 5 && p.label.includes('/') ? p.label.slice(2) : p.label;
          return (
            <g key={p.label + '-' + idx}>
              {p.value !== undefined && (
                <circle cx={cx} cy={yAt(p.value)} r={4} fill={color} stroke="#ffffff" strokeWidth={2}>
                  <title>{`${p.label}：${num(p.value, 2)} ${unit}`}</title>
                </circle>
              )}
              {showXLabel && (
                <text x={cx} y={baseY + 16} textAnchor="middle" className="report-axis-text">
                  {shortLabel}
                </text>
              )}
            </g>
          );
        })}
      </svg>
    </div>
  );
}

function FuelEfficiencyBlock({
  fuel,
  t,
}: {
  fuel: ReportFuelStats;
  t: (key: string, params?: Record<string, string | number>) => string;
}) {
  const { convertEfficiency, efficiencyUnit, fuelVolume, perDistance, perFuelVolume } = useDisplayUnits();
  const unit = efficiencyUnit(false);
  return (
    <div className="report-energy-block">
      <div className="report-kpis">
        <div className="report-kpi">
          <small>{t('平均油耗')}</small>
          <strong>{fuel.kmPerLiter !== undefined ? `${num(convertEfficiency(fuel.kmPerLiter, false), 2)} ${unit}` : '—'}</strong>
        </div>
        <div className="report-kpi">
          <small>{t('加油量與次數')}</small>
          <strong>{fuelVolume(fuel.liters)}</strong>
          <span>{fuel.count} {t('次')}</span>
        </div>
        <div className="report-kpi">
          <small>{t('平均油價')}</small>
          <strong>{fuel.avgPrice !== undefined ? perFuelVolume(fuel.avgPrice) : '—'}</strong>
        </div>
        <div className="report-kpi">
          <small>{t('每公里油錢')}</small>
          <strong>{perDistance(fuel.perKm)}</strong>
        </div>
      </div>
      <EfficiencyLineChart
        points={fuel.monthly}
        average={fuel.kmPerLiter}
        unit={unit}
        color="#0ea5a4"
        isElectric={false}
        convertEfficiency={convertEfficiency}
        t={t}
      />
    </div>
  );
}

function ChargeEfficiencyBlock({
  charge,
  t,
}: {
  charge: ReportChargeStats;
  t: (key: string, params?: Record<string, string | number>) => string;
}) {
  const { convertEfficiency, convertMoney, efficiencyUnit, perDistance, units } = useDisplayUnits();
  const unit = efficiencyUnit(true);
  const currency = units.currency === 'TWD' ? 'NT$' : units.currency;
  return (
    <div className="report-energy-block">
      <div className="report-kpis">
        <div className="report-kpi">
          <small>{t('平均電耗')}</small>
          <strong>{charge.kmPerKwh !== undefined ? `${num(convertEfficiency(charge.kmPerKwh, true), 2)} ${unit}` : '—'}</strong>
        </div>
        <div className="report-kpi">
          <small>{t('充電度數與次數')}</small>
          <strong>{num(charge.kwh, 1)} kWh</strong>
          <span>{charge.count} {t('次')}</span>
        </div>
        <div className="report-kpi">
          <small>{t('每度電成本')}</small>
          <strong>{charge.avgPrice !== undefined ? `${currency} ${num(convertMoney(charge.avgPrice), 2)}/kWh` : '—'}</strong>
        </div>
        <div className="report-kpi">
          <small>{t('每公里電費')}</small>
          <strong>{perDistance(charge.perKm)}</strong>
        </div>
      </div>
      <EfficiencyLineChart
        points={charge.monthly}
        average={charge.kmPerKwh}
        unit={unit}
        color="#2563eb"
        isElectric={true}
        convertEfficiency={convertEfficiency}
        t={t}
      />
    </div>
  );
}

export function CostReport() {
  const { money, perDistance, road, convertMoney, units } = useDisplayUnits();
  const { vehicle, data, settings, root, odometer } = useRide();
  const { t } = useLocale();

  const now = today();
  const currentYear = Number(now.slice(0, 4));
  const [scope, setScope] = useState<Scope>('year');
  const [year, setYear] = useState<number>(currentYear);
  const [yearPickerOpen, setYearPickerOpen] = useState(false);
  const [rangeStart, setRangeStart] = useState(now.slice(0, 4) + '-01-01');
  const [rangeEnd, setRangeEnd] = useState(now);

  const validRange = /^\d{4}-\d{2}-\d{2}$/.test(rangeStart) && /^\d{4}-\d{2}-\d{2}$/.test(rangeEnd) && rangeStart <= rangeEnd;
  const customRange = useMemo<CostRange>(
    () => validRange ? { start: rangeStart, end: rangeEnd } : { start: now, end: now },
    [validRange, rangeStart, rangeEnd, now],
  );
  const period: number | CostRange | undefined = scope === 'year' ? year : scope === 'range' ? customRange : undefined;

  const allBreakdown = useMemo(() => costBreakdown(data, settings.include), [data, settings.include]);
  const availableYears = useMemo(() => {
    const dep = estimateDepreciation(vehicle, now, scope === 'year' ? year : undefined);
    const set = new Set<number>([currentYear, year, ...allBreakdown.years]);
    if (dep.status === 'ready') dep.ownedYears.forEach(y => set.add(y));
    else if (vehicle.purchasedOn) {
      const py = Number(vehicle.purchasedOn.slice(0, 4));
      if (Number.isFinite(py) && py <= currentYear) {
        for (let y = py; y <= currentYear; y++) set.add(y);
      }
    }
    return [...set].sort((a, b) => a - b);
  }, [currentYear, year, allBreakdown.years, vehicle, now, scope]);

  const report = useMemo(
    () => buildReport({ vehicle, data, include: settings.include, period, today: now, settings, odometer }),
    [vehicle, data, settings, period, now, odometer],
  );

  const groups = useMemo(
    () => reportCostGroups(report.cost.categories, report.cost.total, report.cost.previous?.categories),
    [report.cost.categories, report.cost.total, report.cost.previous?.categories],
  );

  const yearIdx = availableYears.indexOf(year);
  const firstYear = availableYears[0];
  const lastYear = availableYears[availableYears.length - 1];
  const scopePillLabel = scope === 'range'
    ? `${customRange.start.replaceAll('-', '/')}–${customRange.end.replaceAll('-', '/')}`
    : `${firstYear}–${lastYear}`;

  const totalDiff = report.cost.previous && report.cost.previous.total > 0
    ? formatDiffPct(((report.cost.total - report.cost.previous.total) / report.cost.previous.total) * 100)
    : undefined;
  const perKmDiff = report.cost.perKm !== undefined && report.cost.previous?.perKm && report.cost.previous.perKm > 0
    ? formatDiffPct(((report.cost.perKm - report.cost.previous.perKm) / report.cost.previous.perKm) * 100)
    : undefined;

  const servicesTotal = report.services.reduce((sum, row) => sum + row.amount, 0);
  const duesTotal = report.dues.reduce((sum, row) => sum + row.amount, 0);
  const includedExpensesTotal = report.expenses.reduce((sum, row) => sum + (row.included ? row.amount : 0), 0);

  const subtitleParts = [
    report.header.plate,
    t(powers[report.header.powertrain]),
    report.header.displacementCc ? `${report.header.displacementCc} cc` : '',
    report.header.manufactureMonth ? `${t('出廠')} ${report.header.manufactureMonth}` : '',
    report.header.firstRegisteredOn ? `${t('領牌')} ${report.header.firstRegisteredOn}` : '',
  ].filter(Boolean);

  const warrantyLines = [
    report.header.warrantyEndsOn || report.header.warrantyEndsKm !== undefined
      ? `${t('整車保固')}：${[report.header.warrantyEndsOn, report.header.warrantyEndsKm !== undefined ? road(report.header.warrantyEndsKm, 0) : ''].filter(Boolean).join('／')}`
      : '',
    report.header.batteryWarrantyEndsOn || report.header.batteryWarrantyEndsKm !== undefined
      ? `${t('電池保固')}：${[report.header.batteryWarrantyEndsOn, report.header.batteryWarrantyEndsKm !== undefined ? road(report.header.batteryWarrantyEndsKm, 0) : ''].filter(Boolean).join('／')}`
      : '',
    report.header.recallNote ? `${t('召回備註')}：${report.header.recallNote}` : '',
  ].filter(Boolean);

  function handleDownloadXlsx() {
    const filename = reportFileName(vehicle.name, report.header.periodLabel, 'xlsx');
    download(filename, reportXlsx(report) as unknown as BlobPart, xlsxMime);
  }

  function handleDownloadCsvZip() {
    const filename = reportFileName(vehicle.name, report.header.periodLabel, 'zip');
    download(filename, reportCsvZip(report) as unknown as BlobPart, 'application/zip');
  }

  const periodDisplayName = scope === 'year'
    ? `${year} ${t('年度')}`
    : scope === 'range'
      ? report.header.periodLabel
      : t('全部累計');

  const currencyLabel = units.currency === 'TWD' ? 'NT$' : units.currency;

  return (
    <Page title="養車報告" back={root + '/cost'} layout="cost-report-page">
      {/* 控制列（列印時隱藏） */}
      <section className="report-controls" aria-label={t('報告條件與匯出')}>
        <div className="report-scope-bar">
          <div className="report-scope-left">
            {scope === 'year' ? (
              <div className="report-year-stepper">
                <button
                  type="button"
                  aria-label={t('前一年')}
                  disabled={yearIdx <= 0}
                  onClick={() => { if (yearIdx > 0) { setYear(availableYears[yearIdx - 1]); setYearPickerOpen(false); } }}
                >‹</button>
                <button
                  type="button"
                  className="report-year-trigger"
                  aria-expanded={yearPickerOpen}
                  onClick={() => setYearPickerOpen(v => !v)}
                >
                  <span>{year} {t('年')}</span>
                  <span className="caret" aria-hidden="true">▾</span>
                </button>
                <button
                  type="button"
                  aria-label={t('後一年')}
                  disabled={yearIdx >= availableYears.length - 1}
                  onClick={() => { if (yearIdx < availableYears.length - 1) { setYear(availableYears[yearIdx + 1]); setYearPickerOpen(false); } }}
                >›</button>
              </div>
            ) : (
              <div className="report-span-pill">{scopePillLabel}</div>
            )}
          </div>

          <div className="report-scope-modes" role="tablist" aria-label={t('時間範圍')}>
            <button
              type="button"
              role="tab"
              aria-selected={scope === 'year'}
              className={scope === 'year' ? 'active' : ''}
              onClick={() => { setScope('year'); setYearPickerOpen(false); }}
            >{t('年度')}</button>
            <button
              type="button"
              role="tab"
              aria-selected={scope === 'range'}
              className={scope === 'range' ? 'active' : ''}
              onClick={() => { setScope('range'); setYearPickerOpen(false); }}
            >{t('自訂')}</button>
            <button
              type="button"
              role="tab"
              aria-selected={scope === 'all'}
              className={scope === 'all' ? 'active' : ''}
              onClick={() => { setScope('all'); setYearPickerOpen(false); }}
            >{t('全部累計')}</button>
          </div>
        </div>

        {scope === 'range' && (
          <div className="report-range-panel" aria-label={t('自訂期間')}>
            <label>
              <span>{t('開始')}</span>
              <input type="date" value={rangeStart} max={rangeEnd || undefined} onChange={e => setRangeStart(e.target.value)} />
            </label>
            <span aria-hidden="true">–</span>
            <label>
              <span>{t('結束')}</span>
              <input type="date" value={rangeEnd} min={rangeStart || undefined} onChange={e => setRangeEnd(e.target.value)} />
            </label>
            {!validRange && <small className="report-range-error">{t('開始日期要早於結束日期')}</small>}
          </div>
        )}

        {scope === 'year' && yearPickerOpen && (
          <div className="report-year-panel" aria-label={t('選擇年份')}>
            <div className="report-year-panel-head">
              <span>{t('快速跳轉年份')}（{firstYear}–{lastYear}）</span>
              <button type="button" onClick={() => setYearPickerOpen(false)}>✕</button>
            </div>
            <div className="report-year-grid">
              {availableYears.map(y => (
                <button
                  key={y}
                  type="button"
                  className={y === year ? 'active' : ''}
                  onClick={() => { setYear(y); setYearPickerOpen(false); }}
                >{y}</button>
              ))}
            </div>
          </div>
        )}

        <div className="report-actions">
          <button type="button" className="primary" onClick={() => window.print()}>{t('列印／儲存 PDF')}</button>
          <button type="button" onClick={handleDownloadXlsx}>{t('下載 Excel')}</button>
          <button type="button" onClick={handleDownloadCsvZip}>{t('下載 CSV（ZIP）')}</button>
        </div>
      </section>

      {/* A4 報告紙張本體 */}
      <article className="report-sheet">
        {/* 1. 抬頭列 */}
        <header className="report-header">
          <div className="report-header-main">
            <span className="report-kicker">RIDEWELL {t('養車報告')}</span>
            <h1>{report.header.vehicleName}・{periodDisplayName}{t('養車報告')}</h1>
            {subtitleParts.length > 0 && (
              <p className="report-subtitle">
                {subtitleParts.map((part, idx) => (
                  <span key={idx} className="report-subtitle-item">
                    {idx > 0 ? '・' : ''}{part}
                  </span>
                ))}
              </p>
            )}
          </div>
          <dl className="report-meta">
            <div><dt>{t('期間')}</dt><dd>{report.header.start} ～ {report.header.end}</dd></div>
            <div>
              <dt>{t('里程')}</dt>
              <dd>
                {report.header.startOdometer !== undefined ? road(report.header.startOdometer, 0) : '—'}
                {' → '}
                {report.header.endOdometer !== undefined ? road(report.header.endOdometer, 0) : '—'}
              </dd>
            </div>
            <div><dt>{t('產生日期')}</dt><dd>{report.header.today}</dd></div>
            <div>
              <dt>{t('紀錄筆數')}</dt>
              <dd>
                {report.header.counts.total} {t('筆')}
                <small>
                  （{t('補給')} {report.header.counts.energy}・{t('保養')} {report.header.counts.services}・{t('稅保')} {report.header.counts.dues}・{t('其他')} {report.header.counts.expenses}）
                </small>
              </dd>
            </div>
          </dl>
        </header>

        {/* 2. 成本總覽 */}
        <section className="report-section">
          <h2>{t('成本總覽')}</h2>
          <div className="report-kpis">
            <div className="report-kpi">
              <small>{t('期間總支出')}</small>
              <strong>{money(report.cost.total)}</strong>
              {totalDiff && (
                <span className={'report-diff ' + totalDiff.tone}>
                  {totalDiff.text} {t('與去年比')}
                </span>
              )}
            </div>
            <div className="report-kpi">
              <small>{t('每公里成本')}</small>
              <strong>{perDistance(report.cost.perKm)}</strong>
              {perKmDiff && (
                <span className={'report-diff ' + perKmDiff.tone}>
                  {perKmDiff.text} {t('與去年比')}
                </span>
              )}
            </div>
            <div className="report-kpi">
              <small>{t('期間里程')}</small>
              <strong>{report.cost.distance > 0 ? road(report.cost.distance, 0) : '—'}</strong>
            </div>
            <div className="report-kpi">
              <small>{t('平均每月')}</small>
              <strong>{money(report.cost.perMonth)}</strong>
              <span>{report.cost.months} {t('個月')}</span>
            </div>
          </div>

          {report.cost.total > 0 && (
            <div className="report-stack-bar" role="img" aria-label={t('成本分類比例')}>
              {groups.filter(g => g.amount > 0).map(g => (
                <div
                  key={g.key}
                  className="report-stack-seg"
                  style={{ width: `${g.pct}%`, background: g.color }}
                  title={`${t(g.label)} ${money(g.amount)} (${g.pct.toFixed(1)}%)`}
                >
                  {g.pct >= 12 && <span>{t(g.label)} {Math.round(g.pct)}%</span>}
                </div>
              ))}
            </div>
          )}

          <div className="report-table-wrap">
            <table className="report-table">
              <thead>
                <tr>
                  <th>{t('分類')}</th>
                  <th className="num">{t('筆數')}</th>
                  <th className="num">{t('金額')}</th>
                  <th className="num">{t('占比')}</th>
                  <th className="num">{t('與去年比')}</th>
                </tr>
              </thead>
              <tbody>
                {groups.map(g => {
                  const diff = formatDiffPct(g.diffPct);
                  return (
                    <tr key={g.key}>
                      <td><i className="report-dot" style={{ background: g.color }} />{t(g.label)}</td>
                      <td className="num">{g.count}</td>
                      <td className="num">{money(g.amount)}</td>
                      <td className="num">{g.pct.toFixed(1)}%</td>
                      <td className="num">{diff ? <span className={'report-diff ' + diff.tone}>{diff.text}</span> : '—'}</td>
                    </tr>
                  );
                })}
                <tr className="report-total-row">
                  <th>{t('合計')}</th>
                  <th className="num">{groups.reduce((sum, g) => sum + g.count, 0)}</th>
                  <th className="num">{money(report.cost.total)}</th>
                  <th className="num">{report.cost.total > 0 ? '100.0%' : '0.0%'}</th>
                  <th className="num">{totalDiff ? <span className={'report-diff ' + totalDiff.tone}>{totalDiff.text}</span> : '—'}</th>
                </tr>
              </tbody>
            </table>
          </div>
        </section>

        {/* 3. 每月支出 */}
        <section className="report-section">
          <h2>{report.monthlyGranularity === 'year' ? t('每年支出') : t('每月支出')}</h2>
          {report.monthly.length > 0 ? (
            <MonthlyStackedChart monthly={report.monthly} convertMoney={convertMoney} money={money} t={t} />
          ) : (
            <p className="report-empty">{t('此期間尚無支出趨勢資料')}</p>
          )}
        </section>

        {/* 4. 能源效率 */}
        <section className="report-section">
          <h2>{t('能源效率')}</h2>
          {report.energy.fuel && (
            <>
              {report.header.powertrain === 'phev' && <h3 className="report-subhead">{t('燃油效率')}</h3>}
              <FuelEfficiencyBlock fuel={report.energy.fuel} t={t} />
            </>
          )}
          {report.energy.charge && (
            <>
              {report.header.powertrain === 'phev' && <h3 className="report-subhead">{t('電能效率')}</h3>}
              <ChargeEfficiencyBlock charge={report.energy.charge} t={t} />
            </>
          )}
        </section>

        {/* 5. 保養維修明細表 ＋ 下方兩欄小盒 */}
        <section className="report-section report-section-breakable">
          <h2>{t('保養維修明細')}</h2>
          {report.services.length === 0 ? (
            <p className="report-empty">{t('此期間尚無保養維修紀錄')}</p>
          ) : (
            <div className="report-table-wrap">
              <table className="report-table">
                <thead>
                  <tr>
                    <th>{t('日期')}</th>
                    <th className="num">{t('里程')}</th>
                    <th>{t('項目')}</th>
                    <th>{t('店家')}</th>
                    <th className="num">{t('金額')}</th>
                  </tr>
                </thead>
                <tbody>
                  {report.services.map((row, idx) => (
                    <tr key={`${row.at}-${row.odometer}-${idx}`}>
                      <td className="nowrap">{row.at}</td>
                      <td className="num nowrap">{road(row.odometer, 0)}</td>
                      <td>
                        <div className="report-service-title">{row.title}</div>
                        {row.note && <div className="report-note">{row.note}</div>}
                        {row.items && row.items.length > 0 && (
                          <ul className="report-adv-items">
                            {row.items.map((item, itemIdx) => (
                              <li key={itemIdx}>
                                <span className={item.actionKey === 'replace' ? 'report-badge replace' : 'report-badge check'}>
                                  {t(item.action)}
                                </span>
                                <span>{item.system}・{item.item}</span>
                              </li>
                            ))}
                          </ul>
                        )}
                      </td>
                      <td>{row.shop || '—'}</td>
                      <td className="num nowrap">{money(row.amount)}</td>
                    </tr>
                  ))}
                  <tr className="report-total-row">
                    <th colSpan={4}>{t('合計')}</th>
                    <th className="num nowrap">{money(servicesTotal)}</th>
                  </tr>
                </tbody>
              </table>
            </div>
          )}

          <div className="report-two-col">
            <div className="report-box">
              <h3>{t('接下來要做')}</h3>
              {report.upcoming.length > 0 ? (
                <ul>
                  {report.upcoming.map(line => (
                    <li key={line}>{line.split(/([・：])/).map(part => t(part)).join('')}</li>
                  ))}
                </ul>
              ) : (
                <p className="report-empty">{t('目前無待辦保養提醒')}</p>
              )}
            </div>
            <div className="report-box">
              <h3>{t('保固與召回')}</h3>
              {warrantyLines.length > 0 ? (
                <ul>
                  {warrantyLines.map(line => <li key={line}>{line}</li>)}
                </ul>
              ) : (
                <p className="report-empty">—</p>
              )}
            </div>
          </div>
        </section>

        {/* 6. 保險、牌照稅、燃料稅與驗車表 */}
        <section className="report-section report-section-breakable">
          <h2>{t('保險、牌照稅、燃料稅與驗車')}</h2>
          {report.dues.length === 0 ? (
            <p className="report-empty">{t('此期間尚無已繳規費或保險紀錄')}</p>
          ) : (
            <div className="report-table-wrap">
              <table className="report-table">
                <thead>
                  <tr>
                    <th>{t('項目')}</th>
                    <th>{t('繳費日')}</th>
                    <th>{t('保險公司／說明')}</th>
                    <th>{t('保單號碼')}</th>
                    <th className="num">{t('金額')}</th>
                  </tr>
                </thead>
                <tbody>
                  {report.dues.map((row, idx) => {
                    const desc = [row.insurer, row.coverages, row.note].filter(Boolean).join('・');
                    return (
                      <tr key={`${row.paidOn}-${row.kind}-${idx}`}>
                        <td className="nowrap">{t(row.kind)}</td>
                        <td className="nowrap">{row.paidOn}</td>
                        <td>{desc || '—'}</td>
                        <td className="nowrap">{row.policyNo || '—'}</td>
                        <td className="num nowrap">{money(row.amount)}</td>
                      </tr>
                    );
                  })}
                  <tr className="report-total-row">
                    <th colSpan={4}>{t('合計')}</th>
                    <th className="num nowrap">{money(duesTotal)}</th>
                  </tr>
                </tbody>
              </table>
            </div>
          )}
        </section>

        {/* 7. 停車、ETC 與其他支出彙總表 */}
        <section className="report-section">
          <h2>{t('停車、ETC 與其他支出')}</h2>
          {report.expenses.length === 0 ? (
            <p className="report-empty">{t('此期間尚無其他支出紀錄')}</p>
          ) : (
            <div className="report-table-wrap">
              <table className="report-table">
                <thead>
                  <tr>
                    <th>{t('類別')}</th>
                    <th className="num">{t('筆數')}</th>
                    <th className="num">{t('金額')}</th>
                    <th>{t('說明')}</th>
                  </tr>
                </thead>
                <tbody>
                  {report.expenses.map(row => (
                    <tr key={row.kindKey} className={row.included ? '' : 'is-excluded'}>
                      <td>{t(row.kind)}</td>
                      <td className="num">{row.count}</td>
                      <td className="num">{money(row.amount)}</td>
                      <td>{row.included ? t('已計入成本') : t('設定為不計入成本')}</td>
                    </tr>
                  ))}
                  <tr className="report-total-row">
                    <th>{t('計入合計')}</th>
                    <th className="num">{report.expenses.filter(r => r.included).reduce((s, r) => s + r.count, 0)}</th>
                    <th className="num">{money(includedExpensesTotal)}</th>
                    <th />
                  </tr>
                </tbody>
              </table>
            </div>
          )}
        </section>

        {/* 8. 頁尾 */}
        <footer className="report-footer">
          {t('RideWell・依使用者自行紀錄產生，金額以 {currency} 計', { currency: currencyLabel })}
        </footer>
      </article>
    </Page>
  );
}
