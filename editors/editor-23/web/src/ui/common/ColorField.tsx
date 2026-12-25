import { useState } from 'react';
import { readColor, toHex } from '../../../../shared/color.ts';

const HEX = /^#([0-9a-f]{3,8})$/i;

/**
 * Any written colour as #rrggbb plus alpha, read the way the picture is drawn. What cannot be
 * read is shown as white, which is what a title in such a colour looks like.
 */
export function splitColor(color: string): { hex: string; alpha: number } {
  const c = readColor(color) ?? [1, 1, 1, 1];
  return { hex: toHex(c), alpha: c[3] };
}

export function joinColor(hex: string, alpha: number): string {
  if (alpha >= 0.999) return hex;
  return hex + Math.round(Math.max(0, alpha) * 255).toString(16).padStart(2, '0');
}

export const SWATCHES = ['#ffffff', '#0b0b0d', '#ff6a4d', '#ff3b5c', '#ffd83d', '#3ecf8e', '#38bdf8', '#6d5dfc', '#ff7ac6'];

export function ColorField(props: {
  label: string;
  value: string;
  onChange(v: string): void;
  onEnd?(): void;
  swatches?: boolean;
  alpha?: boolean;
  mixed?: boolean;
}) {
  const { hex, alpha } = splitColor(props.value);
  const [text, setText] = useState<string | null>(null);
  const set = (h: string, a = alpha) => props.onChange(joinColor(h, a));
  return (
    <div className="color-field">
      <div className="color-row">
        <span className="field-label">{props.label}</span>
        <input type="color" aria-label={props.label} value={hex} onChange={(e) => set(e.target.value)} onBlur={props.onEnd} />
        <input
          className="input hex"
          aria-label={`${props.label} hex code`}
          spellCheck={false}
          value={text ?? (props.mixed ? 'Mixed' : hex)}
          onFocus={(e) => e.currentTarget.select()}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            e.stopPropagation();
            if (e.key === 'Enter') e.currentTarget.blur();
          }}
          onBlur={() => {
            if (text !== null) {
              let v = text.trim();
              if (!v.startsWith('#')) v = '#' + v;
              if (HEX.test(v) && [4, 7].includes(v.length)) set(splitColor(v).hex);
              else if (HEX.test(v) && [5, 9].includes(v.length)) props.onChange(v);
              props.onEnd?.();
            }
            setText(null);
          }}
        />
        {props.alpha && (
          <input
            type="range"
            className="alpha"
            min={0}
            max={1}
            step={0.01}
            value={alpha}
            aria-label={`${props.label} opacity`}
            data-tip={`Opacity ${Math.round(alpha * 100)}%`}
            onChange={(e) => set(hex, Number(e.target.value))}
            onPointerUp={props.onEnd}
          />
        )}
      </div>
      {props.swatches !== false && (
        <div className="swatches">
          {SWATCHES.map((s) => (
            <button
              key={s}
              className={s === hex ? 'on' : ''}
              style={{ background: s }}
              aria-label={`${props.label} ${s}`}
              onClick={() => {
                set(s, 1);
                props.onEnd?.();
              }}
            />
          ))}
        </div>
      )}
    </div>
  );
}
