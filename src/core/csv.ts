export function writeCsv(rows: readonly (readonly string[])[]): string {
  return '\uFEFF' + rows.map(row => row.map(value =>
    /[",\r\n]/.test(value) ? '"' + value.replaceAll('"', '""') + '"' : value,
  ).join(',')).join('\r\n') + '\r\n';
}

export function readCsv(text: string): string[][] {
  const source = text.replace(/^\uFEFF/, '');
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;
  let closed = false;
  for (let i = 0; i < source.length; i++) {
    const char = source[i];
    if (inQuotes) {
      if (char !== '"') field += char;
      else if (source[i + 1] === '"') { field += '"'; i++; }
      else { inQuotes = false; closed = true; }
    } else if (char === ',' || char === '\r' || char === '\n') {
      row.push(field);
      field = '';
      closed = false;
      if (char !== ',') {
        rows.push(row);
        row = [];
        if (char === '\r' && source[i + 1] === '\n') i++;
      }
    } else if (char === '"' && !field && !closed) inQuotes = true;
    else if (closed || char === '"') throw new Error('CSV 引號格式錯誤');
    else field += char;
  }
  if (inQuotes) throw new Error('CSV 引號未關閉');
  if (row.length || field || closed) rows.push([...row, field]);
  return rows;
}
