import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react';
import { cx } from './lib/cx';
import { formatTimecode, parseTimecode } from './lib/timecode';
import { useControlLabel } from './Row';
import css from './Timecode.module.css';

export interface TimecodeProps {
  frame: number;
  fps: number;
  /** m 13 px for the transport, s 11 px for lists and settings. As a field, s looks like the number fields beside it. */
  size?: 's' | 'm';
  quiet?: boolean;
  className?: string;
  /**
   * For a position that changes on every frame. It is written into the page directly, so nothing is drawn again while
   * playing; `frame` does not count then.
   */
  live?: LiveFrame;
}
export interface LiveFrame { read(): number; subscribe(fn: () => void): () => void }

/** Leading zeros, and the rest of it. At least "0:00" stays readable. */
function parts(frame: number, fps: number): [string, string] {
  const text = formatTimecode(frame, fps), digit = text.search(/[1-9]/), first = Math.min(digit < 0 ? text.length : digit, text.length - 4);
  return [text.slice(0, first), text.slice(first)];
}

/** Hours, minutes, seconds, frames. Leading zeros step back, so the length can be read at a glance. */
export function Timecode({ frame, fps, size = 'm', quiet, className, live }: TimecodeProps) {
  const zeros = useRef<HTMLSpanElement>(null), rest = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (!live) return;
    const write = () => { const [a, b] = parts(live.read(), fps); if (zeros.current) zeros.current.textContent = a; if (rest.current) rest.current.textContent = b; };
    write();
    return live.subscribe(write);
  }, [live, fps]);
  const [a, b] = parts(live ? live.read() : frame, fps);
  return (
    <span className={cx(css.code, css[size], quiet && css.quiet, className)}>
      <span ref={zeros} className={css.zeros}>{a}</span><span ref={rest}>{b}</span>
    </span>
  );
}

export interface TimecodeFieldProps extends Omit<TimecodeProps, 'frame'> {
  /** null: several items with different values. */
  frame: number | null;
  /** Frame of the typed position. */
  onCommit(frame: number): void;
  /** Last frame that can be typed. */
  max?: number;
  label?: string;
  disabled?: boolean;
  /** One of many in a list: looks like a field only under the pointer. */
  inList?: boolean;
}

/**
 * Shows a position and takes a new one: click and type "1:23" (minutes and seconds), "12.5" (seconds), "90f" (frames),
 * or "+10" and "-15f" to move from here. readTime() has the whole list.
 */
export function TimecodeField({ frame: given, fps, size = 'm', quiet, className, live, onCommit, max = Infinity, label, disabled, inList }: TimecodeFieldProps) {
  const name = useControlLabel(label) ?? 'Position', boxed = size === 's' && !inList;
  const [draft, setDraft] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const untouched = useRef('');
  const editing = draft !== null, now = () => (live ? live.read() : given), frame = now(), mixed = frame === null;
  // Without one position there is nothing to go on from.
  const read = (text: string) => { const from = now(); return from === null && /^\s*[+\-−]/.test(text) ? null : parseTimecode(text, fps, from ?? 0); };
  const touched = editing && draft !== untouched.current, invalid = touched && draft.trim() !== '' && read(draft) === null;

  useLayoutEffect(() => { if (editing) input.current?.select(); }, [editing]);

  const start = () => {
    if (disabled) return;
    const at = now();
    untouched.current = at === null ? '' : formatTimecode(at, fps);
    setDraft(untouched.current);
  };
  const save = () => {
    const next = draft === null || draft === untouched.current ? null : read(draft);
    setDraft(null);
    if (next !== null) onCommit(Math.min(max, next));
  };
  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key !== 'Enter' && e.key !== 'Escape') return;
    e.preventDefault();
    e.stopPropagation();
    if (e.key === 'Enter') save();
    else setDraft(null);
  };

  if (!editing) {
    return (
      <button type="button" className={cx(css.field, boxed && css.boxed, className)} aria-label={live ? name : `${name}: ${mixed ? 'different values' : formatTimecode(frame, fps)}`} title={`${name}. Click to type: 1:23 is minutes and seconds, 12 seconds, 12f frames.${mixed ? '' : ' +2 or -5f moves from here.'}`} disabled={disabled} onClick={start}>
        {mixed ? <span className={cx(css.code, css[size], css.mixed)}>-</span> : <Timecode frame={frame} fps={fps} size={size} quiet={quiet} live={live} />}
      </button>
    );
  }
  return (
    <span className={cx(css.field, boxed && css.boxed, css.editing, invalid && css.invalid, className)}>
      <span className={cx(css.code, css[size], css.sizer)} aria-hidden>00:00:00:00</span>
      <input
        ref={input}
        className={cx(css.input, css[size])}
        value={draft}
        aria-label={name}
        aria-invalid={invalid || undefined}
        data-holds-escape={touched || undefined}
        autoFocus
        autoComplete="off"
        spellCheck={false}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={save}
        onKeyDown={onKeyDown}
      />
    </span>
  );
}
