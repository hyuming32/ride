import { useLocale as useUILanguage } from './locale';
import { useEffect, useId, useRef, useState, type PointerEvent } from 'react';

export function stepValue(value: number, delta: number, precision: number, min: number, max: number) {
  const scale = 10 ** precision;
  const stepped = (Math.round(value * scale) + Math.round(delta * scale)) / scale;
  return Math.min(max, Math.max(min, stepped));
}

export function pushDigit(digits: string, key: string, maxDigits: number) {
  if (key === '⌫') return digits.slice(0, -1);
  return /^[0-9]$/.test(key) && digits.length < maxDigits ? digits + key : digits;
}

export function digitsValue(digits: string, precision: number) {
  return Number(digits) / 10 ** precision;
}

import { createPortal } from 'react-dom';

type Part = 'whole' | 'fraction';
const dragStep = 12;
const keypadKeys = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '⌫', '0'];

export function SignNumber({ label, name, value, precision, min, max, filled, onChange }: {
  label: string; name: string; value: number; precision: number; min: number; max: number;
  filled?: boolean; onChange: (value: number) => void;
}) {
  const { t: trUI } = useUILanguage();
  const id = useId();
  const [padOpen, setPadOpen] = useState(false);
  const part = useRef<Part>('fraction');
  const drag = useRef<{ id: number; x: number; startY: number; y: number; value: number; moved: boolean }>();
  const [whole, fraction] = value.toFixed(precision).split('.');
  const step = (current: number, count: number) =>
    stepValue(current, count * (part.current === 'whole' ? 1 : 10 ** -precision), precision, min, max);

  function startDrag(event: PointerEvent<HTMLDivElement>) {
    if (!event.isPrimary || event.button !== 0 || !(event.target instanceof Element) ||
      event.target.closest('button')) return;
    part.current = event.target.closest('[data-part="whole"]') ? 'whole' : 'fraction';
    drag.current = {
      id: event.pointerId, x: event.clientX, startY: event.clientY,
      y: event.clientY, value, moved: false,
    };
    event.currentTarget.setPointerCapture(event.pointerId);
  }

  function updateMovement(event: PointerEvent<HTMLDivElement>) {
    const current = drag.current;
    if (current?.id !== event.pointerId) return;
    current.moved ||= Math.hypot(event.clientX - current.x, event.clientY - current.startY) > 6;
    return current;
  }

  function moveDrag(event: PointerEvent<HTMLDivElement>) {
    const current = updateMovement(event);
    if (!current) return;
    const count = Math.trunc((current.y - event.clientY) / dragStep);
    if (!count) return;
    current.y -= count * dragStep;
    current.value = step(current.value, count);
    onChange(current.value);
  }

  function endDrag(event: PointerEvent<HTMLDivElement>) {
    const current = updateMovement(event);
    if (!current) return;
    drag.current = undefined;
    if (!current.moved) setPadOpen(true);
  }

  function cancelDrag(event: PointerEvent<HTMLDivElement>) {
    if (drag.current?.id === event.pointerId) drag.current = undefined;
  }

  function digit(text: string, nextPart: Part) {
    return <span className="sign-digit" data-part={nextPart} role="spinbutton" tabIndex={0}
      aria-label={label + (nextPart === 'whole' ? '整數' : '小數')}
      aria-valuemin={min} aria-valuemax={max} aria-valuenow={value}
      onKeyDown={event => {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault();
          setPadOpen(true);
        } else if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
          event.preventDefault();
          part.current = nextPart;
          onChange(step(value, event.key === 'ArrowUp' ? 1 : -1));
        }
      }}>{text}</span>;
  }

  return <>
    <div className={'sign-led' + (filled ? ' sign-led-filled' : '')}
      role="group" aria-label={label} aria-describedby={filled ? id : undefined}
      onPointerDown={startDrag} onPointerMove={moveDrag} onPointerUp={endDrag}
      onLostPointerCapture={cancelDrag} onPointerCancel={cancelDrag}>
      <input type="hidden" name={name} value={value} />
      {filled && <span id={id} className="sign-sr-only">{trUI("辨識，請確認")}</span>}
      <div className="sign-number">{digit(whole, 'whole')}{digit('.' + fraction, 'fraction')}</div>
      <div className="sign-arrows">
        <button type="button" aria-label={trUI("增加") + label} onClick={() => onChange(step(value, 1))}>▲</button>
        <button type="button" aria-label={trUI("減少") + label} onClick={() => onChange(step(value, -1))}>▼</button>
      </div>
    </div>
    {padOpen && <NumberPad label={name === 'unitPrice' ? '單據單價（元/公升）' : label}
      precision={precision} maxDigits={precision + 2} tone={name === 'liters' ? 'green' : 'red'}
      onClose={() => setPadOpen(false)} onChange={next => onChange(stepValue(next, 0, precision, min, max))} />}
  </>;
}

function NumberPad({ label, hint = '直接按數字，小數點自動補', precision, maxDigits, tone, onChange, onClose, onClear }: {
  label: string; hint?: string; precision: number; maxDigits: number; tone: 'red' | 'green' | 'amber';
  onChange: (value: number) => void; onClose: () => void; onClear?: () => void;
}) {
  const { t: trUI } = useUILanguage();
  const [draft, setDraft] = useState('');
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const panel = dialog.current;
    panel?.showModal();
    return () => panel?.close();
  }, []);

  return createPortal(
    <dialog ref={dialog} className="sign-keypad" aria-label={label}
      onCancel={event => { event.preventDefault(); onClose(); }}
      onClick={event => { if (event.target === event.currentTarget) onClose(); }}>
      <div className="sign-keypad-panel">
        <div className="sign-keypad-heading">
          <strong>{trUI(label)}</strong><small>{trUI(hint)}</small>
        </div>
        <output className="sign-keypad-preview" data-tone={tone} aria-label={trUI("輸入預覽")}>
          {digitsValue(draft, precision).toFixed(precision)}
        </output>
        <div className="sign-keypad-keys">
          {keypadKeys.map(key => <button key={key} type="button" aria-label={key === '⌫' ? trUI("刪除最後一位") : undefined}
            onClick={() => setDraft(current => pushDigit(current, key, maxDigits))}>{key}</button>)}
          <button type="button" className="sign-keypad-confirm" onClick={() => {
            if (draft) onChange(digitsValue(draft, precision));
            onClose();
          }}>{trUI("確定")}</button>
        </div>
        {onClear && <button className="number-pad-clear" type="button" onClick={() => {
          onClear();
          onClose();
        }}>{trUI("清除欄位")}</button>}
      </div>
    </dialog>, document.body
  );
}

export function NumberPadField({ label, hint, name, value, placeholder, precision = 0, maxDigits = 7, filled, onChange }: {
  label: string; hint: string; name: string; value: string; placeholder: string; precision?: number;
  maxDigits?: number; filled?: boolean; onChange: (value: string) => void;
}) {
  const { t: trUI } = useUILanguage();
  const [open, setOpen] = useState(false);
  const id = useId();
  return <>
    <button type="button" className={'number-pad-field' + (filled ? ' ocr-filled' : '')}
      aria-haspopup="dialog" aria-describedby={filled ? id : undefined} onClick={() => setOpen(true)}>
      {value === '' ? <span className="number-pad-placeholder">{placeholder}</span> :
        Number(value).toLocaleString('zh-TW', { minimumFractionDigits: precision, maximumFractionDigits: Math.max(precision, 2) })}
    </button>
    <input type="hidden" name={name} value={value} />
    {filled && <small id={id}>{trUI("辨識，請確認")}</small>}
    {open && <NumberPad label={label} hint={hint} precision={precision} maxDigits={maxDigits} tone="amber"
      onClose={() => setOpen(false)} onChange={next => onChange(String(next))}
      onClear={value !== '' ? () => onChange('') : undefined} />}
  </>;
}
