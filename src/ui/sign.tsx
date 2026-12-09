import { useId, useRef, useState, type PointerEvent } from 'react';

export function stepValue(value: number, delta: number, precision: number, min: number, max: number) {
  const scale = 10 ** precision;
  const stepped = (Math.round(value * scale) + Math.round(delta * scale)) / scale;
  return Math.min(max, Math.max(min, stepped));
}

type Part = 'whole' | 'fraction';
const dragStep = 12;
const doubleTapMs = 350;

export function SignNumber({ label, name, value, precision, min, max, filled, onChange }: {
  label: string; name: string; value: number; precision: number; min: number; max: number;
  filled?: boolean; onChange: (value: number) => void;
}) {
  const id = useId();
  const [draft, setDraft] = useState<string>();
  const part = useRef<Part>('fraction');
  const drag = useRef<{ id: number; y: number; value: number }>();
  const moved = useRef(false);
  const lastTap = useRef<number>();
  const display = value.toFixed(precision);
  const [whole, fraction] = display.split('.');
  const typed = draft?.trim().replace(',', '.');
  const typedValue = typed && /^-?(?:\d+(?:\.\d*)?|\.\d+)$/.test(typed) && Number.isFinite(Number(typed))
    ? stepValue(Number(typed), 0, precision, min, max) : undefined;
  const step = (current: number, count: number) =>
    stepValue(current, count * (part.current === 'whole' ? 1 : 10 ** -precision), precision, min, max);

  function startDrag(event: PointerEvent<HTMLSpanElement>, nextPart: Part) {
    if (!event.isPrimary || event.button !== 0) return;
    part.current = nextPart;
    moved.current = false;
    drag.current = { id: event.pointerId, y: event.clientY, value };
    event.currentTarget.setPointerCapture(event.pointerId);
  }

  function moveDrag(event: PointerEvent<HTMLSpanElement>) {
    const current = drag.current;
    if (!current || current.id !== event.pointerId) return;
    const distance = current.y - event.clientY;
    if (Math.abs(distance) > 6) {
      moved.current = true;
      lastTap.current = undefined;
    }
    const count = Math.trunc(distance / dragStep);
    if (!count) return;
    current.y -= count * dragStep;
    current.value = step(current.value, count);
    onChange(current.value);
  }

  function digit(text: string, nextPart: Part) {
    return <span className="sign-digit" role="spinbutton" tabIndex={0}
      aria-label={label + (nextPart === 'whole' ? '整數' : '小數')}
      aria-valuemin={min} aria-valuemax={max} aria-valuenow={value}
      onPointerDown={event => startDrag(event, nextPart)} onPointerMove={moveDrag}
      onLostPointerCapture={() => { drag.current = undefined; }}
      onPointerCancel={() => { moved.current = true; lastTap.current = undefined; }}
      onKeyDown={event => {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault();
          setDraft(display);
        } else if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
          event.preventDefault();
          part.current = nextPart;
          onChange(step(value, event.key === 'ArrowUp' ? 1 : -1));
        }
      }}>{text}</span>;
  }

  return <div className={'sign-led' + (filled ? ' sign-led-filled' : '')}
    role="group" aria-label={label} aria-describedby={filled ? id : undefined}>
    <input type="hidden" name={name} value={typedValue ?? value} />
    {filled && <span id={id} className="sign-sr-only">辨識，請確認</span>}
    {draft === undefined ? <div className="sign-number"
      onDoubleClick={() => { if (!moved.current) setDraft(display); }}
      onTouchEnd={() => {
        if (moved.current) return;
        const now = Date.now();
        if (lastTap.current !== undefined && now - lastTap.current <= doubleTapMs) {
          lastTap.current = undefined;
          setDraft(display);
        } else {
          lastTap.current = now;
        }
      }}>
      {digit(whole, 'whole')}{digit('.' + fraction, 'fraction')}
    </div> : <input className="sign-direct" aria-label={label} autoFocus inputMode="decimal"
      value={draft} onFocus={event => event.currentTarget.select()}
      onChange={event => setDraft(event.target.value)}
      onBlur={() => {
        if (typedValue !== undefined) onChange(typedValue);
        setDraft(undefined);
      }}
      onKeyDown={event => {
        if (event.key === 'Enter') {
          event.preventDefault();
          event.currentTarget.blur();
        }
      }} />}
    <div className="sign-arrows">
      <button type="button" aria-label={'增加' + label} disabled={draft !== undefined} onClick={() => onChange(step(value, 1))}>▲</button>
      <button type="button" aria-label={'減少' + label} disabled={draft !== undefined} onClick={() => onChange(step(value, -1))}>▼</button>
    </div>
  </div>;
}
