import { useEffect, useRef } from 'react';
import { listenedPart, useListening } from './listen';
import css from './Wave.module.css';

const BAR = 2, GAP = 1;
/** Bars around the middle; the part that was played already is brighter. */
function draw(canvas: HTMLCanvasElement, bars: Uint8Array, part: number): void {
  const ratio = Math.min(2, window.devicePixelRatio || 1), w = canvas.clientWidth, h = canvas.clientHeight, ctx = canvas.getContext('2d');
  if (!ctx || !w || !h) return;
  if (canvas.width !== Math.round(w * ratio) || canvas.height !== Math.round(h * ratio)) { canvas.width = Math.round(w * ratio); canvas.height = Math.round(h * ratio); }
  const style = getComputedStyle(canvas), rest = style.getPropertyValue('--ink-3'), played = style.getPropertyValue('--ink');
  ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
  ctx.clearRect(0, 0, w, h);
  const n = Math.max(1, Math.floor((w + GAP) / (BAR + GAP))), left = (w - n * (BAR + GAP) + GAP) / 2;
  for (let i = 0; i < n; i++) {
    const from = Math.floor((i * bars.length) / n), to = Math.max(from + 1, Math.floor(((i + 1) * bars.length) / n));
    let top = 0;
    for (let k = from; k < to; k++) top = Math.max(top, bars[k] ?? 0);
    // Quiet parts stay visible.
    const height = Math.max(1, Math.round((top / 255) ** 0.7 * (h - 2)));
    ctx.fillStyle = part > 0 && i / n <= part ? played : rest;
    ctx.fillRect(left + i * (BAR + GAP), (h - height) / 2, BAR, height);
  }
}

/** Waveform of a sound; fills up while that sound is played in the library. */
export function Wave({ bars, id, className }: { bars: Uint8Array; id: string; className?: string }) {
  const ref = useRef<HTMLCanvasElement>(null), playing = useListening(id);
  useEffect(() => {
    const canvas = ref.current!;
    let raf = 0;
    const paint = () => { draw(canvas, bars, playing ? listenedPart() : 0); if (playing) raf = requestAnimationFrame(paint); };
    paint();
    const size = new ResizeObserver(() => { if (!playing) paint(); });
    size.observe(canvas);
    return () => { cancelAnimationFrame(raf); size.disconnect(); };
  }, [bars, playing]);
  return <canvas ref={ref} className={className ?? css.wave} aria-hidden />;
}
