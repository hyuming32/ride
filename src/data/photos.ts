import { Capacitor } from '@capacitor/core';
import { Camera, CameraResultType, CameraSource } from '@capacitor/camera';
import { Filesystem } from '@capacitor/filesystem';
import { newRow } from './repo';
import type { Photo } from './model';

export interface ImageData { blob: Blob; width: number; height: number }

export async function nativePhoto(source: 'camera' | 'gallery'): Promise<Blob> {
  const image = await Camera.getPhoto({
    source: source === 'camera' ? CameraSource.Camera : CameraSource.Photos,
    resultType: CameraResultType.Uri, quality: 90, width: 1600, height: 1600, saveToGallery: false,
  });
  if (image.webPath) return (await fetch(image.webPath)).blob();
  if (image.path) {
    const { data } = await Filesystem.readFile({ path: image.path });
    if (data instanceof Blob) return data;
    return (await fetch('data:image/jpeg;base64,' + data)).blob();
  }
  throw new Error('無法讀取照片');
}

export const isNative = Capacitor.isNativePlatform();

export async function compressPhoto(source: Blob): Promise<ImageData> {
  const url = URL.createObjectURL(source);
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    const ratio = Math.min(1, 1280 / Math.max(image.width, image.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(image.width * ratio));
    canvas.height = Math.max(1, Math.round(image.height * ratio));
    const context = canvas.getContext('2d');
    if (!context) throw new Error('無法處理照片');
    context.fillStyle = '#fff';
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise<Blob>((resolve, reject) => canvas.toBlob(result =>
      result ? resolve(result) : reject(new Error('無法壓縮照片')), 'image/jpeg', 0.78));
    return { blob, width: canvas.width, height: canvas.height };
  } finally {
    URL.revokeObjectURL(url);
  }
}

export function photoRow(vehicleId: string, blob: Blob, learning = false): Photo {
  const row = newRow(vehicleId);
  return { ...row, path: (learning ? 'learning/' : 'photos/') + row.createdAt.slice(0, 7) + '/' + row.id + '.jpg', blob };
}

export function asBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = reject;
    reader.onload = () => resolve(String(reader.result).split(',')[1]);
    reader.readAsDataURL(blob);
  });
}
