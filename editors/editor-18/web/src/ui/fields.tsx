import type { ComponentChildren } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';

export function Section({ title, children, open = true, onReset }: { title: string; children: ComponentChildren; open?: boolean; onReset?: () => void }) {
  const [shown, setShown] = useState(open);
  return (
    <div class="section">
      <header>
        <button class="fold" aria-expanded={shown} onClick={() => setShown(!shown)}>{shown ? '▾' : '▸'} {title}</button>
        {onReset && shown && <button class="link" onClick={onReset}>Reset</button>}
      </header>
      {shown && <div class="body">{children}</div>}
    </div>
  );
}

interface SliderProps {
  label: string; value: number; min: number; max: number; step?: number; onChange: (v: number) => void;
  scale?: number; unit?: string; reset?: number; keyframe?: { on: boolean; here: boolean; toggle: () => void };
  /** For non-linear sliders: the number shown, and how a typed number maps back to the slider. */
  display?: { value: number; parse: (v: number) => number };
}
/** A slider with a number box. `scale` converts to what the person sees, e.g. 100 for percent. */
export function Slider({ label, value, min, max, step = 0.01, onChange, scale = 1, unit = '', reset, keyframe, display }: SliderProps) {
  const shown = display ? display.value : Math.round(value * scale * 100) / 100;
  return (
    <label class="field slider" onDblClick={() => reset !== undefined && onChange(reset)}>
      <span class="name">{label}</span>
      <input type="range" min={min} max={max} step={step} value={value} onInput={(e) => onChange(Number(e.currentTarget.value))} onPointerUp={(e) => e.currentTarget.blur()} />
      <NumberBox value={shown} unit={unit} onChange={(v) => onChange(display ? display.parse(v) : v / scale)} />
      {keyframe && (
        <button class={`kf${keyframe.on ? ' on' : ''}${keyframe.here ? ' here' : ''}`} title={keyframe.here ? 'Remove the keyframe here' : 'Add a keyframe here to animate this'} onClick={(e) => { e.preventDefault(); keyframe.toggle(); }}>◆</button>
      )}
    </label>
  );
}

export function NumberBox({ value, onChange, unit = '' }: { value: number; onChange: (v: number) => void; unit?: string }) {
  const [text, setText] = useState<string | null>(null);
  const cancel = useRef(false);
  const commit = () => {
    if (text !== null && !cancel.current) {
      const v = Number(text.replace(',', '.').replace(/[^\d.+-]/g, ''));
      if (text.trim() && Number.isFinite(v)) onChange(v);
    }
    cancel.current = false;
    setText(null);
  };
  return (
    <span class="num">
      <input type="text" inputMode="decimal" value={text ?? String(value)} onFocus={(e) => e.currentTarget.select()} onInput={(e) => setText(e.currentTarget.value)} onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === 'Enter') e.currentTarget.blur();
          if (e.key === 'Escape') { cancel.current = true; e.currentTarget.blur(); }
        }} />
      {unit && <small>{unit}</small>}
    </span>
  );
}

export function Select<T extends string>({ label, value, options, onChange }: { label: string; value: T; options: [T, string][]; onChange: (v: T) => void }) {
  return (
    <label class="field"><span class="name">{label}</span>
      <select value={value} onChange={(e) => { onChange(e.currentTarget.value as T); e.currentTarget.blur(); }}>{options.map(([v, l]) => <option value={v}>{l}</option>)}</select>
    </label>
  );
}

export function Check({ label, value, onChange, hint }: { label: string; value: boolean; onChange: (v: boolean) => void; hint?: string }) {
  return (
    <label class="field check" title={hint}><input type="checkbox" checked={value} onChange={(e) => { onChange(e.currentTarget.checked); e.currentTarget.blur(); }} /><span>{label}</span></label>
  );
}

const SWATCHES = ['#ffffff', '#000000', '#ffd02e', '#ff5a36', '#ff3b6b', '#8b5cf6', '#2f80ff', '#2ee6a6'];
export function Color({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) {
  return (
    <div class="field color"><span class="name">{label}</span>
      <input type="color" aria-label={label} value={value} onInput={(e) => onChange(e.currentTarget.value)} />
      <span class="swatches">{SWATCHES.map((c) => <button title={c} style={{ background: c }} onClick={() => onChange(c)} />)}</span>
    </div>
  );
}

/** A text area that keeps the cursor in place while the project updates around it. */
export function TextArea({ value, onInput, rows = 2, label }: { value: string; onInput: (v: string) => void; rows?: number; label: string }) {
  const ref = useRef<HTMLTextAreaElement>(null);
  useEffect(() => { if (ref.current && ref.current.value !== value) ref.current.value = value; }, [value]);
  return <textarea ref={ref} aria-label={label} rows={rows} defaultValue={value} onInput={(e) => onInput(e.currentTarget.value)} onKeyDown={(e) => { if (e.key === 'Escape') e.currentTarget.blur(); }} />;
}
