import { strFromU8, unzipSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import { readCsv } from './csv';
import type { Dataset } from './energy';
import { buildReport } from './report';
import { reportCsvZip, reportFileName, reportTables, reportXlsx } from './reportExport';
import { readXlsx, writeXlsxBook } from './xlsx';
import type { Vehicle } from '../data/model';

const baseRow = {
  vehicleId: 'v1',
  createdAt: '2026-01-01T00:00:00+08:00',
  updatedAt: '2026-01-01T00:00:00+08:00',
  deletedAt: null,
};

const vehicle: Vehicle = {
  ...baseRow,
  id: 'v1',
  name: 'Model 3',
  plate: 'EAB-8888',
  type: 'car',
  powertrain: 'ev',
  odometer: 5000,
  purchasedOn: '2025-01-01',
  specs: [],
};

const data: Dataset = {
  vehicles: [vehicle],
  energy_logs: [
    { ...baseRow, id: 'c1', at: '2026-01-10T10:00:00+08:00', odometer: 5100, amount: 300, place: '超充', note: '', kind: 'charge', chargeMode: 'dc', kwh: 30 },
    { ...baseRow, id: 'c2', at: '2026-02-10T10:00:00+08:00', odometer: 5400, amount: 400, place: '家充', note: '', kind: 'charge', chargeMode: 'home', kwh: 50 },
  ],
  services: [
    { ...baseRow, id: 's1', at: '2026-02-15', odometer: 5450, title: '輪胎對調', amount: 600, shop: '原廠', note: '檢查胎壓' },
  ],
  adv_checks: [],
  adv_items: [],
  notes: [],
  note_entries: [],
  dues: [
    { ...baseRow, id: 'd1', kind: 'voluntary', amount: 24000, dueOn: '2027-01-01', paidOn: '2026-01-05', insurer: '國泰產險', policyNo: 'EV-001' },
  ],
  expenses: [
    { ...baseRow, id: 'x1', kind: 'etc', amount: 350, at: '2026-02-01', note: '' },
    { ...baseRow, id: 'x2', kind: 'fine', amount: 1200, at: '2026-02-20', note: '違停' },
  ],
  ocr_samples: [],
  settings: [],
  photos: [],
  reminders: [],
};

describe('writeXlsxBook and reportExport', () => {
  it('writes single-sheet workbooks readable by readXlsx and sanitizes sheet names', () => {
    const firstRows = [['項目', '金額'], ['保養', 1500]] as const;
    const secondRows = [['月份', '合計'], ['1月', 900]] as const;
    const bytes = writeXlsxBook([
      { name: '總覽:測試/[1]*?\\超過三十一字元的超長工作表名稱會被截斷', rows: firstRows, colWidths: [14, 12] },
      { name: '每月支出', rows: secondRows },
    ]);
    expect(readXlsx(bytes)).toEqual([['項目', '金額'], ['保養', 1500]]);

    const files = unzipSync(bytes);
    const workbookXml = strFromU8(files['xl/workbook.xml']);
    expect(workbookXml).toContain('總覽測試1超過三十一字元的超長工作表名稱會被截斷');
    expect(workbookXml).toContain('每月支出');
    expect(files['xl/worksheets/sheet2.xml']).toBeDefined();
  });

  it('builds 6 report sheets with numeric cells preserved and exports valid xlsx and csv zip', () => {
    const report = buildReport({
      vehicle,
      data,
      include: { etc: true, fine: false },
      period: 2026,
      today: '2026-03-01',
    });
    const sheets = reportTables(report);
    expect(sheets.map(s => s.name)).toEqual(['總覽', '每月支出', '能源', '保養維修', '稅金保險', '其他支出']);

    // 確認數字欄位保持 number 型別
    const totalRow = sheets[0].rows.find(r => r[0] === '期間總支出');
    expect(typeof totalRow?.[1]).toBe('number');
    expect(totalRow?.[1]).toBe(report.cost.total);

    const monthlyJan = sheets[1].rows[1];
    expect(typeof monthlyJan[monthlyJan.length - 1]).toBe('number');

    const serviceRow = sheets[3].rows[1];
    expect(typeof serviceRow[1]).toBe('number');
    expect(typeof serviceRow[5]).toBe('number');

    const dueRow = sheets[4].rows[1];
    expect(typeof dueRow[5]).toBe('number');

    const expenseRow = sheets[5].rows[1];
    expect(typeof expenseRow[1]).toBe('number');
    expect(typeof expenseRow[2]).toBe('number');

    // Excel 檔驗證
    const xlsxBytes = reportXlsx(report);
    const parsedFirst = readXlsx(xlsxBytes);
    expect(parsedFirst[0]).toEqual(['項目', '數值', '單位／說明']);
    const workbookXml = strFromU8(unzipSync(xlsxBytes)['xl/workbook.xml']);
    for (const name of ['總覽', '每月支出', '能源', '保養維修', '稅金保險', '其他支出']) {
      expect(workbookXml).toContain(name);
    }

    // CSV ZIP 驗證
    const zipBytes = reportCsvZip(report);
    const zipFiles = unzipSync(zipBytes);
    expect(Object.keys(zipFiles).sort()).toEqual([
      '01-總覽.csv', '02-每月支出.csv', '03-能源.csv', '04-保養維修.csv', '05-稅金保險.csv', '06-其他支出.csv',
    ]);
    const rawCsv = zipFiles['04-保養維修.csv'];
    expect(Array.from(rawCsv.slice(0, 3))).toEqual([0xef, 0xbb, 0xbf]);
    const csvText = strFromU8(rawCsv);
    expect(readCsv(csvText)[1][2]).toBe('輪胎對調');

    expect(reportFileName('My / Car', '2026 年度', 'xlsx')).toBe('RideWell-報告-My-Car-2026-年度.xlsx');
  });
});
