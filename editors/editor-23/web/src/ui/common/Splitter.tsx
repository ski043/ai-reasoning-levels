import { useRef } from 'react';

interface Props {
  /** 'x' resizes widths (vertical bar), 'y' resizes heights */
  axis: 'x' | 'y';
  value: number;
  /** +1 when dragging right/down grows the panel, -1 when it shrinks it */
  direction: 1 | -1;
  min: number;
  max: () => number;
  initial: number;
  onChange(v: number): void;
  label: string;
}

export function Splitter({ axis, value, direction, min, max, initial, onChange, label }: Props) {
  const start = useRef<{ at: number; value: number } | null>(null);
  const clamp = (v: number) => Math.round(Math.max(min, Math.min(Math.max(min, max()), v)));
  return (
    <div
      className={`splitter ${axis}`}
      role="separator"
      aria-label={label}
      aria-orientation={axis === 'x' ? 'vertical' : 'horizontal'}
      aria-valuenow={value}
      tabIndex={0}
      onPointerDown={(e) => {
        if (e.button !== 0) return;
        e.preventDefault();
        e.currentTarget.setPointerCapture(e.pointerId);
        start.current = { at: axis === 'x' ? e.clientX : e.clientY, value };
      }}
      onPointerMove={(e) => {
        if (!start.current) return;
        const now = axis === 'x' ? e.clientX : e.clientY;
        onChange(clamp(start.current.value + (now - start.current.at) * direction));
      }}
      onLostPointerCapture={() => (start.current = null)}
      onDoubleClick={() => onChange(clamp(initial))}
      onKeyDown={(e) => {
        const back = axis === 'x' ? 'ArrowLeft' : 'ArrowUp';
        const fwd = axis === 'x' ? 'ArrowRight' : 'ArrowDown';
        if (e.key !== back && e.key !== fwd) return;
        e.preventDefault();
        e.stopPropagation();
        onChange(clamp(value + (e.key === fwd ? 16 : -16) * direction));
      }}
    />
  );
}
