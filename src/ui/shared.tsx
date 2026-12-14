import { useLocale as useUILanguage } from './locale';
import { currentStyle, glyphFor, Glyph } from './homeIcon';
import { useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { useLocale } from './locale';
import { compressPhoto, isNative, nativeGallery, nativePhoto, type ImageData } from '../data/photos';

export const money = (amount: number) => 'NT$ ' + amount.toLocaleString('zh-TW', { maximumFractionDigits: 2 });
export const num = (value: number | undefined, digits = 1) => value === undefined ? '—' : value.toLocaleString('zh-TW', { maximumFractionDigits: digits });
export const showAt = (at: string) => at.slice(0, 16).replace('T', ' ');
export const vehicleTypes = { car: '汽車', moto: '機車' } as const;
export const powers = { gas: '油車', ev: '電動車', phev: '插電油電' } as const;
export const fuels = { '92': '92 無鉛', '95': '95 無鉛', '98': '98 無鉛', diesel: '柴油', other: '其他' };
export const value = (data: FormData, name: string) => String(data.get(name) ?? '').trim();
export const number = (data: FormData, name: string) => value(data, name) === '' ? undefined : Number(value(data, name));
export function pairs(text: string) {
  return text.split('\n').flatMap(line => {
    const [key, ...rest] = line.split('=');
    return key.trim() ? [{ key: key.trim(), value: rest.join('=').trim() }] : [];
  });
}
export const unpairs = (list?: { key: string; value: string }[]) => list?.map(item => item.key + '=' + item.value).join('\n') ?? '';

export function Header({ title, sub, back, action }: { title: string; sub?: string; back?: string; action?: ReactNode }) {
  const { t } = useLocale();
  const location = useLocation();
  const route = location.pathname.replace(/^\/v\/[^/]+\//, '');
  const id = glyphFor(route + location.search) || (route === '/vehicles' || route === '/vehicles/new' ? 'vehicle' : undefined);
  return <header data-look={currentStyle()}>
    {(back || action) && <div className="top">{back ? <Link to={back}>‹ {t(back === '/vehicles' ? '切換車輛' : '返回')}</Link> : <span />}{action}</div>}
    <h1>{id && <Glyph id={id}/>}{title}</h1>{sub && <p>{sub}</p>}
  </header>;
}
export function Page({ title, back, children, sub, action, layout }: { title: string; back?: string; children: ReactNode; sub?: string; action?: ReactNode; layout?: string }) {
  const { t } = useLocale();
  return <><Header title={t(title)} back={back} sub={sub} action={action} /><main data-look={currentStyle()} className={layout}>{children}</main></>;
}
export function SaveNotice() {
  const { t: trUI } = useUILanguage();
  const location = useLocation();
  const navigate = useNavigate();
  const [notice, setNotice] = useState<string>();
  useEffect(() => {
    if (typeof location.state?.notice !== 'string') return;
    setNotice(location.state.notice);
    navigate(location.pathname + location.search, { replace: true, state: null });
  }, [location, navigate]);
  return notice ? <div className="photo-advice warning between" role="status">{notice}
    <button type="button" aria-label={trUI("關閉儲存提示")} onClick={() => setNotice(undefined)}>×</button>
  </div> : null;
}
export function Card({ children, className = '' }: { children: ReactNode; className?: string }) {
  return <section className={'card ' + className}>{children}</section>;
}
export function Field({ label, children }: { label: string; children: ReactNode }) {
  const { t } = useLocale();
  return <label className="field"><span>{t(label)}</span>{children}</label>;
}

export function Text({ label, name, initial, required, type = 'text', max }: {
  label: string; name: string; initial?: string | number; required?: boolean; type?: string; max?: number;
}) {
  return <Field label={label}><input name={name} type={type} defaultValue={initial} required={required}
    min={type === 'number' ? 0 : undefined} max={max} step={type === 'number' ? 'any' : undefined} /></Field>;
}

export function Select<T extends string>({ label, name, options, initial, current, onChange }: {
  label: string; name: string; options: Record<T, string>; initial?: T; current?: T; onChange?: (key: T) => void;
}) {
  const { t } = useLocale();
  return <Field label={label}><select name={name} defaultValue={initial} value={current}
    onChange={onChange ? event => onChange(event.target.value as T) : undefined}>
    {(Object.keys(options) as T[]).map(key => <option key={key} value={key}>{t(options[key])}</option>)}
  </select></Field>;
}
export function Toggle({ label, name, checked, onChange }: {
  label: string; name?: string; checked?: boolean; onChange?: (checked: boolean) => void;
}) {
  const { t } = useLocale();
  return <label className="toggle"><input type="checkbox" name={name} checked={onChange ? checked : undefined}
    defaultChecked={onChange ? undefined : checked} onChange={onChange ? event => onChange(event.target.checked) : undefined} />{t(label)}</label>;
}
export function Segments<T extends string>({ options, current, change }: { options: Record<T, string>; current: T; change: (key: T) => void }) {
  const { t } = useLocale();
  return <div className="segments">{(Object.keys(options) as T[]).map(key =>
    <button type="button" className={current === key ? 'selected' : ''} aria-pressed={current === key} key={key} onClick={() => change(key)}>{t(options[key])}</button>,
  )}</div>;
}
export function Form({ save, children, label = '儲存', disabled = false }: { save: (data: FormData) => Promise<void>; children?: ReactNode; label?: string; disabled?: boolean }) {
  const { t: trUI } = useUILanguage();
  const { t } = useLocale();
  const [status, setStatus] = useState('');
  const [busy, setBusy] = useState(false);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || disabled) return;
    setBusy(true);
    setStatus('');
    try { await save(new FormData(event.currentTarget)); }
    catch (error) { setStatus(error instanceof Error ? error.message : trUI("儲存失敗，請重試")); }
    finally { setBusy(false); }
  }
  return <form onSubmit={submit} className="stack">{children}
    {status && <p className="warning" role="alert">{t(status)}</p>}
    <button className="primary" disabled={busy || disabled}>{t(busy ? '儲存中…' : label)}</button>
  </form>;
}
export function useObjectUrl(blob?: Blob) {
  const [url, setUrl] = useState('');
  useEffect(() => {
    if (!blob) { setUrl(''); return; }
    const next = URL.createObjectURL(blob);
    setUrl(next);
    return () => URL.revokeObjectURL(next);
  }, [blob]);
  return url;
}

export function StoredImage({ blob, alt }: { blob?: Blob; alt: string }) {
  const url = useObjectUrl(blob);
  return url ? <img className="photo-preview" src={url} alt={alt} /> : null;
}

type PhotoLoad = () => Promise<{ blob: Blob; takenAt?: string }>;
type PhotoPickProps = {
  blob?: Blob; compact?: boolean; disabled?: boolean; onBusyChange?: (busy: boolean) => void;
} & ({ onPick: (image: ImageData) => void; onPickMany?: never } |
  { onPickMany: (images: ImageData[], failed: boolean) => void; onPick?: never });

export function PhotoPick({ onPick, onPickMany, blob, compact = false, disabled, onBusyChange }: PhotoPickProps) {
  const { t } = useLocale();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const preview = useObjectUrl(blob);
  async function pick(loadPhotos: () => Promise<PhotoLoad[]>, camera: boolean) {
    setBusy(true);
    onBusyChange?.(true);
    setError('');
    try {
      const images: ImageData[] = [];
      let failed = false;
      for (const load of await loadPhotos()) {
        try {
          const { blob, takenAt } = await load();
          images.push(await compressPhoto(blob, camera, takenAt));
        } catch { failed = true; }
      }
      if (failed) setError(images.length ? '部分照片未載入，可重新選擇。' : '照片未載入，可重試或繼續手動輸入。');
      if (images.length) {
        if (onPickMany) onPickMany(images, failed);
        else onPick(images[0]);
      }
    }
    catch { setError('照片未載入，可重試或繼續手動輸入。'); }
    finally {
      setBusy(false);
      onBusyChange?.(false);
    }
  }
  return <div className="photo-pick">
    {preview && <img className="photo-preview" src={preview} alt={t('已選照片')} />}
    <div className="pair">
      {(['camera', 'gallery'] as const).map(source => {
        const multiple = Boolean(onPickMany) && source === 'gallery';
        const label = source === 'camera' ? (blob ? '重拍照片' : '拍照') : multiple ? '從相簿選擇（可多選）' : '從相簿選擇';
        return isNative ? <button type="button" key={source} disabled={busy || disabled}
          onClick={() => void pick(multiple ? nativeGallery : async () => [() => nativePhoto(source)], source === 'camera')}>{t(label)}</button>
          : <label key={source} className="upload button">{t(label)}<input type="file" accept="image/*"
            multiple={multiple} capture={source === 'camera' ? 'environment' : undefined} disabled={busy || disabled}
            onChange={event => {
              const files = Array.from(event.currentTarget.files ?? []);
              event.currentTarget.value = '';
              if (files.length) void pick(async () => files.map(file => async () => ({ blob: file })), source === 'camera');
            }} /></label>;
      })}
    </div>
    {busy && onPickMany && <small role="status">{t('讀取照片中…')}</small>}
    {!compact && <small>{t('照片會在裝置上縮小並移除 EXIF。')}</small>}
    {error && <small role="alert">{t(error)}</small>}
  </div>;
}

const glyphs = {
  settings: 'M10 3h4l1 3 2 1 3-1 2 4-2 2v2l2 2-2 4-3-1-2 1-1 3h-4l-1-3-2-1-3 1-2-4 2-2v-2l-2-2 2-4 3 1 2-1zM15 13a3 3 0 1 1-6 0 3 3 0 0 1 6 0z',
  camera: 'M3 6h4l2-3h6l2 3h4v14H3zM16 13a4 4 0 1 1-8 0 4 4 0 0 1 8 0z',
  energy: 'M4 21V5a2 2 0 0 1 2-2h7a2 2 0 0 1 2 2v16M3 21h13M6 8h7m2 3h2a2 2 0 0 1 2 2v4a1.5 1.5 0 0 0 3 0V9l-3-3',
  charge: 'm13 2-8 12h6l-1 8 9-12h-6z',
  maintenance: 'M14.7 6.3a4 4 0 0 0-5.4 5.4L3 18l3 3 6.3-6.4a4 4 0 0 0 5.4-5.4l-2.5 2.5-2.4-.6-.6-2.4z',
  dues: 'm12 3 8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6zM9 12l2 2 4-4',
  cost: 'M12 3a9 9 0 1 0 0 18 9 9 0 1 0 0-18m3 6c-1-2-6-2-6 1s6 1 6 4-5 3-6 1m3-9v12',
  calendar: 'M3 5h18v16H3zM3 10h18M8 3v4m8-4v4',
  car: 'm3 12 3-6h12l3 6v6h-3v-2H6v2H3zM3 12h18m-15 2h1m10 0h1',
} as const;
export function Icon({ name }: { name: keyof typeof glyphs }) {
  return <svg className="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={glyphs[name]} /></svg>;
}
