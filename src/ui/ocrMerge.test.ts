import { describe, expect, it } from 'vitest';
import { editOcrField, firstParsed, mergeOcr, type OcrForm } from './ocrMerge';

const fields = ['at', 'odometer', 'amount', 'liters', 'unitPrice'] as const;
const empty: OcrForm = { values: {}, edited: {}, filled: {} };

describe('能源補給辨識結果', () => {
  it('帶入並標記辨識值，保留零元並轉成日期時間欄位格式', () => {
    const result = mergeOcr(empty, { at: '2026-12-09T15:00:12+08:00', odometer: 123, amount: 0 }, fields);
    expect(result.values).toEqual({ at: '2026-12-09T15:00', odometer: '123', amount: '0' });
    expect(result.filled).toEqual({ at: true, odometer: true, amount: true });
    expect(empty.values).toEqual({});
  });

  it('保留手填值與使用者刻意清空的欄位', () => {
    const edited = editOcrField(editOcrField(empty, 'odometer', '123'), 'amount', '');
    const result = mergeOcr(edited, { odometer: 456, amount: 321, liters: 12 }, fields);
    expect(result.values).toEqual({ odometer: '123', amount: '', liters: '12' });
    expect(result.filled.liters).toBe(true);
    expect(result.filled.odometer).toBeFalsy();
    expect(result.filled.amount).toBeFalsy();
  });

  it('修改後清除標記，再辨識時仍保留修改值並更新其他欄位', () => {
    const recognized = mergeOcr(empty, { amount: 100, liters: 5, unitPrice: 20 }, fields);
    const edited = editOcrField(recognized, 'amount', '90');
    const result = mergeOcr(edited, { amount: 110, liters: 6 }, fields);
    expect(result.values).toEqual({ amount: '90', liters: '6' });
    expect(result.filled).toEqual({ amount: false, liters: true });
  });

  it('保留原有實付與儀表值，並帶入辨識到的公升數', () => {
    const existing = editOcrField(editOcrField(empty, 'amount', '850'), 'dashEfficiency', '10.8');
    const result = mergeOcr(existing, { amount: 880, liters: 25 }, ['amount', 'liters']);
    expect(result.values).toEqual({ amount: '850', dashEfficiency: '10.8', liters: '25' });
  });

  it('只合併適用欄位', () => {
    const result = mergeOcr(empty, { amount: 100, liters: 5 }, ['amount']);
    expect(result.values).toEqual({ amount: '100' });
    expect(result.filled).toEqual({ amount: true });
  });
});

describe('照片辨識欄位來源', () => {
  it('同一來源有多張照片時，可補足欄位並保留來源優先順序', () => {
    const captures = {
      pump: { parsed: { amount: 900, liters: 20 } },
      'pump:extra': { parsed: { amount: 910, liters: 21 } },
      receipt: { parsed: { unitPrice: 29 } },
      'receipt:extra': { parsed: { amount: 580, unitPrice: 30 } },
    };
    expect(firstParsed(captures, 'amount', 'fuel')).toBe(580);
    expect(firstParsed(captures, 'unitPrice', 'fuel')).toBe(29);
    expect(firstParsed(captures, 'liters', 'fuel')).toBe(20);
  });

  it('加油時依照片來源取欄位，並允許單據補足公升數和牌價', () => {
    const pump = { parsed: { amount: 1200, liters: 42.38, unitPrice: 30.2, at: '2026-12-08', odometer: 99 } };
    const receipt = { parsed: { amount: 1150, liters: 40, unitPrice: 29, at: '2026-12-09' } };
    const odometer = { parsed: { odometer: 1200, liters: 1 } };
    const captures = { pump, receipt, odometer };
    expect(firstParsed(captures, 'amount', 'fuel')).toBe(1150);
    expect(firstParsed(captures, 'at', 'fuel')).toBe('2026-12-09');
    expect(firstParsed(captures, 'odometer', 'fuel')).toBe(1200);
    expect(firstParsed(captures, 'liters', 'fuel')).toBe(42.38);
    expect(firstParsed(captures, 'unitPrice', 'fuel')).toBe(29);
    expect(firstParsed({ pump }, 'amount', 'fuel')).toBeUndefined();
    expect(firstParsed({ pump }, 'at', 'fuel')).toBeUndefined();
    expect(firstParsed({ pump }, 'odometer', 'fuel')).toBeUndefined();
    expect(firstParsed({ receipt, odometer }, 'liters', 'fuel')).toBe(40);
    expect(firstParsed({ receipt, odometer }, 'unitPrice', 'fuel')).toBe(29);
    expect(firstParsed({ pump }, 'amount', 'charge')).toBe(1200);
  });
});
