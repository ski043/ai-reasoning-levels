import { useEffect, useRef, useState } from 'react';
import { cx } from './lib/cx';
import css from './Meter.module.css';

/** Linear, 1 is full scale. */
export interface Levels { peakL: number; peakR: number; rmsL: number; rmsR: number }

export interface MeterProps {
  /** Asked once per screen refresh while the meter moves. */
  read(): Levels;
  /** True while something can be heard. When it turns false the bars fall and the meter goes to sleep. */
  active: boolean;
  /** Numbers in decibels next to the bars. */
  scale?: boolean;
  label?: string;
  className?: string;
}

const FLOOR = -60;
const MARKS = [0, -6, -12, -24, -36, -48];
const FALL = 26; // decibels per second
const HOLD_MS = 1400;
const LIGHT = 4;

const toDb = (v: number) => (v > 0 ? Math.max(FLOOR, 20 * Math.log10(v)) : FLOOR);
/** Position 0..1 from the bottom. The loud end, where it matters, gets more room. */
export const meterShare = (db: number) => {
  const t = Math.min(1, Math.max(0, (db - FLOOR) / -FLOOR));
  return t ** 1.6;
};

interface Channel { peak: number; rms: number; hold: number; heldAt: number; over: boolean }
const silent = (): Channel => ({ peak: FLOOR, rms: FLOOR, hold: FLOOR, heldAt: 0, over: false });

function follow(c: Channel, peak: number, rms: number, now: number, seconds: number) {
  const p = toDb(peak), r = toDb(rms);
  c.peak = Math.max(p, c.peak - FALL * seconds);
  c.rms = Math.max(r, c.rms - FALL * seconds);
  if (p >= c.hold) { c.hold = p; c.heldAt = now; }
  else if (now - c.heldAt > HOLD_MS) c.hold = Math.max(FLOOR, c.hold - FALL * seconds);
  if (peak >= 0.9999) c.over = true;
}

/**
 * Stereo level meter: average (solid), peak (lighter), a line that holds the highest peak for a moment, and a red light
 * on top that stays on once the sound was too loud. Click to switch the light off.
 */
export function Meter({ read, active, scale, label = 'Level', className }: MeterProps) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const state = useRef({ channels: [silent(), silent()], last: 0 });
  const live = useRef(read);
  live.current = read;
  const root = useRef<HTMLButtonElement>(null);
  const [over, setOver] = useState(false);

  useEffect(() => {
    const el = canvas.current, ctx = el?.getContext('2d');
    if (!el || !ctx) return;
    const style = getComputedStyle(el);
    const color = (name: string) => style.getPropertyValue(name).trim();
    const colors = { ground: color('--well'), ok: color('--ok'), warn: color('--warn'), danger: color('--danger'), hold: color('--ink'), off: color('--control') };
    const s = state.current;
    let raf = 0, told = 0;

    const draw = () => {
      const ratio = window.devicePixelRatio || 1;
      const w = Math.round(el.clientWidth * ratio), h = Math.round(el.clientHeight * ratio);
      if (el.width !== w || el.height !== h) { el.width = w; el.height = h; }
      ctx.clearRect(0, 0, w, h);
      const gap = Math.round(2 * ratio), light = Math.round(LIGHT * ratio);
      const bar = Math.floor((w - gap) / 2), top = light + gap, room = h - top;
      const y = (db: number) => top + Math.round(room * (1 - meterShare(db)));
      s.channels.forEach((c, i) => {
        const x = i * (bar + gap);
        ctx.fillStyle = c.over ? colors.danger : colors.off;
        ctx.fillRect(x, 0, bar, light);
        ctx.fillStyle = colors.ground;
        ctx.fillRect(x, top, bar, room);
        const zone = (from: number, to: number, fill: string) => {
          const part = (level: number, alpha: number) => {
            const upTo = Math.min(level, to);
            if (upTo <= from) return;
            ctx.globalAlpha = alpha;
            ctx.fillStyle = fill;
            ctx.fillRect(x, y(upTo), bar, y(from) - y(upTo));
          };
          part(c.peak, 0.45);
          part(c.rms, 1);
        };
        zone(FLOOR, -12, colors.ok);
        zone(-12, -3, colors.warn);
        zone(-3, 0, colors.danger);
        ctx.globalAlpha = 1;
        if (c.hold > FLOOR) {
          ctx.fillStyle = c.hold > -3 ? colors.danger : colors.hold;
          ctx.fillRect(x, y(c.hold), bar, Math.max(1, Math.round(ratio)));
        }
      });
    };

    const tick = (now: number) => {
      const seconds = Math.min(0.1, (now - (s.last || now)) / 1000);
      s.last = now;
      const l = active ? live.current() : { peakL: 0, peakR: 0, rmsL: 0, rmsR: 0 };
      follow(s.channels[0], l.peakL, l.rmsL, now, seconds);
      follow(s.channels[1], l.peakR, l.rmsR, now, seconds);
      draw();
      if (s.channels.some((c) => c.over)) setOver(true);
      if (now - told > 500) {
        told = now;
        root.current?.setAttribute('aria-description', `${Math.round(Math.max(s.channels[0].peak, s.channels[1].peak))} decibels`);
      }
      if (active || s.channels.some((c) => c.hold > FLOOR)) raf = requestAnimationFrame(tick);
      else s.last = 0;
    };
    raf = requestAnimationFrame(tick);
    const watch = new ResizeObserver(draw);
    watch.observe(el);
    return () => { cancelAnimationFrame(raf); watch.disconnect(); };
  }, [active, over]);

  const reset = () => {
    state.current.channels.forEach((c) => { c.over = false; });
    setOver(false);
  };
  return (
    <button ref={root} type="button" className={cx(css.meter, className)} aria-label={over ? `${label}: was too loud, click to reset` : label} title={over ? 'Was too loud. Click to reset.' : undefined} tabIndex={over ? 0 : -1} onMouseDown={(e) => e.preventDefault()} onClick={reset}>
      <canvas ref={canvas} className={css.bars} />
      {scale && (
        <span className={css.scale} style={{ marginTop: LIGHT + 2 }} aria-hidden>
          {MARKS.map((db) => <span key={db} style={{ bottom: `${meterShare(db) * 100}%` }}>{db}</span>)}
        </span>
      )}
    </button>
  );
}
