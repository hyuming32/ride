import { isNative, asBase64 } from '../data/photos';
import type { OcrBlock } from '../data/model';

export interface OcrResult { engine: string; text: string; blocks: OcrBlock[] }
export interface OcrEngine { recognize(blob: Blob): Promise<OcrResult> }

function withDeadline<T>(operation: Promise<T>, ms: number): Promise<T> {
  return new Promise((resolve, reject) => {
    const timeout = setTimeout(() => reject(new Error('辨識逾時')), ms);
    operation.then(resolve, reject).finally(() => clearTimeout(timeout));
  });
}

const web: OcrEngine = {
  async recognize(blob) {
    const { createWorker } = await import('tesseract.js');
    let expired = false;
    const worker = await withDeadline(createWorker('chi_tra+eng', 1, {
      errorHandler: () => { /* 呼叫端可直接轉為手動輸入 */ },
    }).then(async instance => {
      if (expired) {
        await instance.terminate();
        throw new Error('辨識逾時');
      }
      return instance;
    }), 25_000).catch((error: unknown) => { expired = true; throw error; });
    try {
      const { data } = await withDeadline(worker.recognize(blob, {}, { blocks: true }), 20_000);
      return {
        engine: 'tesseract', text: data.text,
        blocks: (data.blocks ?? []).map(({ text, bbox, confidence }) => ({
          text, confidence, box: { x: bbox.x0, y: bbox.y0, width: bbox.x1 - bbox.x0, height: bbox.y1 - bbox.y0 },
        })),
      };
    } finally { void worker.terminate(); }
  },
};

const native: OcrEngine = {
  async recognize(blob) {
    const { CapacitorPluginMlKitTextRecognition } = await import('@pantrist/capacitor-plugin-ml-kit-text-recognition');
    const result = await CapacitorPluginMlKitTextRecognition.detectText({ base64Image: await asBase64(blob) });
    return {
      engine: 'ml_kit', text: result.text,
      blocks: result.blocks.map(({ text, boundingBox: box }) => ({
        text, box: box ? { x: box.left, y: box.top, width: box.right - box.left, height: box.bottom - box.top } : undefined,
      })),
    };
  },
};

export const ocr: OcrEngine = {
  async recognize(blob) {
    if (isNative) {
      try {
        const result = await withDeadline(native.recognize(blob), 12_000);
        if (result.text.trim()) return result;
      } catch { /* 回退至網頁辨識 */ }
    }
    return web.recognize(blob);
  },
};
