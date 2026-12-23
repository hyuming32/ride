import { archiveCsv, exportZip, files, importZip, vehicleBundle } from '../data/exchange';
import type { Repository } from '../data/repo';
import type { Vehicle } from '../data/model';
import { googleClientId } from './sheets';

const SCOPE = 'https://www.googleapis.com/auth/drive.file';
const API = 'https://www.googleapis.com/drive/v3/files';
const UPLOAD = 'https://www.googleapis.com/upload/drive/v3/files';
const FOLDER = 'application/vnd.google-apps.folder';
const SHEET = 'application/vnd.google-apps.spreadsheet';
const ROOT = 'RideWell';

/** 試算表檔名：每類紀錄一份，放在車輛資料夾裡 */
export const sheetTitles: Record<keyof typeof files, string> = {
  vehicles: '車輛資料', energy_logs: '能源補給', services: '保養維修', adv_checks: '進階保養',
  notes: '車況筆記', dues: '驗車稅金保險', expenses: '其他支出', settings: '設定', photos: '照片索引', reminders: '自訂提醒',
};

interface TokenResponse { access_token?: string; expires_in?: number; error?: string }
interface TokenClient { requestAccessToken(options?: { prompt?: string }): void }
interface GoogleOAuth {
  accounts: { oauth2: {
    initTokenClient(config: { client_id: string; scope: string; callback: (r: TokenResponse) => void; error_callback?: (e: { type: string }) => void }): TokenClient;
    revoke(token: string, done?: () => void): void;
  } };
}
declare global { interface Window { google?: GoogleOAuth } }

let token: { value: string; expires: number } | undefined;
let gis: Promise<GoogleOAuth> | undefined;

export const driveAvailable = () => !!googleClientId;
export const driveSignedIn = () => !!token && token.expires > Date.now();

/** 先載入 Google 登入元件，讓按下按鈕時能立刻開出登入視窗（避免被瀏覽器擋彈出視窗） */
export const preloadDrive = () => { if (googleClientId) void loadGis().catch(() => undefined); };

function loadGis(): Promise<GoogleOAuth> {
  return gis ??= new Promise((resolve, reject) => {
    if (window.google?.accounts?.oauth2) return resolve(window.google);
    const script = document.createElement('script');
    script.src = 'https://accounts.google.com/gsi/client';
    script.async = true;
    script.onload = () => window.google ? resolve(window.google) : reject(new Error('Google 登入元件載入失敗'));
    script.onerror = () => { gis = undefined; reject(new Error('無法連線到 Google，請確認網路')); };
    document.head.appendChild(script);
  });
}

export async function signIn(prompt = ''): Promise<string> {
  if (driveSignedIn()) return token!.value;
  if (!googleClientId) throw new Error('尚未設定 Google 用戶端 ID');
  const google = await loadGis();
  return new Promise((resolve, reject) => {
    // 登入視窗被擋、被關掉卻沒有回應時，最多等 60 秒就結束，避免畫面一直停在處理中
    const timer = window.setTimeout(() => reject(new Error('Google 登入逾時，請再按一次（若沒有跳出視窗，請允許此網站開啟彈出視窗）')), 60000);
    const done = <T,>(fn: (v: T) => void) => (v: T) => { window.clearTimeout(timer); fn(v); };
    resolve = done(resolve);
    reject = done(reject);
    const client = google.accounts.oauth2.initTokenClient({
      client_id: googleClientId, scope: SCOPE,
      callback: r => {
        if (!r.access_token) return reject(new Error('Google 授權失敗：' + (r.error ?? '未知原因')));
        token = { value: r.access_token, expires: Date.now() + ((r.expires_in ?? 3600) - 60) * 1000 };
        resolve(r.access_token);
      },
      error_callback: e => reject(new Error(e.type === 'popup_closed' ? '已取消 Google 登入' : 'Google 登入失敗')),
    });
    client.requestAccessToken({ prompt });
  });
}

export async function signOut() {
  if (!token) return;
  const value = token.value;
  token = undefined;
  const google = await loadGis().catch(() => undefined);
  google?.accounts.oauth2.revoke(value);
}

export const folderUrl = (id: string) => 'https://drive.google.com/drive/folders/' + id;

const lastKey = (vehicleId: string) => 'ridewell.lastBackup.' + vehicleId;
const exportKey = (vehicleId: string) => 'ridewell.lastExport.' + vehicleId;
export function lastBackup(vehicleId: string): { at: string; folderId: string } | undefined {
  try { return JSON.parse(localStorage.getItem(lastKey(vehicleId)) ?? 'null') ?? undefined; } catch { return undefined; }
}
export function rememberBackup(vehicleId: string, folderId: string) {
  const value = { at: new Date().toISOString(), folderId };
  try { localStorage.setItem(lastKey(vehicleId), JSON.stringify(value)); } catch { /* 無法儲存時略過 */ }
  return value;
}
/** 記錄本機匯出 ZIP 備份的時間 */
export function rememberLocalExport(vehicleId: string): string {
  const at = new Date().toISOString();
  try { localStorage.setItem(exportKey(vehicleId), at); } catch { /* 無法儲存時略過 */ }
  return at;
}
function lastLocalExport(vehicleId: string): string | undefined {
  try { return localStorage.getItem(exportKey(vehicleId)) || undefined; } catch { return undefined; }
}
/** 取得雲端備份與本機匯出兩者中較新的 ISO 時間字串 */
export function lastSafeCopy(vehicleId: string): string | undefined {
  const candidates = [lastBackup(vehicleId)?.at, lastLocalExport(vehicleId)]
    .filter((at): at is string => !!at && !Number.isNaN(Date.parse(at)));
  if (!candidates.length) return undefined;
  return candidates.sort((a, b) => Date.parse(b) - Date.parse(a))[0];
}

async function call(url: string, init: RequestInit = {}): Promise<Response> {
  const access = await signIn();
  const response = await fetch(url, { ...init, headers: { ...init.headers, Authorization: 'Bearer ' + access } });
  if (response.status === 401) token = undefined;
  if (!response.ok) throw new Error('Google 雲端硬碟錯誤（' + response.status + '）');
  return response;
}

const quote = (s: string) => "'" + s.replace(/\\/g, '\\\\').replace(/'/g, "\\'") + "'";

async function find(name: string, parent?: string, mimeType?: string): Promise<string | undefined> {
  const q = ['name = ' + quote(name), 'trashed = false', parent ? quote(parent) + ' in parents' : '', mimeType ? 'mimeType = ' + quote(mimeType) : '']
    .filter(Boolean).join(' and ');
  const r = await call(API + '?' + new URLSearchParams({ q, fields: 'files(id,modifiedTime)', orderBy: 'modifiedTime desc', pageSize: '1' }));
  return (await r.json()).files?.[0]?.id;
}

async function folder(name: string, parent?: string): Promise<string> {
  const found = await find(name, parent, FOLDER);
  if (found) return found;
  const r = await call(API + '?fields=id', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name, mimeType: FOLDER, parents: parent ? [parent] : undefined }),
  });
  return (await r.json()).id;
}

/** 有同名檔就更新內容，沒有就新建；convertTo 指定時會轉成 Google 文件格式（例如試算表） */
async function put(parent: string, name: string, body: Blob, convertTo?: string) {
  const existing = await find(name, parent, convertTo);
  if (existing) {
    await call(UPLOAD + '/' + existing + '?uploadType=media', { method: 'PATCH', headers: { 'Content-Type': body.type }, body });
    return existing;
  }
  const form = new FormData();
  form.append('metadata', new Blob([JSON.stringify({ name, parents: [parent], mimeType: convertTo })], { type: 'application/json' }));
  form.append('file', body);
  const r = await call(UPLOAD + '?uploadType=multipart&fields=id', { method: 'POST', body: form });
  return (await r.json()).id as string;
}

export const vehicleFolderName = (v: Pick<Vehicle, 'id' | 'name' | 'plate'>) =>
  [v.name || '車輛', v.plate].filter(Boolean).join(' ') + ' · ' + v.id.slice(-6);

/** 備份一台車：RideWell/<車輛>/ 內放完整備份 ZIP（還原用）與每類紀錄一份 Google 試算表（閱讀用） */
export async function backupVehicle(repo: Repository, vehicle: Vehicle, progress?: (text: string) => void) {
  const root = await folder(ROOT);
  const dir = await folder(vehicleFolderName(vehicle), root);
  const tables = (Object.keys(files) as (keyof typeof files)[]).filter(name => name !== 'settings' && name !== 'photos');
  const total = tables.length + 1;
  progress?.('上傳備份檔（1/' + total + '）…');
  const zip = await exportZip(repo, vehicle.id, { cloud: true });
  await put(dir, 'ridewell-backup.zip', new Blob([Uint8Array.from(zip).buffer], { type: 'application/zip' }));
  const data = await vehicleBundle(repo, vehicle.id);
  for (const [index, name] of tables.entries()) {
    progress?.('更新試算表：' + sheetTitles[name] + '（' + (index + 2) + '/' + total + '）…');
    await put(dir, sheetTitles[name], new Blob([archiveCsv(name, data)], { type: 'text/csv' }), SHEET);
  }
  return dir;
}

/** 從雲端硬碟還原：讀取 RideWell 資料夾下每台車的 ridewell-backup.zip 並合併（較新的紀錄勝出） */
export async function restoreAll(repo: Repository) {
  const root = await find(ROOT, undefined, FOLDER);
  if (!root) throw new Error('雲端硬碟裡還沒有 RideWell 備份');
  const r = await call(API + '?' + new URLSearchParams({
    q: quote(root) + ' in parents and mimeType = ' + quote(FOLDER) + ' and trashed = false', fields: 'files(id)', pageSize: '100',
  }));
  let count = 0;
  for (const { id } of (await r.json()).files ?? []) {
    const zip = await find('ridewell-backup.zip', id);
    if (!zip) continue;
    const blob = await (await call(API + '/' + zip + '?alt=media')).blob();
    count += await importZip(repo, blob);
  }
  if (!count) throw new Error('雲端硬碟裡還沒有 RideWell 備份');
  return count;
}
