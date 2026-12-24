import { Search, X } from 'lucide-react';
import {
  useEffect, useImperativeHandle, useLayoutEffect, useRef, useState,
  type FocusEvent, type InputHTMLAttributes, type KeyboardEvent, type ReactNode, type Ref, type TextareaHTMLAttributes,
} from 'react';
import { cx } from './lib/cx';
import { useGesture } from './lib/gesture';
import type { Keys } from './lib/shortcut';
import { IconButton } from './IconButton';
import { Kbd } from './Kbd';
import { useControlLabel } from './Row';
import css from './TextField.module.css';

interface TextProps {
  value: string;
  /** Every key press. Everything typed between focus and blur is one gesture. */
  onChange?(value: string): void;
  onStart?(): void;
  onEnd?(): void;
  /**
   * Only the finished text: with Enter or when the field is left, if it changed. The field then keeps the text to
   * itself while typing, and Escape goes back to the old one.
   */
  onCommit?(value: string): void;
  /** Name for screen readers when there is no visible label. */
  label?: string;
  invalid?: boolean;
}

/** Shared by both text fields: what is shown, and when it is saved. */
function useTextEntry<E extends HTMLInputElement | HTMLTextAreaElement>({ value, onChange, onStart, onEnd, onCommit }: TextProps, enterSaves: (e: KeyboardEvent) => boolean) {
  const gesture = useGesture<string>(value, { onChange: (v) => onChange?.(v), onStart, onEnd });
  const [draft, setDraft] = useState<string | null>(null);
  const dropped = useRef(false);
  useLeavingPage(onCommit && draft !== null && draft !== value ? () => onCommit(draft) : undefined);
  return {
    value: draft ?? value,
    /** Escape goes back to the old text first. As long as nothing was typed it belongs to the window around the field. */
    holdsEscape: draft !== null && draft !== value ? true : undefined,
    onChange(text: string) {
      if (onCommit) setDraft(text);
      gesture.change(text);
    },
    onBlur() {
      gesture.end();
      if (onCommit && draft !== null && draft !== value && !dropped.current) onCommit(draft);
      dropped.current = false;
      setDraft(null);
    },
    onKeyDown(e: KeyboardEvent<E>) {
      if (e.nativeEvent.isComposing) return;
      if (e.key === 'Escape' && (onCommit || !e.currentTarget.closest('[data-ui-layer]'))) {
        e.stopPropagation();
        dropped.current = true;
        e.currentTarget.blur();
      } else if (e.key === 'Enter' && onCommit && enterSaves(e)) {
        e.preventDefault();
        e.stopPropagation();
        e.currentTarget.blur();
      }
    },
  };
}

/** Whoever closes the tab or goes to another one has finished typing, too. Runs before the project is saved. */
export function useLeavingPage(save: (() => void) | undefined) {
  const latest = useRef(save);
  latest.current = save;
  const waits = !!save;
  useEffect(() => {
    if (!waits) return;
    const off = new AbortController(), o = { signal: off.signal, capture: true };
    window.addEventListener('pagehide', () => latest.current?.(), o);
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') latest.current?.(); }, o);
    return () => off.abort();
  }, [waits]);
}

/**
 * Calls the caller's handler first and the field's own one unless that used the key. A popover around the field has
 * already prevented the default of Escape at this point, to stay open itself, so only a change counts.
 */
function keyDown<E extends Element>(e: KeyboardEvent<E>, theirs: ((e: KeyboardEvent<E>) => void) | undefined, own: (e: KeyboardEvent<E>) => void) {
  const before = e.defaultPrevented;
  theirs?.(e);
  if (e.defaultPrevented === before) own(e);
}

export interface TextFieldProps extends TextProps, Omit<InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange' | 'size' | 'prefix'> {
  size?: 's' | 'm' | 'l';
  prefix?: ReactNode;
  suffix?: ReactNode;
  /** Selects everything on focus, for names. */
  selectOnFocus?: boolean;
  ref?: Ref<HTMLInputElement>;
}

export function TextField({ value, onChange, onStart, onEnd, onCommit, label: own, invalid, size = 's', prefix, suffix, selectOnFocus, className, ref, onKeyDown, onFocus, onBlur, disabled, ...rest }: TextFieldProps) {
  const label = useControlLabel(own);
  const entry = useTextEntry<HTMLInputElement>({ value, onChange, onStart, onEnd, onCommit }, () => true);
  return (
    <span className={cx(css.field, css[size], invalid && css.invalid, disabled && css.off, className)}>
      {prefix && <span className={css.affix}>{prefix}</span>}
      <input
        ref={ref}
        type="text"
        autoComplete="off"
        spellCheck={false}
        data-holds-escape={entry.holdsEscape}
        {...rest}
        disabled={disabled}
        aria-label={rest.id ? own : label}
        aria-invalid={invalid || undefined}
        className={css.input}
        value={entry.value}
        onChange={(e) => entry.onChange(e.target.value)}
        onFocus={(e: FocusEvent<HTMLInputElement>) => { if (selectOnFocus) e.currentTarget.select(); onFocus?.(e); }}
        onBlur={(e) => { entry.onBlur(); onBlur?.(e); }}
        onKeyDown={(e) => keyDown(e, onKeyDown, entry.onKeyDown)}
      />
      {suffix && <span className={css.affix}>{suffix}</span>}
    </span>
  );
}

export interface TextAreaProps extends TextProps, Omit<TextareaHTMLAttributes<HTMLTextAreaElement>, 'value' | 'onChange' | 'rows'> {
  /** Grows with the text between these. Default 2 and 8. */
  minRows?: number;
  maxRows?: number;
  ref?: Ref<HTMLTextAreaElement>;
}

const LINE = 16;
const PADDING = 12;

/** Enter makes a new line; with `onCommit`, Cmd/Ctrl+Enter saves. */
export function TextArea({ value, onChange, onStart, onEnd, onCommit, label: own, invalid, minRows = 2, maxRows = 8, className, ref, onKeyDown, onBlur, ...rest }: TextAreaProps) {
  const label = useControlLabel(own);
  const area = useRef<HTMLTextAreaElement>(null);
  useImperativeHandle(ref, () => area.current!);
  const entry = useTextEntry<HTMLTextAreaElement>({ value, onChange, onStart, onEnd, onCommit }, (e) => e.metaKey || e.ctrlKey);
  useLayoutEffect(() => {
    const el = area.current;
    if (!el) return;
    const fit = () => {
      el.style.height = '0';
      el.style.height = `${Math.min(maxRows * LINE + PADDING, Math.max(minRows * LINE + PADDING, el.scrollHeight))}px`;
    };
    fit();
    // Another width breaks the lines differently.
    let width = el.clientWidth;
    const watch = new ResizeObserver(() => { if (el.clientWidth !== width) { width = el.clientWidth; fit(); } });
    watch.observe(el);
    return () => watch.disconnect();
  }, [entry.value, minRows, maxRows]);
  return (
    <textarea
      ref={area}
      data-holds-escape={entry.holdsEscape}
      {...rest}
      aria-label={rest.id ? own : label}
      aria-invalid={invalid || undefined}
      className={cx(css.area, invalid && css.invalid, className)}
      value={entry.value}
      onChange={(e) => entry.onChange(e.target.value)}
      onBlur={(e) => { entry.onBlur(); onBlur?.(e); }}
      onKeyDown={(e) => keyDown(e, onKeyDown, entry.onKeyDown)}
    />
  );
}

export interface SearchFieldProps extends Omit<TextFieldProps, 'onChange' | 'onCommit' | 'prefix' | 'suffix' | 'placeholder'> {
  onChange(value: string): void;
  /** Also the name for screen readers: "Search titles". */
  placeholder: string;
  shortcut?: Keys;
}

/** Escape empties the field first and leaves it the second time. */
export function SearchField({ value, onChange, placeholder, shortcut, size = 'm', onKeyDown, ref, ...rest }: SearchFieldProps) {
  const input = useRef<HTMLInputElement>(null);
  useImperativeHandle(ref, () => input.current!);
  return (
    <TextField
      label={placeholder}
      {...rest}
      ref={input}
      type="search"
      size={size}
      value={value}
      placeholder={placeholder}
      onChange={onChange}
      data-holds-escape={value ? true : undefined}
      prefix={<Search size={14} aria-hidden />}
      suffix={
        value
          ? <IconButton icon={X} size="s" label="Clear search" className={css.clear} onClick={() => { onChange(''); input.current?.focus(); }} />
          : shortcut && <Kbd keys={shortcut} />
      }
      onKeyDown={(e) => keyDown(e, onKeyDown, () => {
        if (e.key !== 'Escape' || !value) return;
        e.preventDefault();
        e.stopPropagation();
        onChange('');
      })}
    />
  );
}
