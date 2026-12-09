import { describe, expect, it } from 'vitest';
import { editOcrField, mergeOcr, type OcrForm } from './ocrMerge';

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

  it('保留原有實付與儀表值，只帶入空白的加油機金額', () => {
    const existing = editOcrField(editOcrField(empty, 'amount', '850'), 'dashEfficiency', '10.8');
    const result = mergeOcr(existing, { amount: 880, pumpAmount: 900 }, ['amount', 'pumpAmount']);
    expect(result.values).toEqual({ amount: '850', dashEfficiency: '10.8', pumpAmount: '900' });
  });

  it('只合併適用欄位', () => {
    const result = mergeOcr(empty, { amount: 100, liters: 5 }, ['amount']);
    expect(result.values).toEqual({ amount: '100' });
    expect(result.filled).toEqual({ amount: true });
  });
});
