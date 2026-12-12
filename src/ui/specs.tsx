import { pressureKpa } from '../core/displayUnits';
import { useDisplayUnits } from './displayUnits';
import { useLocale as useUILanguage } from './locale';
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { KeyValue } from '../data/model';

const presets = ['機油規格', '雨刷尺寸', '電瓶型號', '胎壓建議值'];

type Draft = { index?: number; key: string; value: string };

function SpecDialog({ draft, onSave, onDelete, onClose }: {
  draft: Draft; onSave: (item: KeyValue) => void; onDelete?: () => void; onClose: () => void;
}) {
  const { t: trUI } = useUILanguage();
  const { measures: { pressure } } = useDisplayUnits();
  const [key, setKey] = useState(draft.key);
  const original = draft.key === '胎壓建議值' ? pressureKpa(draft.value) : undefined;
  const [value, setValue] = useState(original === undefined ? draft.value : String(Number(pressure.show(original).toFixed(2))));
  const [edited, setEdited] = useState(false);
  const isPressure = key.trim() === '胎壓建議值';
  const dialog = useRef<HTMLDialogElement>(null);
  const keyInput = useRef<HTMLInputElement>(null);
  const valueInput = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const panel = dialog.current;
    panel?.showModal();
    (draft.key ? valueInput : keyInput).current?.focus();
    return () => panel?.close();
  }, []);
  function save() {
    if (!key.trim()) { keyInput.current?.focus(); return; }
    const entered = value.trim();
    const numeric = /^[0-9]+(?:\.[0-9]+)?$/.test(entered);
    const kPa = isPressure && edited ? numeric ? pressure.store(Number(entered)) : pressureKpa(entered) : undefined;
    onSave({ key: key.trim(), value: isPressure && !edited ? draft.value : kPa !== undefined ? kPa + ' kPa' : entered });
    onClose();
  }
  return createPortal(
    <dialog ref={dialog} className="sign-keypad spec-dialog" aria-label={draft.index === undefined ? trUI("新增規格項目") : trUI("編輯規格項目")}
      onCancel={event => { event.preventDefault(); onClose(); }}
      onClick={event => { if (event.target === event.currentTarget) onClose(); }}>
      <div className="sign-keypad-panel" onKeyDown={event => {
        if (event.key === 'Enter' && event.target instanceof HTMLInputElement) { event.preventDefault(); save(); }
      }}>
        <strong>{draft.index === undefined ? trUI("新增規格項目") : trUI("編輯規格項目")}</strong>
        <label className="field">{trUI("項目名稱")}<input ref={keyInput} value={key} placeholder={trUI("例如：大燈燈泡")} onChange={event => setKey(event.target.value)} /></label>
        <label className="field">{isPressure ? trUI('胎壓建議值') + ' (' + pressure.unit + ')' : trUI('內容')}
          <input ref={valueInput} value={value} inputMode={isPressure ? 'decimal' : undefined}
            placeholder={isPressure ? '' : trUI('例如：OSRAM 12V H4 60/55W')}
            onChange={event => { setValue(event.target.value); setEdited(true); }} /></label>
        <div className="pair">
          <button type="button" onClick={onClose}>{trUI("取消")}</button>
          <button type="button" className="primary" disabled={!key.trim()} onClick={save}>{trUI("儲存")}</button>
        </div>
        {onDelete && <button type="button" className="spec-delete" onClick={() => { onDelete(); onClose(); }}>{trUI("刪除這個項目")}</button>}
      </div>
    </dialog>, document.body
  );
}

export function SpecList({ specs, onChange }: { specs: KeyValue[]; onChange: (next: KeyValue[]) => void }) {
  const { t: trUI } = useUILanguage();
  const { measures: { pressure } } = useDisplayUnits();
  const [draft, setDraft] = useState<Draft>();
  const used = new Set(specs.map(item => item.key));
  return <div className="field">
    <span>{trUI("自訂規格")}</span>
    {specs.length > 0 && <ul className="spec-list">
      {specs.map((item, index) => <li key={index}>
        <button type="button" aria-label={trUI("編輯") + item.key} onClick={() => setDraft({ index, ...item })}>
          <small>{item.key}</small><span>{item.key === '胎壓建議值' && pressureKpa(item.value) !== undefined ? Number(pressure.show(pressureKpa(item.value)!).toFixed(2)) + ' ' + pressure.unit : item.value || trUI("（未填）")}</span><b aria-hidden="true">›</b>
        </button>
      </li>)}
    </ul>}
    <div className="wrap">
      {presets.filter(key => !used.has(key)).map(key =>
        <button key={key} type="button" onClick={() => setDraft({ key, value: '' })}>＋ {trUI(key)}</button>)}
      <button type="button" className="spec-custom" onClick={() => setDraft({ key: '', value: '' })}>{trUI("＋ 自訂")}</button>
    </div>
    {draft && <SpecDialog draft={draft} onClose={() => setDraft(undefined)}
      onSave={item => onChange(draft.index === undefined ? [...specs, item] : specs.map((old, index) => index === draft.index ? item : old))}
      onDelete={draft.index === undefined ? undefined : () => onChange(specs.filter((_, index) => index !== draft.index))} />}
  </div>;
}
