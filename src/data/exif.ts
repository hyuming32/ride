export function exifDate(raw: unknown): string | undefined {
  if (typeof raw !== 'string') return;
  const match = /^(\d{4}):(\d{2}):(\d{2}) (\d{2}):(\d{2}):(\d{2})$/.exec(raw);
  if (!match) return;
  const day = match[1] + '-' + match[2] + '-' + match[3];
  const timestamp = Date.parse(day + 'T' + match[4] + ':' + match[5] + ':' + match[6] + 'Z');
  if (!Number.isFinite(timestamp) || new Date(timestamp).toISOString().slice(0, 19) !==
    day + 'T' + match[4] + ':' + match[5] + ':' + match[6]) return;
  return day + 'T' + match[4] + ':' + match[5];
}

function readTiff(tiff: DataView): string | undefined {
  if (tiff.byteLength < 8) return;
  const order = tiff.getUint16(0);
  if (order !== 0x4949 && order !== 0x4d4d) return;
  const little = order === 0x4949;
  const short = (offset: number) => tiff.getUint16(offset, little);
  const long = (offset: number) => tiff.getUint32(offset, little);
  if (short(2) !== 42) return;

  function field(directory: number, tag: number): number | undefined {
    if (directory < 8 || directory > tiff.byteLength - 2) return;
    const count = short(directory);
    if (count * 12 > tiff.byteLength - directory - 2) return;
    for (let index = 0; index < count; index++) {
      const offset = directory + 2 + index * 12;
      if (short(offset) === tag) return offset;
    }
  }

  function date(entry?: number): string | undefined {
    if (entry === undefined || short(entry + 2) !== 2 || long(entry + 4) < 19) return;
    const offset = long(entry + 8);
    if (offset < 8 || offset + long(entry + 4) > tiff.byteLength) return;
    const raw = String.fromCharCode(...new Uint8Array(tiff.buffer, tiff.byteOffset + offset, 19));
    return exifDate(raw);
  }

  const primary = long(4);
  const pointer = field(primary, 0x8769);
  if (pointer !== undefined && short(pointer + 2) === 4 && long(pointer + 4) === 1) {
    const original = date(field(long(pointer + 8), 0x9003));
    if (original) return original;
  }
  return date(field(primary, 0x0132));
}

export function readTakenAt(buffer: ArrayBuffer): string | undefined {
  const jpeg = new DataView(buffer);
  if (jpeg.byteLength < 2 || jpeg.getUint16(0) !== 0xffd8) return;
  let offset = 2;
  while (offset + 1 < jpeg.byteLength && jpeg.getUint8(offset++) === 0xff) {
    const marker = jpeg.getUint8(offset++);
    if (marker === 0xff) { offset--; continue; }
    if (marker === 0xda || marker === 0xd9 || offset + 2 > jpeg.byteLength) return;
    const length = jpeg.getUint16(offset);
    if (length < 2 || offset + length > jpeg.byteLength) return;
    if (marker === 0xe1 && length >= 8 && jpeg.getUint32(offset + 2) === 0x45786966 &&
      jpeg.getUint16(offset + 6) === 0) {
      const takenAt = readTiff(new DataView(buffer, offset + 8, length - 8));
      if (takenAt) return takenAt;
    }
    offset += length;
  }
}
