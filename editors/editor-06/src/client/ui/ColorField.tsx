import { Pipette } from 'lucide-react';
import { useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import { cx } from './lib/cx';
import { hexToHsv, hsvToHex, parseColor, type Hsv } from './lib/color';
import { startDrag } from './lib/drag';
import { pressWithoutFocus } from './lib/focus';
import { useGesture, type Gesture } from './lib/gesture';
import { clamp } from './lib/number';
import { stored } from './lib/stored';
import { IconButton } from './IconButton';
import { Popover } from './Popover';
import { useControlLabel } from './Row';
import { TextField } from './TextField';
import css from './ColorField.module.css';

export interface ColorFieldProps extends Gesture<string> {
  /** "#rrggbb", or null for several items with different colours. */
  value: string | null;
  label?: string;
  /** Colours offered in the panel, for example those already used in the project. */
  swatches?: readonly string[];
  /** Only the swatch, without the hex code. */
  compact?: boolean;
  disabled?: boolean;
  className?: string;
}

const RECENT = 10;
const DEFAULTS = ['#ffffff', '#000000', '#ffd23f', '#ff5a4e', '#ff8fc7', '#8f6bff', '#3d8bff', '#22c7d6', '#2fbf71', '#a8e05f'];
const recentColors = stored<string[]>('recentColors', []);
const remember = (color: string) => recentColors.set((list) => [color, ...list.filter((c) => c !== color)].slice(0, RECENT));

/** A colour: swatch and hex code, with a panel to choose from. */
export function ColorField({ value, label: own, swatches, compact, disabled, className, ...gesture }: ColorFieldProps) {
  const label = useControlLabel(own) ?? 'Colour';
  const opened = useRef(value);
  return (
    <Popover
      title={label}
      width={236}
      focus="panel"
      onOpenChange={(open) => {
        if (open) opened.current = value;
        else if (value && value !== opened.current) remember(value);
      }}
      trigger={
        <button
          type="button"
          className={cx(css.trigger, compact && css.compact, className)}
          aria-label={`${label}: ${value ?? 'mixed colours'}`}
          disabled={disabled}
          onMouseDown={pressWithoutFocus}
        >
          <span className={cx(css.chip, value === null && css.mixed)} style={value ? { background: value } : undefined} />
          {!compact && <span className={css.code}>{value ?? '-'}</span>}
        </button>
      }
    >
      <ColorPanel value={value} swatches={swatches} {...gesture} />
    </Popover>
  );
}

export interface ColorPanelProps extends Gesture<string> { value: string | null; swatches?: readonly string[] }

interface EyeDropperLike { open(): Promise<{ sRGBHex: string }> }
const EyeDropper = (globalThis as { EyeDropper?: new () => EyeDropperLike }).EyeDropper;

/** The contents of the colour panel, also usable on its own. */
export function ColorPanel({ value, swatches, ...handlers }: ColorPanelProps) {
  const gesture = useGesture(value, handlers);
  const recent = recentColors.use();
  // Hue and saturation cannot be read back from grey and black, so they are kept here while the colour is mixed.
  const [hsv, setHsv] = useState<Hsv>(() => hexToHsv(value ?? '#ffffff'));
  // Only a new value from outside may replace the kept hue. Not in an effect: a key pressed before it runs would start from the old colour.
  const [seen, setSeen] = useState(value);
  if (value !== seen) {
    setSeen(value);
    if (value && value !== hsvToHex(hsv)) setHsv(hexToHsv(value));
  }

  const live = useRef(hsv);
  live.current = hsv;
  const set = (part: Partial<Hsv>) => {
    const next = { ...live.current, ...part };
    live.current = next;
    setHsv(next);
    gesture.change(hsvToHex(next));
  };
  const pick = (color: string) => {
    gesture.once(color);
    remember(color);
  };
  const eyedropper = async () => {
    if (!EyeDropper) return;
    // The promise fails when the person presses Escape: then nothing changes.
    const hit = await new EyeDropper().open().catch(() => null);
    const color = hit && parseColor(hit.sRGBHex);
    if (color) pick(color);
  };

  const square = useRef<HTMLDivElement>(null);
  const hue = useRef<HTMLDivElement>(null);
  const dragIn = (box: HTMLElement | null, apply: (x: number, y: number) => void) => (e: PointerEvent) => {
    if (e.button !== 0 || !box) return;
    const r = box.getBoundingClientRect();
    const at = (ev: { clientX: number; clientY: number }) => apply(clamp((ev.clientX - r.left) / r.width, 0, 1), clamp((ev.clientY - r.top) / r.height, 0, 1));
    at(e);
    startDrag(e, { cursor: 'crosshair', onMove: at, onEnd: gesture.end, onCancel: gesture.cancel });
  };
  const keys = (moves: (amount: number) => Record<string, Partial<Hsv>>) => (e: KeyboardEvent) => {
    const part = moves(e.shiftKey ? 10 : 1)[e.key];
    if (!part) return;
    e.preventDefault();
    e.stopPropagation();
    set(part);
  };
  const pure = hsvToHex({ h: hsv.h, s: 1, v: 1 });
  const others = (swatches?.length ? swatches : DEFAULTS).filter((c, i, all) => all.indexOf(c) === i);

  return (
    <div className={css.panel}>
      <div
        ref={square}
        className={css.square}
        style={{ backgroundColor: pure }}
        role="slider"
        tabIndex={0}
        aria-roledescription="Colour area"
        aria-label="Saturation and brightness"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(hsv.s * 100)}
        aria-valuetext={`Saturation ${Math.round(hsv.s * 100)} percent, brightness ${Math.round(hsv.v * 100)} percent`}
        onPointerDown={(e) => dragIn(square.current, (x, y) => set({ s: x, v: 1 - y }))(e)}
        onKeyDown={keys((n) => ({
          ArrowRight: { s: clamp(hsv.s + n / 100, 0, 1) }, ArrowLeft: { s: clamp(hsv.s - n / 100, 0, 1) },
          ArrowUp: { v: clamp(hsv.v + n / 100, 0, 1) }, ArrowDown: { v: clamp(hsv.v - n / 100, 0, 1) },
        }))}
        onKeyUp={gesture.end}
        onBlur={gesture.end}
      >
        <span className={css.ring} style={{ left: `${hsv.s * 100}%`, top: `${(1 - hsv.v) * 100}%`, background: hsvToHex(hsv) }} />
      </div>
      <div
        ref={hue}
        className={css.hue}
        role="slider"
        tabIndex={0}
        aria-label="Hue"
        aria-valuemin={0}
        aria-valuemax={360}
        aria-valuenow={Math.round(hsv.h)}
        aria-valuetext={`${Math.round(hsv.h)} degrees`}
        onPointerDown={(e) => dragIn(hue.current, (x) => set({ h: x * 359.9 }))(e)}
        onKeyDown={keys((n) => {
          const up = { h: clamp(hsv.h + n, 0, 359.9) }, down = { h: clamp(hsv.h - n, 0, 359.9) };
          return { ArrowRight: up, ArrowUp: up, ArrowLeft: down, ArrowDown: down };
        })}
        onKeyUp={gesture.end}
        onBlur={gesture.end}
      >
        <span className={css.needle} style={{ left: `${(hsv.h / 360) * 100}%` }} />
      </div>
      <div className={css.line}>
        <span className={cx(css.chip, css.large, value === null && css.mixed)} style={value ? { background: value } : undefined} />
        <TextField
          label="Hex code"
          className={css.hex}
          value={value ?? ''}
          placeholder="Mixed"
          selectOnFocus
          maxLength={24}
          onCommit={(text) => {
            const color = parseColor(text);
            if (color) pick(color);
          }}
        />
        {EyeDropper && <IconButton icon={Pipette} size="s" variant="solid" label="Pick a colour from the screen" onClick={() => void eyedropper()} />}
      </div>
      <Swatches label={swatches?.length ? 'In this project' : 'Basics'} colors={others} value={value} onPick={pick} />
      {recent.length > 0 && <Swatches label="Used last" colors={recent} value={value} onPick={pick} />}
    </div>
  );
}

function Swatches({ label, colors, value, onPick }: { label: string; colors: readonly string[]; value: string | null; onPick(color: string): void }) {
  return (
    <div role="group" aria-label={label}>
      <h3 className={css.heading}>{label}</h3>
      <div className={css.swatches}>
        {colors.map((c) => <button key={c} type="button" className={css.swatch} aria-label={c} aria-pressed={c === value} onClick={() => onPick(c)}><span style={{ background: c }} /></button>)}
      </div>
    </div>
  );
}
