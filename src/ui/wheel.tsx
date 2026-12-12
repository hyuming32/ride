import { useLocale as useUILanguage } from './locale';
import { useId, useLayoutEffect, useRef, useState } from 'react';

export function splitDecimal(value: number, widths: readonly number[]) {
  const precision = widths.slice(1).reduce((sum, width) => sum + width, 0);
  let scaled = Math.round(value * 10 ** precision);
  return widths.map((_, index) => {
    const divisor = 10 ** widths.slice(index + 1).reduce((sum, width) => sum + width, 0);
    const part = Math.floor(scaled / divisor);
    scaled -= part * divisor;
    return part;
  });
}

export function joinDecimal(parts: readonly number[], widths: readonly number[]) {
  const precision = widths.slice(1).reduce((sum, width) => sum + width, 0);
  const scaled = parts.reduce((sum, part, index) => sum * 10 ** widths[index] + part, 0);
  return scaled / 10 ** precision;
}

export function normalizeWheelValue(value: number, min: number, max: number, precision: number) {
  const scale = 10 ** precision;
  return Math.min(max + (scale - 1) / scale, Math.max(min, Math.round(value * scale) / scale));
}

const rowHeight = 40;

function WheelColumn({ label, min, max, selected, change, startInput }: {
  label: string; min: number; max: number; selected: number; change: (value: number) => void; startInput: () => void;
}) {
  const list = useRef<HTMLDivElement>(null);
  const selectedIndex = selected - min;
  const indexAt = (element: HTMLDivElement) =>
    Math.min(max - min, Math.max(0, Math.round(element.scrollTop / rowHeight)));

  useLayoutEffect(() => {
    const element = list.current;
    if (element && indexAt(element) !== selectedIndex) element.scrollTop = selectedIndex * rowHeight;
  }, [min, max, selectedIndex]);

  return <div className="wheel-column" ref={list} tabIndex={0} role="spinbutton"
    aria-label={label} aria-valuemin={min} aria-valuemax={max} aria-valuenow={selected}
    onScroll={event => {
      const next = min + indexAt(event.currentTarget);
      if (next !== selected) change(next);
    }}
    onKeyDown={event => {
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        startInput();
      } else if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
        event.preventDefault();
        change(Math.min(max, Math.max(min, selected + (event.key === 'ArrowUp' ? 1 : -1))));
      }
    }}>
    {Array.from({ length: max - min + 1 }, (_, index) => {
      const value = index + min;
      return <div key={value} aria-hidden="true" className={value === selected ? 'wheel-selected' : undefined}
        onClick={() => value === selected ? startInput() : change(value)}>{value}</div>;
    })}
  </div>;
}

export function WheelNumber({ label, name, value, min, max, precision, filled, onChange }: {
  label: string; name: string; value: number; min: number; max: number; precision: number;
  filled?: boolean; onChange: (value: number) => void;
}) {
  const { t: trUI } = useUILanguage();
  const id = useId();
  const [draft, setDraft] = useState<string>();
  const widths = [2, ...Array<number>(precision).fill(1)];
  const parts = splitDecimal(value, widths);
  // Imported and recognized readings can fall outside the wheel's available rows.
  const outsideWheel = parts[0] < min || parts[0] > max;
  const numericDraft = draft?.trim().replace(',', '.');
  const draftValue = numericDraft && /^\d*(?:\.\d*)?$/.test(numericDraft) && Number.isFinite(Number(numericDraft))
    ? normalizeWheelValue(Number(numericDraft), min, max, precision) : undefined;
  const startInput = () => setDraft(value.toFixed(precision));

  return <div className="field">
    <span id={id}>{label}</span>
    <input type="hidden" name={name} value={draftValue ?? value} />
    <div role="group" aria-labelledby={id} aria-describedby={filled ? id + '-hint' : undefined}
      className={'wheel-number' + (filled ? ' wheel-filled' : '')}>
      {draft !== undefined ? <input autoFocus inputMode="decimal" aria-labelledby={id}
        value={draft} onFocus={event => event.currentTarget.select()}
        onChange={event => setDraft(event.target.value)}
        onBlur={() => {
          if (draftValue !== undefined) onChange(draftValue);
          setDraft(undefined);
        }}
        onKeyDown={event => {
          if (event.key === 'Enter') {
            event.preventDefault();
            event.currentTarget.blur();
          } else if (event.key === 'Escape') {
            event.preventDefault();
            setDraft(undefined);
          }
        }} /> : outsideWheel ? <button type="button" className="wheel-direct" onClick={startInput}
          aria-label={label + ' ' + value.toFixed(precision)}>{value.toFixed(precision)}</button> : parts.map((part, index) => <div className="wheel-part" key={index}>
          {index === 1 && <span aria-hidden="true">.</span>}
          <WheelColumn label={label + (index ? '小數第 ' + index + ' 位' : '整數')}
            selected={part} min={index === 0 ? min : 0} max={index === 0 ? max : 9} startInput={startInput}
            change={next => {
              const nextParts = [...parts];
              nextParts[index] = next;
              onChange(joinDecimal(nextParts, widths));
            }} />
        </div>)}
    </div>
    {filled && <small id={id + '-hint'}>{trUI("辨識，請確認")}</small>}
  </div>;
}
