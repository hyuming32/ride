import { strToU8, zipSync } from 'fflate';
import { costCategoryMeta, type CostCategoryKey } from './cost';
import { writeCsv } from './csv';
import { reportCostGroups, type ReportData } from './report';
import { writeXlsxBook } from './xlsx';

export interface ReportSheet {
  name: string;
  rows: (string | number)[][];
  colWidths?: number[];
}

const powertrainNames = { gas: '油車', ev: '電動車', phev: '插電油電' } as const;
const vehicleTypeNames = { car: '汽車', moto: '機車' } as const;

function roundNumber(value: number | undefined, digits = 2): number | '' {
  if (value === undefined || !Number.isFinite(value)) return '';
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
}

/** 產生養車報告多工作表資料，數字欄位一律保留 number 型別供 Excel 計算。 */
export function reportTables(report: ReportData): ReportSheet[] {
  const { header, cost, monthly, energy, services, dues, expenses } = report;
  const groups = reportCostGroups(cost.categories, cost.total, cost.previous?.categories);

  const overviewRows: (string | number)[][] = [
    ['項目', '數值', '單位／說明'],
    ['車輛名稱', header.vehicleName, ''],
    ['車牌', header.plate || '—', ''],
    ['車種／動力', `${vehicleTypeNames[header.type]}・${powertrainNames[header.powertrain]}`, header.displacementCc ? `${header.displacementCc} cc` : ''],
    ['報告期間', header.periodLabel, `${header.start} ～ ${header.end}`],
    ['期初里程', header.startOdometer ?? '', header.startOdometer !== undefined ? 'km' : '無紀錄'],
    ['期末里程', header.endOdometer ?? '', header.endOdometer !== undefined ? 'km' : '無紀錄'],
    ['期間里程', cost.distance, 'km'],
    ['期間總支出', cost.total, 'NT$'],
    ['每公里成本', roundNumber(cost.perKm, 2), cost.perKm !== undefined ? 'NT$/km' : '無里程'],
    ['平均每月', cost.perMonth, `${cost.months} 個月`],
    ['固定成本', cost.fixedTotal, 'NT$'],
    ['變動成本', cost.variableTotal, 'NT$'],
    ['', '', ''],
    ['分類', '筆數', '金額', '占比 (%)'],
    ...groups.map(group => [group.label, group.count, group.amount, group.pct]),
    ['合計', groups.reduce((sum, g) => sum + g.count, 0), cost.total, cost.total > 0 ? 100 : 0],
  ];

  const categoryKeys = Object.keys(costCategoryMeta) as CostCategoryKey[];
  const monthlyRows: (string | number)[][] = [
    ['期間', ...categoryKeys.map(k => costCategoryMeta[k].label), '合計'],
    ...monthly.map(row => [row.label, ...categoryKeys.map(k => row.categories[k]), row.total]),
    [
      '合計',
      ...categoryKeys.map(k => monthly.reduce((sum, row) => sum + row.categories[k], 0)),
      monthly.reduce((sum, row) => sum + row.total, 0),
    ],
  ];

  const energyRows: (string | number)[][] = [
    ['類別', '項目', '數值', '單位'],
  ];
  if (energy.fuel) {
    energyRows.push(
      ['燃油', '平均油耗', roundNumber(energy.fuel.kmPerLiter, 2), 'km/L'],
      ['燃油', '總加油量', roundNumber(energy.fuel.liters, 2), 'L'],
      ['燃油', '加油次數', energy.fuel.count, '次'],
      ['燃油', '加油總金額', energy.fuel.amount, 'NT$'],
      ['燃油', '平均油價', roundNumber(energy.fuel.avgPrice, 2), 'NT$/L'],
      ['燃油', '每公里能源費', roundNumber(energy.fuel.perKm, 2), 'NT$/km'],
    );
  }
  if (energy.charge) {
    energyRows.push(
      ['電能', '平均電耗', roundNumber(energy.charge.kmPerKwh, 2), 'km/kWh'],
      ['電能', '總充電度數', roundNumber(energy.charge.kwh, 2), 'kWh'],
      ['電能', '充電次數', energy.charge.count, '次'],
      ['電能', '充電總金額', energy.charge.amount, 'NT$'],
      ['電能', '每度電平均成本', roundNumber(energy.charge.avgPrice, 2), 'NT$/kWh'],
      ['電能', '每公里能源費', roundNumber(energy.charge.perKm, 2), 'NT$/km'],
    );
  }
  const periodLabels = (energy.fuel?.monthly ?? energy.charge?.monthly ?? []).map(p => p.label);
  if (periodLabels.length) {
    energyRows.push(['', '', '', '']);
    const efficiencyHeader: (string | number)[] = ['期間'];
    if (energy.fuel) efficiencyHeader.push('平均油耗 (km/L)');
    if (energy.charge) efficiencyHeader.push('平均電耗 (km/kWh)');
    energyRows.push(efficiencyHeader);
    periodLabels.forEach((label, index) => {
      const row: (string | number)[] = [label];
      if (energy.fuel) row.push(roundNumber(energy.fuel.monthly[index]?.value, 2));
      if (energy.charge) row.push(roundNumber(energy.charge.monthly[index]?.value, 2));
      energyRows.push(row);
    });
  }

  const serviceRows: (string | number)[][] = [
    ['日期', '里程 (km)', '項目', '進階明細', '店家', '金額', '備註'],
    ...services.map(row => [
      row.at,
      row.odometer,
      row.title,
      row.items?.map(item => `${item.system}・${item.item}（${item.action}）`).join('；') ?? '',
      row.shop,
      row.amount,
      row.note,
    ]),
    ['合計', '', '', '', '', services.reduce((sum, row) => sum + row.amount, 0), ''],
  ];

  const duesRows: (string | number)[][] = [
    ['項目', '繳費日', '保險公司／說明', '保單號碼', '保障項目', '金額'],
    ...dues.map(row => [
      row.kind,
      row.paidOn,
      [row.insurer, row.note].filter(Boolean).join('・'),
      row.policyNo,
      row.coverages,
      row.amount,
    ]),
    ['合計', '', '', '', '', dues.reduce((sum, row) => sum + row.amount, 0)],
  ];

  const expenseRows: (string | number)[][] = [
    ['類別', '筆數', '金額', '是否計入成本', '說明'],
    ...expenses.map(row => [
      row.kind,
      row.count,
      row.amount,
      row.included ? '是' : '否',
      row.included ? '' : '設定為不計入成本',
    ]),
    [
      '計入合計',
      expenses.filter(row => row.included).reduce((sum, row) => sum + row.count, 0),
      expenses.filter(row => row.included).reduce((sum, row) => sum + row.amount, 0),
      '',
      '',
    ],
  ];

  return [
    { name: '總覽', rows: overviewRows, colWidths: [18, 20, 22, 12] },
    { name: '每月支出', rows: monthlyRows, colWidths: [12, ...categoryKeys.map(() => 14), 14] },
    { name: '能源', rows: energyRows, colWidths: [12, 18, 14, 14] },
    { name: '保養維修', rows: serviceRows, colWidths: [14, 12, 22, 32, 16, 12, 24] },
    { name: '稅金保險', rows: duesRows, colWidths: [20, 14, 22, 16, 30, 12] },
    { name: '其他支出', rows: expenseRows, colWidths: [16, 10, 14, 14, 22] },
  ];
}

/** 產出包含六個工作表的養車報告 Excel 檔案。 */
export function reportXlsx(report: ReportData): Uint8Array {
  return writeXlsxBook(reportTables(report));
}

/** 將各工作表轉成含 BOM 的 CSV 並打包成 ZIP。 */
export function reportCsvZip(report: ReportData): Uint8Array {
  const sheets = reportTables(report);
  const files: Record<string, Uint8Array> = {};
  sheets.forEach((sheet, index) => {
    const prefix = String(index + 1).padStart(2, '0');
    const text = writeCsv(sheet.rows.map(row => row.map(cell => String(cell))));
    files[`${prefix}-${sheet.name}.csv`] = strToU8(text);
  });
  return zipSync(files);
}

/** 組出安全的匯出檔名。 */
export function reportFileName(vehicleName: string, periodLabel: string, ext: 'xlsx' | 'zip'): string {
  const clean = (text: string) => text.replace(/[\\/:*?"<>|\s]+/g, '-').replace(/^-+|-+$/g, '') || 'ridewell';
  return `RideWell-報告-${clean(vehicleName)}-${clean(periodLabel)}.${ext}`;
}
