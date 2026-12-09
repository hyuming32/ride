export interface ParsedReading {
  liters?: number;
  unitPrice?: number;
  amount?: number;
  odometer?: number;
  at?: string;
  confidence: number;
  warnings: string[];
}

export function checkFuelTotal(liters: number, unitPrice: number, amount: number) {
  return Math.abs(liters * unitPrice - amount) <= Math.max(1, amount * 0.01) + 1e-8;
}

export function parseReading(text: string): ParsedReading {
  const raw = text.normalize('NFKC').replace(/(\d),(?=\d{3}\b)/g, '$1');
  const value = (patterns: RegExp[]) => {
    for (const pattern of patterns) {
      const match = raw.match(pattern);
      if (match) return Number(match[1]);
    }
  };
  let liters = value([/(?:公升數|加油量|數量|volume)\s*[:=]?\s*(\d+(?:\.\d+)?)/i, /(\d+(?:\.\d+)?)\s*(?:公升|liters?\b|L\b)/i]);
  let unitPrice = value([/(?:單價|price\s*\/\s*l|unit\s*price)\s*[:=]?\s*(\d+(?:\.\d+)?)/i, /(\d+(?:\.\d+)?)\s*(?:元\s*\/\s*(?:公升|L))/i]);
  let amount = value([/(?:實付金額|實付)\s*[:=]?\s*(?:NT\s*\$|\$)?\s*(\d+(?:\.\d+)?)/i, /(?:總金額|總計|合計|金額|total)\s*[:=]?\s*(?:NT\s*\$|\$)?\s*(\d+(?:\.\d+)?)/i, /(?:NT\s*\$|\$)\s*(\d+(?:\.\d+)?)/i, /(\d+(?:\.\d+)?)\s*元(?!\s*\/)/]);
  if (liters === undefined && unitPrice === undefined && amount === undefined) {
    const numbers = raw.split(/\r?\n/).map(line => line.trim()).filter(line => /^\d+(?:\.\d+)?$/.test(line));
    if (numbers.length === 3) {
      const [paid, volume, price] = numbers.map(Number);
      if (paid > 0 && volume > 0 && volume <= 160 && price >= 10 && price <= 100 && checkFuelTotal(volume, price, paid)) {
        amount = paid;
        liters = volume;
        unitPrice = price;
      }
    }
  }
  const odometer = value([/(?:ODO(?:METER)?|總里程|里程)\s*[:=]?\s*(\d{1,9})(?![\d.])/i, /(?:^|\n)\s*(\d{3,9})\s*km\b/i]);
  const date = raw.match(/\b(20\d{2}|1\d{2})[\/年.-](\d{1,2})[\/月.-](\d{1,2})(?:日)?(?:[ T]+(\d{1,2}):(\d{2})(?::(\d{2}))?)?/);
  let at: string | undefined;
  if (date) {
    const year = +date[1] + (+date[1] < 1911 ? 1911 : 0);
    const pad = (s: string) => s.padStart(2, '0');
    const day = [year, pad(date[2]), pad(date[3])].join('-');
    const time = [pad(date[4] ?? '0'), date[5] ?? '00', date[6] ?? '00'].join(':');
    const utc = new Date(day + 'T' + time + 'Z');
    if (!Number.isNaN(utc.getTime()) && utc.toISOString().startsWith(day + 'T' + time)) at = day + 'T' + time + '+08:00';
  }
  const warnings: string[] = [];
  const count = [liters, unitPrice, amount, odometer, at].filter(field => field !== undefined).length;
  const complete = liters !== undefined && unitPrice !== undefined && amount !== undefined;
  const verified = liters !== undefined && unitPrice !== undefined && amount !== undefined &&
    checkFuelTotal(liters, unitPrice, amount);
  if (complete && !verified) warnings.push('單價 × 公升與金額不一致，請確認辨識結果或折扣。');
  if (!count) warnings.push('找不到可帶入的欄位，請手動輸入。');
  const confidence = Math.max(0, Math.min(1, count * 0.15 + (verified ? 0.25 : complete ? -0.25 : 0)));
  return { liters, unitPrice, amount, odometer, at, confidence, warnings };
}
