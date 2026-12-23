import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import type { ImportCell, ImportTable } from './importTable';

const entities: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const decode = (value: string) => value.replace(/&(#x[\da-f]+|#\d+|amp|lt|gt|quot|apos);/gi, (entity, token: string) => {
  if (!token.startsWith('#')) return entities[token] ?? entity;
  const hex = token[1].toLowerCase() === 'x';
  const code = Number.parseInt(token.slice(hex ? 2 : 1), hex ? 16 : 10);
  return code <= 0x10ffff ? String.fromCodePoint(code) : entity;
});
const encode = (value: string) => value.replace(/[&<>"']/g, char => {
  switch (char) {
    case '&': return '&amp;';
    case '<': return '&lt;';
    case '>': return '&gt;';
    case '"': return '&quot;';
    default: return '&apos;';
  }
});

function attribute(tag: string, name: string) {
  const match = new RegExp('(?:^|\\s)' + name + '\\s*=\\s*(?:"([^"]*)"|\'([^\']*)\')').exec(tag);
  return match && decode(match[1] ?? match[2]);
}

const textRuns = (xml: string) => [...xml.replace(/<(?:\w+:)?rPh\b[^>]*>[\s\S]*?<\/(?:\w+:)?rPh>/g, '')
  .matchAll(/<(?:\w+:)?t(?:\s[^>]*)?>([\s\S]*?)<\/(?:\w+:)?t>/g)].map(match => decode(match[1])).join('');

function workbookPath(target: string) {
  const parts: string[] = [];
  for (const part of (target.startsWith('/') ? target : 'xl/' + target).split('/')) {
    if (part === '..') parts.pop();
    else if (part && part !== '.') parts.push(part);
  }
  return parts.join('/');
}

export function readXlsx(bytes: Uint8Array): ImportCell[][] {
  const files = unzipSync(bytes);
  const xml = (path: string) => files[path] ? strFromU8(files[path]) : '';
  const firstSheet = xml('xl/workbook.xml').match(/<(?:\w+:)?sheet\b[^>]*>/)?.[0];
  const id = firstSheet && attribute(firstSheet, 'r:id');
  const relationship = id && [...xml('xl/_rels/workbook.xml.rels').matchAll(/<(?:\w+:)?Relationship\b[^>]*>/g)]
    .find(([tag]) => attribute(tag, 'Id') === id);
  const target = relationship && attribute(relationship[0], 'Target');
  const sheet = (target && xml(workbookPath(target))) || xml('xl/worksheets/sheet1.xml');
  if (!sheet) throw new Error('找不到 Excel 工作表');
  const shared = [...xml('xl/sharedStrings.xml').matchAll(/<(?:\w+:)?si\b[^>]*?(?:\/>|>([\s\S]*?)<\/(?:\w+:)?si>)/g)]
    .map(match => textRuns(match[1] ?? ''));
  const rows: ImportCell[][] = [];
  let rowNumber = 0;
  for (const [, rowTag, content = ''] of sheet.matchAll(/<(?:\w+:)?row\b([^>]*?)(?:\/>|>([\s\S]*?)<\/(?:\w+:)?row>)/g)) {
    rowNumber = Number(attribute(rowTag, 'r')) || rowNumber + 1;
    let column = 0;
    for (const [, tag, cell = ''] of content.matchAll(/<(?:\w+:)?c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/(?:\w+:)?c>)/g)) {
      const address = /^([A-Z]+)(\d+)$/i.exec(attribute(tag, 'r') ?? '');
      const rowIndex = (address ? Number(address[2]) : rowNumber) - 1;
      if (address) column = [...address[1].toUpperCase()].reduce((index, letter) => index * 26 + letter.charCodeAt(0) - 64, 0) - 1;
      if (rowIndex < 0 || rowIndex >= 1048576 || column < 0 || column >= 16384) throw new Error('Excel 儲存格位置無效');
      const raw = decode(/<(?:\w+:)?v(?:\s[^>]*)?>([\s\S]*?)<\/(?:\w+:)?v>/.exec(cell)?.[1] ?? '');
      let value: ImportCell = raw;
      switch (attribute(tag, 't')) {
        case 's': value = raw ? shared[Number(raw)] ?? '' : ''; break;
        case 'inlineStr': value = textRuns(cell); break;
        case 'b': case 'str': case 'e': case 'd': break;
        default: if (raw.trim() && Number.isFinite(Number(raw))) value = Number(raw);
      }
      const row = rows[rowIndex] ??= [];
      while (row.length < column) row.push('');
      row[column++] = value;
    }
    if (rowNumber < 1 || rowNumber > 1048576) throw new Error('Excel 列號無效');
    rows[rowNumber - 1] ??= [];
  }
  return Array.from(rows, row => row ?? []);
}

function columnName(index: number) {
  let name = '';
  for (let value = index + 1; value > 0; value = Math.floor((value - 1) / 26)) {
    name = String.fromCharCode(65 + (value - 1) % 26) + name;
  }
  return name;
}

const spreadsheet = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const office = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const relationships = 'http://schemas.openxmlformats.org/package/2006/relationships';
const mimePrefix = 'application/vnd.openxmlformats-officedocument.spreadsheetml.';

export interface XlsxSheet {
  name: string;
  rows: ImportTable;
  colWidths?: readonly number[];
}

function sanitizeSheetName(raw: string, used: Set<string>): string {
  const cleaned = raw.replace(/[[\]:*?/\\]/g, '').trim().slice(0, 31) || 'Sheet';
  let candidate = cleaned;
  let suffix = 2;
  while (used.has(candidate)) {
    const tag = ` (${suffix++})`;
    candidate = cleaned.slice(0, 31 - tag.length) + tag;
  }
  used.add(candidate);
  return candidate;
}

function buildWorksheetXml(rows: ImportTable, colWidths?: readonly number[]): string {
  const columns = colWidths?.map((width, index) =>
    width > 0 && Number.isFinite(width) ? `<col min="${index + 1}" max="${index + 1}" width="${width}" customWidth="1"/>` : '',
  ).join('');
  const data = rows.map((row, index) => {
    const cells = row.map((value, column) => {
      const attributes = `r="${columnName(column)}${index + 1}"` + (index === 0 ? ' s="1"' : '');
      return typeof value === 'number' && Number.isFinite(value)
        ? `<c ${attributes}><v>${value}</v></c>`
        : `<c ${attributes} t="inlineStr"><is><t xml:space="preserve">${encode(String(value))}</t></is></c>`;
    }).join('');
    return `<row r="${index + 1}">${cells}</row>`;
  }).join('');
  return `<worksheet xmlns="${spreadsheet}"><sheetViews><sheetView workbookViewId="0">` +
    '<pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>' +
    (columns ? `<cols>${columns}</cols>` : '') + `<sheetData>${data}</sheetData></worksheet>`;
}

/** 寫出支援多個工作表的 Excel (.xlsx) 檔案。 */
export function writeXlsxBook(sheets: readonly XlsxSheet[]): Uint8Array {
  const list = sheets.length ? sheets : [{ name: 'Sheet1', rows: [] as ImportTable }];
  const usedNames = new Set<string>();
  const normalized = list.map((sheet, index) => ({
    name: sanitizeSheetName(sheet.name, usedNames),
    rows: sheet.rows,
    colWidths: sheet.colWidths,
    num: index + 1,
  }));

  const files: Record<string, string> = {
    '[Content_Types].xml': '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
      '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
      '<Default Extension="xml" ContentType="application/xml"/>' +
      `<Override PartName="/xl/workbook.xml" ContentType="${mimePrefix}sheet.main+xml"/>` +
      normalized.map(s => `<Override PartName="/xl/worksheets/sheet${s.num}.xml" ContentType="${mimePrefix}worksheet+xml"/>`).join('') +
      `<Override PartName="/xl/styles.xml" ContentType="${mimePrefix}styles+xml"/></Types>`,
    '_rels/.rels': `<Relationships xmlns="${relationships}"><Relationship Id="rId1" Type="${office}/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
    'xl/workbook.xml': `<workbook xmlns="${spreadsheet}" xmlns:r="${office}"><bookViews><workbookView/></bookViews><sheets>` +
      normalized.map(s => `<sheet name="${encode(s.name)}" sheetId="${s.num}" r:id="rId${s.num}"/>`).join('') +
      '</sheets></workbook>',
    'xl/_rels/workbook.xml.rels': `<Relationships xmlns="${relationships}">` +
      normalized.map(s => `<Relationship Id="rId${s.num}" Type="${office}/worksheet" Target="worksheets/sheet${s.num}.xml"/>`).join('') +
      `<Relationship Id="rId${normalized.length + 1}" Type="${office}/styles" Target="styles.xml"/></Relationships>`,
    'xl/styles.xml': `<styleSheet xmlns="${spreadsheet}">` +
      '<fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts>' +
      '<fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills>' +
      '<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>' +
      '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>' +
      '<cellXfs count="2"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>' +
      '<xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/></cellXfs>' +
      '<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>',
  };

  for (const sheet of normalized) {
    files[`xl/worksheets/sheet${sheet.num}.xml`] = buildWorksheetXml(sheet.rows, sheet.colWidths);
  }

  return zipSync(Object.fromEntries(Object.entries(files).map(([path, content]) =>
    [path, strToU8('<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' + content)])));
}

export function writeXlsx(rows: ImportTable, options?: { colWidths?: readonly number[]; sheetName?: string }): Uint8Array {
  return writeXlsxBook([{ name: options?.sheetName ?? '加油紀錄', rows, colWidths: options?.colWidths }]);
}
