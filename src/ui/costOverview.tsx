import { useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  costBreakdown, costCategoryMeta, costRecords, maxSpreadMonths, spreadMonths, toRange,
  type CostCategoryKey, type CostRange, type CostRecordItem,
} from '../core/cost';
import { distanceInRange } from '../core/energy';
import { addMonths, DAY, recordTime, today } from '../core/time';
import { estimateDepreciation, monthsLabel } from '../core/vehicleValue';
import { expenseTypes, type Expense, type Vehicle } from '../data/model';
import { newRow, repo, touch } from '../data/repo';
import { mileageRecords, useRide } from './context';
import { useDisplayUnits } from './displayUnits';
import { useLocale } from './locale';
import { MeasureInput } from './measureInput';
import { Field, Form, Page, Select, Text, number, value } from './shared';
import './costOverview.css';

const DEP_COLOR = '#f59e0b';
const EXPENSE_KINDS: Expense['kind'][] = ['monthlyParking', 'loanInterest', 'parking', 'etc', 'other', 'fine'];

export function CostOverview({ initialTab = 'overview' }: { initialTab?: 'overview' | 'records' }) {
  const { money, perDistance, road: fmtDistance, units } = useDisplayUnits();
  const { root, data, settings, vehicle } = useRide();
  const { t } = useLocale();
  const navigate = useNavigate();

  const now = today();
  const currentYear = Number(now.slice(0, 4));

  const [scope, setScope] = useState<'year' | 'range' | 'all'>('year');
  const [rangeStart, setRangeStart] = useState(now.slice(0, 4) + '-01-01');
  const [rangeEnd, setRangeEnd] = useState(now);
  const [year, setYear] = useState<number>(currentYear);
  const [yearPickerOpen, setYearPickerOpen] = useState(false);
  const [tab, setTab] = useState<'overview' | 'records'>(initialTab);
  const [includeDep, setIncludeDep] = useState(false);
  const [recordFilter, setRecordFilter] = useState<'all' | CostCategoryKey>('all');
  const [hoveredSlice, setHoveredSlice] = useState<{ label: string; amount: number; pct: number } | null>(null);
  const [adding, setAdding] = useState<{ kind: Expense['kind']; row?: Expense } | null>(null);
  const [status, setStatus] = useState('');

  const validRange = /^\d{4}-\d{2}-\d{2}$/.test(rangeStart) && /^\d{4}-\d{2}-\d{2}$/.test(rangeEnd) && rangeStart <= rangeEnd;
  const customRange = useMemo<CostRange>(() => validRange ? { start: rangeStart, end: rangeEnd } : { start: now, end: now }, [validRange, rangeStart, rangeEnd, now]);
  const selectedYear = scope === 'year' ? year : undefined;
  const period: number | CostRange | undefined = scope === 'year' ? year : scope === 'range' ? customRange : undefined;
  const range = toRange(period);
  const breakdown = useMemo(() => costBreakdown(data, settings.include, period), [data, settings.include, scope, year, customRange]);
  const records = useMemo(() => costRecords(data, settings.include, period), [data, settings.include, scope, year, customRange]);
  const dep = useMemo(() => {
    const estimate = estimateDepreciation(vehicle, now, selectedYear);
    if (scope !== 'range' || estimate.status !== 'ready') return estimate;
    return { ...estimate, periodDep: Math.round(depreciationInRange(estimate.byYear, customRange)) };
  }, [vehicle, now, selectedYear, scope, customRange]);

  // Build available years list (covers data years + vehicle owned years + currentYear)
  const availableYears = useMemo(() => {
    const set = new Set<number>([currentYear, year, ...breakdown.years]);
    if (dep.status === 'ready') dep.ownedYears.forEach(y => set.add(y));
    else if (vehicle.purchasedOn) {
      const py = Number(vehicle.purchasedOn.slice(0, 4));
      if (Number.isFinite(py) && py <= currentYear) {
        for (let y = py; y <= currentYear; y++) set.add(y);
      }
    }
    return [...set].sort((a, b) => a - b);
  }, [availableYearsDeps(currentYear, year, breakdown.years, dep, vehicle.purchasedOn)]);

  const activeDep = includeDep && dep.status === 'ready';
  const depAmount = activeDep ? dep.periodDep : 0;
  const grandTotal = breakdown.total + depAmount;

  // Period months for monthly average
  const periodMonths = useMemo(() => {
    if (scope === 'range') return monthsBetween(customRange.start, customRange.end);
    if (scope === 'year') {
      if (year === currentYear) {
        const startM = vehicle.purchasedOn && Number(vehicle.purchasedOn.slice(0, 4)) === year
          ? Number(vehicle.purchasedOn.slice(5, 7))
          : 1;
        return Math.max(1, Number(now.slice(5, 7)) - startM + 1);
      }
      if (vehicle.purchasedOn && Number(vehicle.purchasedOn.slice(0, 4)) === year) {
        return Math.max(1, 12 - Number(vehicle.purchasedOn.slice(5, 7)) + 1);
      }
      return 12;
    }
    if (dep.status === 'ready') return dep.months;
    const first = vehicle.purchasedOn ?? records.at(-1)?.at;
    return first ? monthsBetween(first, now) : Math.max(1, Number(now.slice(5, 7)));
  }, [scope, year, currentYear, now, vehicle.purchasedOn, dep, records, customRange]);

  const rideDistance = useMemo(() =>
    distanceInRange(mileageRecords(data, vehicle), range?.start, range?.end),
  [data, vehicle, range?.start, range?.end]);

  const fixedTotal = breakdown.fixedTotal + depAmount;
  const fixedPct = grandTotal > 0 ? Math.round((fixedTotal / grandTotal) * 100) : 0;
  const variablePct = grandTotal > 0 ? 100 - fixedPct : 0;

  // Donut + category breakdown slices
  const slices = useMemo(() => {
    const items: {
      key: CostCategoryKey | 'depreciation';
      label: string;
      tag: string;
      color: string;
      amount: number;
      count: number;
      clickable: boolean;
    }[] = (Object.keys(costCategoryMeta) as CostCategoryKey[])
      .map(key => ({
        key,
        label: key === 'energy' && vehicle.powertrain === 'ev' ? '充電' : costCategoryMeta[key].label,
        tag: costCategoryMeta[key].nature === 'fixed' ? '固定' : '變動',
        color: costCategoryMeta[key].color,
        amount: breakdown.categories[key].amount,
        count: breakdown.categories[key].count,
        clickable: true,
      }))
      .filter(item => item.amount > 0);

    if (activeDep && depAmount > 0) {
      items.push({
        key: 'depreciation',
        label: '估算折舊',
        tag: dep.mode === 'new' ? '實際跌價・固定' : '平均攤提・固定',
        color: DEP_COLOR,
        amount: depAmount,
        count: 0,
        clickable: false,
      });
    }
    return items.sort((a, b) => b.amount - a.amount);
  }, [breakdown.categories, vehicle.powertrain, activeDep, depAmount, dep]);

  // Trend chart bars
  const trendBars = useMemo(() => {
    if (scope === 'range') {
      const months: string[] = [];
      for (let m = customRange.start.slice(0, 7); m <= customRange.end.slice(0, 7) && months.length < 120; m = addMonths(m + '-01', 1).slice(0, 7)) months.push(m);
      const monthlyDep = activeDep ? depAmount / Math.max(1, months.length) : 0;
      if (months.length <= 24) {
        return months.map(m => {
          const lastDay = m + '-' + String(new Date(Date.UTC(+m.slice(0, 4), +m.slice(5, 7), 0)).getUTCDate()).padStart(2, '0');
          const part = { start: m + '-01' < customRange.start ? customRange.start : m + '-01', end: lastDay > customRange.end ? customRange.end : lastDay };
          return {
            key: m, year: Number(m.slice(0, 4)), label: m.slice(5) === '01' || m === months[0] ? m.slice(2).replace('-', '/') : String(Number(m.slice(5))),
            cash: costBreakdown(data, settings.include, part).total, dep: monthlyDep, clickable: false,
          };
        });
      }
      const years = [...new Set(months.map(m => Number(m.slice(0, 4))))];
      return years.map(y => {
        const part = { start: y + '-01-01' < customRange.start ? customRange.start : y + '-01-01', end: y + '-12-31' > customRange.end ? customRange.end : y + '-12-31' };
        return { key: String(y), year: y, label: String(y), cash: costBreakdown(data, settings.include, part).total,
          dep: activeDep && dep.status === 'ready' ? depreciationInRange(dep.byYear, part) : 0, clickable: true };
      });
    }
    if (scope === 'all') {
      const yearsToShow = availableYears;
      return yearsToShow.map(y => ({
        key: String(y),
        year: y,
        label: yearsToShow.length > 5 ? "'" + String(y).slice(2) : String(y),
        cash: breakdown.yearly[y] ?? 0,
        dep: activeDep ? (dep.byYear[y]?.dep ?? 0) : 0,
        clickable: true,
      }));
    }
    const monthlyDep = activeDep ? depAmount / 12 : 0;
    return Array.from({ length: 12 }, (_, idx) => {
      const m = String(idx + 1).padStart(2, '0');
      const key = `${year}-${m}`;
      return {
        key,
        year,
        label: String(idx + 1),
        cash: breakdown.monthly[key] ?? 0,
        dep: monthlyDep,
        clickable: false,
      };
    });
  }, [scope, availableYears, breakdown.yearly, breakdown.monthly, activeDep, dep, depAmount, year, customRange, data, settings.include]);

  const maxBar = Math.max(1, ...trendBars.map(b => b.cash + b.dep));

  async function savePurchaseCondition(condition: 'new' | 'used') {
    const next: Vehicle = touch({ ...vehicle, purchaseCondition: condition });
    await repo.save({ vehicles: [next] });
    setIncludeDep(true);
  }

  async function saveExpense(form: FormData) {
    const base = adding?.row ? touch(adding.row) : newRow(vehicle.id);
    const kind = value(form, 'kind') as Expense['kind'];
    const row: Expense = {
      ...base,
      vehicleId: vehicle.id,
      at: value(form, 'at'),
      amount: number(form, 'amount') ?? 0,
      kind,
      note: value(form, 'note'),
    };
    const title = form.has('title') ? value(form, 'title').trim() : '';
    if (title) row.title = title; else delete row.title;
    const months = spreadMonths({ months: number(form, 'months') });
    if (months > 1) {
      row.months = months;
      row.startMonth = value(form, 'startMonth') || row.at.slice(0, 7);
    } else {
      delete row.months;
      delete row.startMonth;
    }
    await repo.save({ expenses: [row] });
    setStatus(`✓ 已記下 ${row.title || expenseTypes[row.kind]} ${money(row.amount)}`);
    setAdding(null);
  }

  const yearIdx = availableYears.indexOf(year);
  const firstYear = availableYears[0];
  const lastYear = availableYears[availableYears.length - 1];
  const periodLabel = scope === 'range'
    ? `${customRange.start.replaceAll('-', '/')}–${customRange.end.replaceAll('-', '/')}`
    : scope === 'all'
    ? (availableYears.length > 1 ? `${firstYear}–${lastYear}（${availableYears.length} 年）` : `${currentYear} 累計`)
    : `${year} 年度`;

  const filteredRecords = recordFilter === 'all' ? records : records.filter(r => r.category === recordFilter);
  const filteredSum = filteredRecords.reduce((s, r) => s + (r.included ? r.periodAmount : 0), 0);

  // Donut SVG geometry
  const R = 46;
  const C = 2 * Math.PI * R;
  let donutOffset = 0;

  function onRecordClick(item: CostRecordItem) {
    if (item.rawExpense) {
      setStatus('');
      setAdding({ kind: item.rawExpense.kind, row: item.rawExpense });
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }
    if (item.source === 'energy') navigate(root + '/energy/history');
    else if (item.source === 'service' || item.source === 'adv_check') navigate(root + '/maintenance/service');
    else if (item.source === 'note') navigate(root + '/maintenance/notes/' + item.noteId);
    else if (item.source === 'due') navigate(root + '/dues');
  }

  return <Page title="養車成本" back={root} layout="cost-overview">
    {/* LEVEL 1: Global Time Scope (Left: Current Time -> Right: Mode) */}
    <section className="cost-scope-bar">
      <div className="cost-scope-left">
        {scope === 'year' ? (
          <div className="cost-year-stepper">
            <button type="button" aria-label={t('前一年')} disabled={yearIdx <= 0}
              onClick={() => { if (yearIdx > 0) { setYear(availableYears[yearIdx - 1]); setYearPickerOpen(false); } }}>‹</button>
            <button type="button" className="cost-year-trigger" aria-expanded={yearPickerOpen}
              onClick={() => setYearPickerOpen(v => !v)}>
              <span>{year} {t('年')}</span>
              <span className="caret" aria-hidden="true">▾</span>
            </button>
            <button type="button" aria-label={t('後一年')} disabled={yearIdx >= availableYears.length - 1}
              onClick={() => { if (yearIdx < availableYears.length - 1) { setYear(availableYears[yearIdx + 1]); setYearPickerOpen(false); } }}>›</button>
          </div>
        ) : (
          <div className="cost-span-pill">{periodLabel}</div>
        )}
      </div>

      <div className="cost-scope-modes" role="tablist" aria-label={t('時間範圍')}>
        <button type="button" role="tab" aria-selected={scope === 'year'} className={scope === 'year' ? 'active' : ''}
          onClick={() => { setScope('year'); setYearPickerOpen(false); }}>{t('年度')}</button>
        <button type="button" role="tab" aria-selected={scope === 'range'} className={scope === 'range' ? 'active' : ''}
          onClick={() => { setScope('range'); setYearPickerOpen(false); }}>{t('自訂')}</button>
        <button type="button" role="tab" aria-selected={scope === 'all'} className={scope === 'all' ? 'active' : ''}
          onClick={() => { setScope('all'); setYearPickerOpen(false); }}>{t('全部累計')}</button>
      </div>
    </section>

    {scope === 'range' && (
      <section className="cost-range-panel" aria-label={t('自訂期間')}>
        <label><span>{t('開始')}</span><input type="date" value={rangeStart} max={rangeEnd || undefined} onChange={e => setRangeStart(e.target.value)} /></label>
        <span aria-hidden="true">–</span>
        <label><span>{t('結束')}</span><input type="date" value={rangeEnd} min={rangeStart || undefined} onChange={e => setRangeEnd(e.target.value)} /></label>
        {!validRange && <small className="cost-range-error">{t('開始日期要早於結束日期')}</small>}
      </section>
    )}

    {/* Year Grid Picker for 1–10+ years */}
    {scope === 'year' && yearPickerOpen && (
      <section className="cost-year-panel" aria-label={t('選擇年份')}>
        <div className="cost-year-panel-head">
          <span>{t('快速跳轉年份')}（{firstYear}–{lastYear}）</span>
          <button type="button" onClick={() => setYearPickerOpen(false)}>✕</button>
        </div>
        <div className="cost-year-grid">
          {availableYears.map(y => (
            <button key={y} type="button" className={y === year ? 'active' : ''}
              onClick={() => { setYear(y); setYearPickerOpen(false); }}>{y}</button>
          ))}
        </div>
      </section>
    )}

    {/* LEVEL 2: View Switcher within selected period */}
    <Link className="cost-link-btn" to={root + '/cost/report'}>{t('匯出報告')}</Link>

    <nav className="cost-view-tabs" aria-label={t('檢視模式')}>
      <button type="button" className={tab === 'overview' ? 'active' : ''} onClick={() => setTab('overview')}>
        {t('成本總覽')}
      </button>
      <button type="button" className={tab === 'records' ? 'active' : ''} onClick={() => setTab('records')}>
        {t('支出明細')} <span className="count">({records.length})</span>
      </button>
    </nav>

    {/* VIEW 1: OVERVIEW */}
    {tab === 'overview' && (
      <div className="cost-stack">
        {/* Onboarding when user toggles depreciation ON without purchaseCondition */}
        {includeDep && dep.status === 'missing_info' && (
          <section className="cost-card cost-notice-card">
            <strong>{t('尚未填寫購車價格與購車日')}</strong>
            <p>{t('填寫後即可自動換算折舊與真實持有成本。')}</p>
            <Link className="cost-link-btn" to={root + '/settings/vehicle'}>{t('前往車輛資料填寫')} ›</Link>
          </section>
        )}

        {includeDep && dep.status === 'needs_condition' && (
          <section className="cost-card cost-onboarding-card">
            <small className="accent">{t('選擇折舊計算模式')}</small>
            <h3>{t('這台車購入時是新車還是中古車？')}</h3>
            <p>{t('系統會依購入類型套用最貼近實際的折舊算法，之後隨時可切換。')}</p>
            <div className="cost-condition-grid">
              <button type="button" onClick={() => void savePurchaseCondition('new')}>
                <strong>{t('新車購入')}</strong>
                <span className="tag">{t('當年實際跌價')}</span>
                <small>{t('反映首年落地跌價高、逐年遞減的真實變化')}</small>
              </button>
              <button type="button" onClick={() => void savePurchaseCondition('used')}>
                <strong>{t('中古車購入')}</strong>
                <span className="tag">{t('平均年攤提')}</span>
                <small>{t('車價走勢平緩，依購入價與現值平均分攤每年')}</small>
              </button>
            </div>
          </section>
        )}

        {/* L1: Hero KPI Card */}
        <section className="cost-card cost-hero">
          <div className="cost-hero-head">
            <span className="cost-hero-label">
              {vehicle.name} · {activeDep ? t('總持有成本（含折舊）') : t('養車支出（實際現金流）')}
            </span>
            <label className="cost-switch">
              <span>{t('計入折舊')}</span>
              <input type="checkbox" checked={includeDep} onChange={e => setIncludeDep(e.target.checked)} />
              <span className="slider" aria-hidden="true" />
            </label>
          </div>

          <div className="cost-hero-amount-row">
            <strong className="cost-hero-total">{money(grandTotal)}</strong>
            <span className="cost-mode-chip">
              {activeDep ? (dep.mode === 'new' ? t('當年實際跌價') : t('平均年攤提')) : t('不含折舊')}
            </span>
          </div>

          <div className="cost-kpi-grid">
            <div>
              <small>{t('平均每月')}</small>
              <strong>{money(Math.round(grandTotal / periodMonths))}</strong>
            </div>
            <div>
              <small>{t('平均每單位距離')}</small>
              <strong>{perDistance(rideDistance > 0 ? grandTotal / rideDistance : undefined)}</strong>
            </div>
            <div>
              <small>{t('期間里程')}</small>
              <strong>{rideDistance > 0 ? fmtDistance(rideDistance) : '—'}</strong>
            </div>
          </div>

          <div className="cost-nature-wrap">
            <div className="cost-nature-head">
              <span>{t('成本結構（固定 vs 變動）')}</span>
              <span>{t('固定')} {fixedPct}% · {t('變動')} {variablePct}%</span>
            </div>
            <div className="cost-nature-bar" aria-hidden="true">
              <i className="fixed" style={{ width: fixedPct + '%' }} />
              <i className="variable" style={{ width: variablePct + '%' }} />
            </div>
            <div className="cost-nature-legend">
              <span><i className="dot fixed" />{t('固定（稅保／車位／利息／折舊）')}</span>
              <span><i className="dot variable" />{t('變動（油電／保養／過路）')}</span>
            </div>
          </div>
        </section>

        {/* L2: Trend Chart Card */}
        <section className="cost-card">
          <div className="cost-card-head">
            <h2>{scope === 'all' ? t('歷年成本趨勢') : scope === 'range' ? t('期間支出趨勢') : `${year} ${t('每月支出趨勢')}`}</h2>
            <div className="cost-legend-inline">
              <span><i className="sq cash" />{t('實付')}</span>
              {activeDep && <span><i className="sq dep" />{t('折舊')}</span>}
            </div>
          </div>
          <div className="cost-bars">
            {trendBars.map(bar => {
              const cashH = bar.cash > 0 ? Math.max(4, Math.round((bar.cash / maxBar) * 96)) : 0;
              const depH = bar.dep > 0 ? Math.max(4, Math.round((bar.dep / maxBar) * 96)) : 0;
              const title = `${bar.clickable ? bar.year + ' 年' : bar.label + ' 月'}：${t('實付')} ${money(bar.cash)}${bar.dep > 0 ? ' ＋ ' + t('折舊') + ' ' + money(Math.round(bar.dep)) : ''}`;
              return (
                <button key={bar.key} type="button" className={'cost-bar-col' + (bar.clickable ? ' clickable' : '')}
                  title={title} disabled={!bar.clickable}
                  onClick={() => { if (bar.clickable) { setScope('year'); setYear(bar.year); } }}>
                  <span className="cost-bar-stack">
                    {depH > 0 && <i className="seg dep" style={{ height: depH + 'px' }} />}
                    {cashH > 0 && <i className="seg cash" style={{ height: cashH + 'px' }} />}
                    {cashH === 0 && depH === 0 && <i className="seg empty" />}
                  </span>
                  <span className="cost-bar-label">{bar.label}</span>
                </button>
              );
            })}
          </div>
          {scope === 'all' && availableYears.length > 1 && (
            <small className="cost-hint-center">{t('點擊任一年度柱狀圖可直接進入該年度檢視')}</small>
          )}
        </section>

        {/* L2 -> L3: Category Breakdown (Donut Chart + Clickable Progress List) */}
        <section className="cost-card">
          <div className="cost-card-head">
            <h2>{t('分類佔比與明細')}</h2>
            <small>{t('點擊分類查看紀錄')}</small>
          </div>

          {grandTotal === 0 ? (
            <p className="cost-empty">{t('此期間尚無計入的養車支出')}</p>
          ) : (
            <>
              <div className="cost-donut-row">
                <div className="cost-donut-box">
                  <svg viewBox="0 0 120 120" className="cost-donut-svg" aria-label={t('分類佔比圓餅圖')}>
                    {slices.map(item => {
                      const frac = item.amount / grandTotal;
                      const dash = Math.max(0, frac * C - 1.5);
                      const gap = C - dash;
                      const pct = Math.round(frac * 100);
                      const currentOffset = donutOffset;
                      donutOffset += frac * C;
                      return (
                        <circle key={item.key} cx="60" cy="60" r={R} fill="transparent"
                          stroke={item.color} strokeWidth="16"
                          strokeDasharray={`${dash} ${gap}`} strokeDashoffset={-currentOffset}
                          className={item.clickable ? 'slice clickable' : 'slice'}
                          onMouseEnter={() => setHoveredSlice({ label: item.label, amount: item.amount, pct })}
                          onMouseLeave={() => setHoveredSlice(null)}
                          onClick={() => { if (item.clickable) { setRecordFilter(item.key as CostCategoryKey); setTab('records'); } }}
                        />
                      );
                    })}
                  </svg>
                  <div className="cost-donut-center">
                    <small>{hoveredSlice ? hoveredSlice.label : (activeDep ? t('總持有成本') : t('實付總計'))}</small>
                    <strong>{money(hoveredSlice ? hoveredSlice.amount : grandTotal)}</strong>
                    <span>{hoveredSlice ? hoveredSlice.pct + '%' : '100%'}</span>
                  </div>
                </div>

                <div className="cost-donut-top">
                  {slices.slice(0, 3).map(item => {
                    const pct = Math.round((item.amount / grandTotal) * 100);
                    return (
                      <div key={item.key} className="cost-top-item">
                        <span className="name"><i style={{ background: item.color }} />{t(item.label)}</span>
                        <strong>{pct}%</strong>
                      </div>
                    );
                  })}
                  {slices.length > 3 && (
                    <div className="cost-top-item muted">
                      <span className="name"><i className="rest" />{t('其餘')} {slices.length - 3} {t('項')}</span>
                      <span>{Math.max(1, 100 - slices.slice(0, 3).reduce((s, x) => s + Math.round((x.amount / grandTotal) * 100), 0))}%</span>
                    </div>
                  )}
                </div>
              </div>

              <div className="cost-cat-list">
                {slices.map(item => {
                  const pct = Math.round((item.amount / grandTotal) * 100);
                  const isDep = item.key === 'depreciation';
                  return (
                    <button key={item.key} type="button" disabled={!item.clickable}
                      className={'cost-cat-row' + (isDep ? ' is-dep' : '')}
                      onMouseEnter={() => setHoveredSlice({ label: item.label, amount: item.amount, pct })}
                      onMouseLeave={() => setHoveredSlice(null)}
                      onClick={() => { if (item.clickable) { setRecordFilter(item.key as CostCategoryKey); setTab('records'); } }}>
                      <div className="cost-cat-row-top">
                        <span className="left">
                          <i style={{ background: item.color }} />
                          <strong>{t(item.label)}</strong>
                          <small>({t(item.tag)})</small>
                        </span>
                        <span className="right">
                          <strong>{money(item.amount)}</strong>
                          <small>{pct}%</small>
                        </span>
                      </div>
                      <span className="cost-meter"><i style={{ background: item.color, width: pct + '%' }} /></span>
                    </button>
                  );
                })}
              </div>
            </>
          )}
        </section>

        {/* Transparent Depreciation Formula Card */}
        {activeDep && (
          <section className="cost-card cost-dep-card">
            <div className="cost-card-head">
              <div>
                <h2>{t('折舊計算明細')}</h2>
                <small>{dep.mode === 'new' ? t('新車模式：當年實際跌價') : t('中古車模式：累計折舊平均年攤提')} · {dep.sourceLabel}</small>
              </div>
              <div className="cost-mini-seg">
                <button type="button" className={dep.mode === 'new' ? 'active' : ''} onClick={() => void savePurchaseCondition('new')}>{t('新車')}</button>
                <button type="button" className={dep.mode === 'used' ? 'active' : ''} onClick={() => void savePurchaseCondition('used')}>{t('中古車')}</button>
              </div>
            </div>

            <div className="cost-formula-box">
              {dep.mode === 'new' && scope === 'year' && dep.byYear[year] ? (
                <>
                  <div className="line"><span>{year} {t('年初估算車價')}</span><strong>{money(dep.byYear[year].start)}</strong></div>
                  <div className="line"><span>{year} {t('年末估算車價')}</span><strong>{money(dep.byYear[year].end)}</strong></div>
                  <div className="line total">
                    <span>{year} {t('當年實際跌價')}（-{dep.byYear[year].ratePercent.toFixed(0)}%）</span>
                    <strong>{money(dep.byYear[year].dep)}</strong>
                  </div>
                  <small>{t('折合每月約')} {money(Math.round(dep.byYear[year].dep / 12))}</small>
                </>
              ) : (
                <>
                  <div className="line"><span>{t('購車價格')}（{dep.purchasedOn}）</span><strong>{money(dep.price)}</strong></div>
                  <div className="line"><span>{t('目前估算殘值')}</span><strong>{money(dep.latestResale)}</strong></div>
                  <div className="line total">
                    <span>{t('累計折舊')}（{t('持有')} {monthsLabel(dep.months)}）</span>
                    <strong>{money(dep.totalDep)}</strong>
                  </div>
                  <small>
                    {dep.mode === 'used'
                      ? `${t('平均年攤提')} ${money(dep.annualAvg)}／${t('年')}（${t('約')} ${money(Math.round(dep.annualAvg / 12))}／${t('月')}）`
                      : `${t('累計期間每月平均折舊約')} ${money(Math.round(dep.totalDep / dep.months))}`}
                  </small>
                </>
              )}
            </div>

            <Link className="cost-link-btn" to={root + '/cost/depreciation'}>{t('管理車價估值紀錄')} ›</Link>
          </section>
        )}

        <small className="cost-guide">
          {units.currency !== 'TWD' && <>{t('換算匯率：1 TWD = {rate} {currency}', { rate: units.rate, currency: units.currency })}<br /></>}
          {t('驗車、稅金與保險只計已繳款項；跨月攤提會自動按月分攤。')}{' '}
          <Link to={root + '/cost/categories'}>{t('設定計入的支出項目')} ›</Link>
        </small>
      </div>
    )}

    {/* VIEW 2: RECORDS */}
    {tab === 'records' && (
      <div className="cost-stack">
        {/* Quick Add Expense Card */}
        <section className="cost-card">
          <div className="cost-card-head">
            <h2>{t('記一筆固定或額外支出')}</h2>
            {adding && <button type="button" className="cost-text-btn" onClick={() => setAdding(null)}>{t('收合')}</button>}
          </div>
          <div className="cost-quick-kinds">
            {EXPENSE_KINDS.map(kind => (
              <button key={kind} type="button"
                className={adding?.kind === kind && !adding.row ? 'active' : ''}
                onClick={() => { setStatus(''); setAdding(adding?.kind === kind && !adding.row ? null : { kind }); }}>
                ＋ {t(expenseTypes[kind])}
              </button>
            ))}
          </div>

          {adding && (
            <div className="cost-add-form">
              {adding.kind === 'loanInterest' && (
                <p className="cost-tip">{t('提示：車貸請只記「利息」部分、不含本金還款，避免開啟折舊時重複計算車價。')}</p>
              )}
              <Form key={adding.row?.id ?? adding.kind} save={saveExpense}>
                <Select label="支出類型" name="kind" options={expenseTypes} initial={adding.kind} />
                <Text label="日期" name="at" type="date" initial={adding.row?.at ?? today()} required />
                <MeasureInput label="金額" measure="money" name="amount" initial={adding.row?.amount} required />
                <Text label="項目名稱（選填，例：社區車位、行車紀錄器）" name="title" initial={adding.row?.title} />
                <QuickSpreadFields months={adding.row?.months} startMonth={adding.row?.startMonth} at={adding.row?.at} />
                <Text label="備註" name="note" initial={adding.row?.note} />
                {adding.row && (
                  <button type="button" onClick={() => {
                    if (window.confirm(t('刪除這筆支出？'))) {
                      void repo.remove('expenses', adding.row!.id).then(() => { setAdding(null); setStatus(t('已刪除')); });
                    }
                  }}>{t('刪除這筆')}</button>
                )}
                <button type="button" onClick={() => setAdding(null)}>{t('取消')}</button>
              </Form>
            </div>
          )}
          {status && <p className="drive-note ok" role="status">{status}</p>}
        </section>

        {/* Category Filter Chips */}
        <div className="cost-filter-chips" role="group" aria-label={t('依分類篩選')}>
          <button type="button" className={recordFilter === 'all' ? 'active' : ''} onClick={() => setRecordFilter('all')}>
            {t('全部')}
          </button>
          {(Object.keys(costCategoryMeta) as CostCategoryKey[]).map(key => (
            <button key={key} type="button" className={recordFilter === key ? 'active' : ''} onClick={() => setRecordFilter(key)}>
              {t(costCategoryMeta[key].label)}
            </button>
          ))}
        </div>

        <div className="cost-records-meta">
          <span>{periodLabel} · {t('共')} {filteredRecords.length} {t('筆')}</span>
          <strong>{t('計入合計')} {money(filteredSum)}</strong>
        </div>

        {/* Records List */}
        {filteredRecords.length === 0 ? (
          <section className="cost-card"><p className="cost-empty">{t('此篩選條件下尚無支出紀錄')}</p></section>
        ) : (
          <div className="cost-records-list">
            {filteredRecords.map(item => (
              <button key={item.id} type="button" className="cost-record-row" onClick={() => onRecordClick(item)}>
                <span className="dot" style={{ background: costCategoryMeta[item.category].color }} />
                <span className="body">
                  <strong>{t(item.title)}</strong>
                  <small>
                    {item.at}
                    {item.spread ? ` · ${t('分')} ${item.spread} ${t('個月攤提')}` : ''}
                    {!item.included ? ` · ${t('未計入成本')}` : ''}
                    {item.note ? ` · ${item.note}` : ''}
                  </small>
                </span>
                <span className="amt">
                  <strong>{money(item.periodAmount)}</strong>
                  {item.periodAmount !== item.amount && <small>{t('原')} {money(item.amount)}</small>}
                </span>
              </button>
            ))}
          </div>
        )}
      </div>
    )}
  </Page>;
}

/** Months between two days, counting partial months by day (at least 1). */
function monthsBetween(start: string, end: string): number {
  const days = (recordTime(end.slice(0, 10)) - recordTime(start.slice(0, 10))) / DAY + 1;
  return Math.max(1, Math.round(days / (365.25 / 12) * 10) / 10);
}

/** Sum of each year's depreciation, prorated by how many days of that year fall in the range. */
function depreciationInRange(byYear: Record<number, { dep: number }>, range: CostRange): number {
  let total = 0;
  for (const [key, row] of Object.entries(byYear)) {
    const y = Number(key);
    const from = range.start > y + '-01-01' ? range.start : y + '-01-01';
    const to = range.end < y + '-12-31' ? range.end : y + '-12-31';
    if (from > to) continue;
    const yearDays = (recordTime((y + 1) + '-01-01') - recordTime(y + '-01-01')) / DAY;
    const days = (recordTime(to) - recordTime(from)) / DAY + 1;
    total += row.dep * days / yearDays;
  }
  return total;
}

function availableYearsDeps(currentYear: number, year: number, years: number[], dep: ReturnType<typeof estimateDepreciation>, purchasedOn?: string) {
  return [currentYear, year, years.join(','), dep.status === 'ready' ? dep.ownedYears.join(',') : '', purchasedOn ?? ''].join('|');
}

function QuickSpreadFields({ months: initialMonths, startMonth, at }: { months?: number; startMonth?: string; at?: string }) {
  const { t } = useLocale();
  const [text, setText] = useState(String(spreadMonths({ months: initialMonths ?? 1 })));
  const months = spreadMonths({ months: Number(text) });
  const [chosenStart, setStart] = useState<string>();
  const start = chosenStart ?? (startMonth || (at ?? today()).slice(0, 7));
  const end = addMonths(start + '-01', months - 1).slice(0, 7);
  return <>
    <Field label={'攤提月數（1–' + maxSpreadMonths + '，1 = 不攤提）'}>
      <input name="months" type="number" inputMode="numeric" min={1} max={maxSpreadMonths} step={1} value={text} required
        onChange={event => setText(event.target.value)} />
    </Field>
    <div className="spread-presets" role="group" aria-label={t('常用攤提月數')}>
      {[1, 3, 6, 12, 24].map(count => (
        <button key={count} type="button" aria-pressed={months === count} className={months === count ? 'primary' : ''}
          onClick={() => setText(String(count))}>{count === 1 ? t('不攤提') : `${count} ${t('個月')}`}</button>
      ))}
    </div>
    {months > 1 && <>
      <Field label="從哪個月開始攤"><input name="startMonth" type="month" value={start} required
        onChange={event => setStart(event.target.value)} /></Field>
      <small>{/^\d{4}-\d{2}$/.test(start) ? `${start.replace('-', '/')}～${end.replace('-', '/')}，${t('共')} ${months} ${t('個月平均分攤')}` : ''}</small>
    </>}
  </>;
}
