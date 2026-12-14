import { Capacitor } from '@capacitor/core';
import { Camera, CameraResultType, CameraSource, type GalleryPhoto, type Photo as CameraPhoto } from '@capacitor/camera';
import { Filesystem } from '@capacitor/filesystem';
import { localInput, taipei } from '../core/time';
import { exifDate, readTakenAt } from './exif';
import { newRow } from './repo';
import type { Photo } from './model';

export interface ImageData { blob: Blob; width: number; height: number; takenAt?: string }

export async function nativePhoto(source: 'camera' | 'gallery'): Promise<{ blob: Blob; takenAt?: string }> {
  const image = await Camera.getPhoto({
    source: source === 'camera' ? CameraSource.Camera : CameraSource.Photos,
    resultType: CameraResultType.Uri, saveToGallery: false,
    ...(source === 'camera' ? { quality: 90, width: 1600, height: 1600 } : { quality: 100 }),
  });
  return readNativePhoto(image);
}

export async function nativeGallery() {
  const { photos } = await Camera.pickImages({ quality: 100 });
  return photos.map(image => () => readNativePhoto(image));
}

async function readNativePhoto(image: CameraPhoto | GalleryPhoto): Promise<{ blob: Blob; takenAt?: string }> {
  const metadata = image.exif;
  const takenAt = exifDate(metadata?.DateTimeOriginal ?? metadata?.['{Exif}']?.DateTimeOriginal) ??
    exifDate(metadata?.DateTime ?? metadata?.['{TIFF}']?.DateTime);
  if (image.webPath) return { blob: await (await fetch(image.webPath)).blob(), takenAt };
  if (image.path) {
    const { data } = await Filesystem.readFile({ path: image.path });
    const blob = data instanceof Blob ? data : await (await fetch('data:image/jpeg;base64,' + data)).blob();
    return { blob, takenAt };
  }
  throw new Error('無法讀取照片');
}

export const isNative = Capacitor.isNativePlatform();

export async function compressPhoto(source: Blob, camera = false, nativeTakenAt?: string): Promise<ImageData> {
  const takenAt = camera ? localInput() : readTakenAt(await source.arrayBuffer()) ?? nativeTakenAt ??
    (typeof File !== 'undefined' && source instanceof File && Number.isFinite(source.lastModified)
      ? taipei(new Date(source.lastModified)).slice(0, 16) : undefined);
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
    return { blob, width: canvas.width, height: canvas.height, takenAt };
  } finally {
    URL.revokeObjectURL(url);
  }
}

export function photoRow(vehicleId: string, blob: Blob, learning = false): Photo {
  const row = newRow(vehicleId);
  return { ...row, path: (learning ? 'learning/' : 'photos/') + row.createdAt.slice(0, 7) + '/' + row.id + '.jpg', blob };
}

export function recordPhotoPaths(record?: { photoPath?: string; photoPaths?: string[] }) {
  return record?.photoPaths ?? (record?.photoPath ? [record.photoPath] : []);
}

export function asBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = reject;
    reader.onload = () => resolve(String(reader.result).split(',')[1]);
    reader.readAsDataURL(blob);
  });
}
