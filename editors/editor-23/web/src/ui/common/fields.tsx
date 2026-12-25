import { ChevronRight, RotateCcw } from 'lucide-react';
import { isValidElement, useState } from 'react';
import type { MouseEvent, ReactNode } from 'react';
import { loadPref, savePref } from '../prefs.ts';

export function Section(props: {
  title: string;
  /** remembers open/closed state */
  id?: string;
  closed?: boolean;
  onReset?: () => void;
  modified?: boolean;
  actions?: ReactNode;
  children: ReactNode;
}) {
  const key = 'section:' + (props.id ?? props.title);
  const [open, setOpen] = useState(() => loadPref(key, !props.closed));
  return (
    <section className={`section${open ? ' open' : ''}`}>
      <header>
        <button
          type="button"
          className="section-title"
          aria-expanded={open}
          onClick={() => {
            savePref(key, !open);
            setOpen(!open);
          }}
        >
          <ChevronRight size={13} />
          {props.title}
          {props.modified && <i className="modified-dot" aria-label="changed" />}
        </button>
        {props.actions}
        {props.onReset && (
          <button type="button" className="btn ghost icon small" onClick={props.onReset} disabled={props.modified === false} aria-label={`Reset ${props.title.toLowerCase()}`} data-tip={`Reset ${props.title.toLowerCase()}`}>
            <RotateCcw size={12} />
          </button>
        )}
      </header>
      {open && <div className="section-body">{props.children}</div>}
    </section>
  );
}

const iconOnly = (label: ReactNode) => isValidElement<{ children?: unknown }>(label) && !label.props.children;

export function Segmented<T extends string | number>(props: {
  value: T | null;
  options: { value: T; label: ReactNode; tip?: string; keys?: string }[];
  onChange(v: NoInfer<T>): void;
  label?: string;
  className?: string;
}) {
  return (
    <div className={`segmented ${props.className ?? ''}`} role="radiogroup" aria-label={props.label}>
      {props.options.map((o) => (
        <button
          type="button"
          key={o.value}
          role="radio"
          aria-checked={props.value === o.value}
          className={props.value === o.value ? 'on' : ''}
          data-tip={o.tip}
          data-keys={o.keys}
          // an option that is only an icon is named by its tip
          aria-label={iconOnly(o.label) ? o.tip : undefined}
          onClick={() => props.onChange(o.value)}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function Toggle(props: { checked: boolean; onChange(v: boolean): void; label: ReactNode; tip?: string; disabled?: boolean }) {
  // after a click the space bar plays again; reached with the keyboard it keeps the focus
  const release = (e: MouseEvent<HTMLLabelElement>) => {
    if (!e.detail) return;
    const input = e.currentTarget.querySelector('input');
    setTimeout(() => input?.blur(), 0);
  };
  return (
    <label className={`toggle${props.disabled ? ' disabled' : ''}`} data-tip={props.tip} onClick={release}>
      <span>{props.label}</span>
      <input type="checkbox" role="switch" checked={props.checked} disabled={props.disabled} onChange={(e) => props.onChange(e.target.checked)} />
      <i aria-hidden="true" />
    </label>
  );
}

export function Field(props: { label: ReactNode; children: ReactNode; tip?: string }) {
  return (
    <div className="field">
      <span className="field-label" data-tip={props.tip}>{props.label}</span>
      <div className="field-control">{props.children}</div>
    </div>
  );
}

export function Select<T extends string>(props: {
  value: T | '';
  options: { value: T; label: string }[];
  onChange(v: T): void;
  label: string;
  placeholder?: string;
}) {
  return (
    <select
      className="input select"
      aria-label={props.label}
      value={props.value}
      onChange={(e) => {
        props.onChange(e.target.value as T);
        e.target.blur(); // so that the space bar plays again
      }}
      onKeyDown={(e) => e.stopPropagation()}
    >
      {props.value === '' && <option value="">{props.placeholder ?? 'Mixed'}</option>}
      {props.options.map((o) => (
        <option key={o.value} value={o.value}>
          {o.label}
        </option>
      ))}
    </select>
  );
}

/** a text or number box that commits on Enter or when it is left */
export function CommitInput(props: {
  value: string;
  onCommit(v: string): void;
  label: string;
  className?: string;
  placeholder?: string;
  autoFocus?: boolean;
  onDone?(): void;
}) {
  const [text, setText] = useState<string | null>(null);
  return (
    <input
      className={`input ${props.className ?? ''}`}
      aria-label={props.label}
      placeholder={props.placeholder}
      autoFocus={props.autoFocus}
      value={text ?? props.value}
      onFocus={(e) => e.currentTarget.select()}
      onChange={(e) => setText(e.target.value)}
      onBlur={() => {
        if (text !== null && text !== props.value) props.onCommit(text);
        setText(null);
        props.onDone?.();
      }}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === 'Enter') e.currentTarget.blur();
        else if (e.key === 'Escape') {
          setText(props.value);
          const node = e.currentTarget;
          requestAnimationFrame(() => node.blur());
        }
      }}
    />
  );
}
