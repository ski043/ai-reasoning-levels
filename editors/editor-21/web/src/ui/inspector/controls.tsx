// Inspector controls. A drag on any of them previews live and undoes in one step.

import { ChevronDown, Diamond } from 'lucide-react';
import { type ReactNode, useEffect, useState } from 'react';
import type { Project } from '../../../../shared/model.ts';
import { useEditor } from '../../state/editor.ts';

export type Change = (draft: Project) => void;

export function apply(label: string, change: Change, key: string): void {
  const state = useEditor.getState();
  if (state.gesture) state.gestureUpdate(change);
  else state.edit(label, change, key);
}

const dragProps = (label: string) => ({
  onPointerDown: () => {
    useEditor.getState().gestureStart(label);
    const up = () => {
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', up);
      // The final change event arrives after pointerup.
      setTimeout(() => useEditor.getState().gestureEnd());
    };
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
  },
});

export function Section({ title, children, open: initially = true, action }: { title: string; children: ReactNode; open?: boolean; action?: ReactNode }) {
  const [open, setOpen] = useState(() => (sessionStorage.getItem(`kerf.section.${title}`) ?? (initially ? '1' : '0')) === '1');
  return (
    <section className={open ? 'section open' : 'section'}>
      <header>
        <button
          onClick={() => {
            sessionStorage.setItem(`kerf.section.${title}`, open ? '0' : '1');
            setOpen(!open);
          }}
          aria-expanded={open}
        >
          <ChevronDown size={13} />
          {title}
        </button>
        {action}
      </header>
      {open && <div className="section-body">{children}</div>}
    </section>
  );
}

export function NumberField({ value, onCommit, step = 1, min, max, suffix, digits = 2, label }: { value: number; onCommit: (v: number) => void; step?: number; min?: number; max?: number; suffix?: string; digits?: number; label: string }) {
  const shown = String(+value.toFixed(digits));
  const [text, setText] = useState(shown);
  useEffect(() => setText(shown), [shown]);
  const commit = () => {
    const v = Number(text.replace(',', '.'));
    if (!Number.isFinite(v) || text.trim() === '') return setText(shown);
    const bounded = Math.min(max ?? Infinity, Math.max(min ?? -Infinity, v));
    if (+bounded.toFixed(digits) !== +shown) onCommit(bounded);
    else setText(shown);
  };
  return (
    <span className="number">
      <input
        aria-label={label}
        value={text}
        inputMode="decimal"
        onChange={(e) => setText(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === 'Enter') e.currentTarget.blur();
          else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
            e.preventDefault();
            const d = (e.key === 'ArrowUp' ? step : -step) * (e.shiftKey ? 10 : 1);
            onCommit(Math.min(max ?? Infinity, Math.max(min ?? -Infinity, value + d)));
          }
        }}
      />
      {suffix && <em>{suffix}</em>}
    </span>
  );
}

interface SliderProps {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  reset?: number;
  /** Factor between the stored value and the one shown, e.g. 100 for percent. */
  scale?: number;
  suffix?: string;
  digits?: number;
  onChange: (v: number) => void;
  keyframe?: ReactNode;
}

export function Slider({ label, value, min, max, step = 0.01, reset, scale = 1, suffix, digits = 0, onChange, keyframe }: SliderProps) {
  return (
    <div className="field slider">
      <label onDoubleClick={() => reset !== undefined && onChange(reset)} title={reset !== undefined ? 'Double-click to reset' : undefined}>
        {label}
      </label>
      <input type="range" min={min} max={max} step={step} value={value} aria-label={label} onChange={(e) => onChange(Number(e.target.value))} {...dragProps(`Change ${label.toLowerCase()}`)} />
      <NumberField label={`${label} value`} value={value * scale} step={step * scale} digits={digits} suffix={suffix} onCommit={(v) => onChange(v / scale)} />
      {keyframe}
    </div>
  );
}

export function KeyframeButton({ state, onToggle }: { state: 'none' | 'between' | 'here'; onToggle: () => void }) {
  const text = { none: 'Animate: add a keyframe here', between: 'Add a keyframe here', here: 'Remove this keyframe' }[state];
  return (
    <button className={`keyframe ${state}`} onClick={onToggle} title={text} aria-label={text}>
      <Diamond size={11} fill={state === 'here' ? 'currentColor' : 'none'} />
    </button>
  );
}

export function Select<T extends string>({ label, value, options, onChange }: { label: string; value: T; options: readonly (readonly [T, string])[]; onChange: (v: T) => void }) {
  return (
    <div className="field">
      <label>{label}</label>
      <select value={value} aria-label={label} onChange={(e) => onChange(e.target.value as T)}>
        {options.map(([v, name]) => (
          <option key={v} value={v}>
            {name}
          </option>
        ))}
      </select>
    </div>
  );
}

export function Toggle({ label, checked, onChange }: { label: string; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <label className="field toggle">
      <span>{label}</span>
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      <i />
    </label>
  );
}

export function Segmented<T extends string>({ label, value, options, onChange }: { label?: string; value: T; options: readonly (readonly [T, ReactNode, string?])[]; onChange: (v: T) => void }) {
  return (
    <div className="field">
      {label && <label>{label}</label>}
      <div className="segmented" role="radiogroup" aria-label={label}>
        {options.map(([v, node, title]) => (
          <button key={v} className={v === value ? 'on' : ''} role="radio" aria-checked={v === value} title={title} aria-label={title} onClick={() => onChange(v)}>
            {node}
          </button>
        ))}
      </div>
    </div>
  );
}

const SWATCHES = ['#ffffff', '#000000', '#ffd23f', '#ff7a45', '#ff4d5e', '#ff6fb5', '#8b7bff', '#3ba7ff', '#2dd4a7', '#a3e635'];

export function Color({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) {
  const hex = /^#[0-9a-f]{6}$/i.test(value) ? value : /^#[0-9a-f]{3}$/i.test(value) ? `#${value[1]}${value[1]}${value[2]}${value[2]}${value[3]}${value[3]}` : '#000000';
  const [text, setText] = useState(value);
  useEffect(() => setText(value), [value]);
  return (
    <div className="field color">
      <label>{label}</label>
      <input type="color" value={hex} aria-label={label} onChange={(e) => onChange(e.target.value)} />
      <input
        className="hex"
        value={text}
        aria-label={`${label} code`}
        onChange={(e) => {
          setText(e.target.value);
          if (/^#[0-9a-f]{6}$/i.test(e.target.value)) onChange(e.target.value);
        }}
        onBlur={() => setText(value)}
      />
      <div className="swatch-row">
        {SWATCHES.map((s) => (
          <button key={s} style={{ background: s }} onClick={() => onChange(s)} aria-label={`${label} ${s}`} />
        ))}
      </div>
    </div>
  );
}
