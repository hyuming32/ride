import { describe, expect, it } from 'vitest';
import { readTakenAt } from './exif';

function jpeg(little: boolean, includeOriginal = true) {
  const tiffStart = 12;
  const tiffLength = 96;
  const buffer = new ArrayBuffer(tiffStart + tiffLength + 2);
  const bytes = new Uint8Array(buffer);
  bytes.set([0xff, 0xd8, 0xff, 0xe1, 0, tiffLength + 8, 0x45, 0x78, 0x69, 0x66, 0, 0]);
  bytes.set([0xff, 0xd9], tiffStart + tiffLength);
  const tiff = new DataView(buffer, tiffStart, tiffLength);
  const short = (offset: number, value: number) => tiff.setUint16(offset, value, little);
  const long = (offset: number, value: number) => tiff.setUint32(offset, value, little);
  function entry(offset: number, tag: number, type: number, count: number, value: number) {
    short(offset, tag);
    short(offset + 2, type);
    long(offset + 4, count);
    long(offset + 8, value);
  }
  tiff.setUint16(0, little ? 0x4949 : 0x4d4d);
  short(2, 42);
  long(4, 8);
  short(8, includeOriginal ? 2 : 1);
  entry(10, 0x0132, 2, 20, 56);
  if (includeOriginal) {
    entry(22, 0x8769, 4, 1, 38);
    short(38, 1);
    entry(40, 0x9003, 2, 20, 76);
  }
  bytes.set(new TextEncoder().encode('2026:12:10 12:30:10\0'), tiffStart + 56);
  bytes.set(new TextEncoder().encode('2026:12:09 10:23:59\0'), tiffStart + 76);
  return buffer;
}

describe('JPEG 拍攝時間', () => {
  it.each([true, false])('解析兩種位元組順序的 DateTimeOriginal（little endian = %s）', little => {
    expect(readTakenAt(jpeg(little))).toBe('2026-12-09T10:23');
  });

  it('缺少 DateTimeOriginal 時改讀 DateTime', () => {
    expect(readTakenAt(jpeg(true, false))).toBe('2026-12-10T12:30');
  });

  it('非 JPEG 或 JPEG 沒有 Exif 時回傳 undefined', () => {
    expect(readTakenAt(new ArrayBuffer(0))).toBeUndefined();
    expect(readTakenAt(Uint8Array.of(0xff, 0xd8, 0xff, 0xd9).buffer)).toBeUndefined();
  });

  it('截斷和損壞的偏移不會丟出例外', () => {
    expect(readTakenAt(jpeg(true).slice(0, 30))).toBeUndefined();
    const malformed = jpeg(false);
    new DataView(malformed).setUint32(16, 0xffffffff);
    expect(readTakenAt(malformed)).toBeUndefined();
  });
});
