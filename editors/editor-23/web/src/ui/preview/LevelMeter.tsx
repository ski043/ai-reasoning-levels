// The level meter beside the picture: peak level of both channels on a decibel scale, a
// line that holds the highest recent peak, and a light that stays on after clipping.
import { useEffect, useRef, useState } from 'react';
import { player, useEditor } from '../../state/store.ts';

const FLOOR = -54;
const MARKS = [0, -6, -12, -18, -24, -36, -48];
/** at or above this the sound is at full scale (about -0.1 dB) */
const CLIP = 0.989;
const HOLD_MS = 1500;

const decibels = (v: number) => (v > 0 ? 20 * Math.log10(v) : -Infinity);

export function LevelMeter() {
  const canvas = useRef<HTMLCanvasElement>(null);
  const readout = useRef<HTMLSpanElement>(null);
  const playing = useEditor((s) => s.playing);
  const playhead = useEditor((s) => (s.playing ? 0 : s.playhead));
  const [clipped, setClipped] = useState(false);
  const [size, setSize] = useState({ w: 0, h: 0 });
  const state = useRef({ level: [FLOOR, FLOOR], hold: [FLOOR, FLOOR], held: [0, 0], max: -Infinity, at: 0 });

  useEffect(() => {
    const node = canvas.current!;
    const observer = new ResizeObserver(() => setSize({ w: node.clientWidth, h: node.clientHeight }));
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  // a new run starts with a clean light and a new highest peak
  useEffect(() => {
    if (!playing) return;
    setClipped(false);
    state.current.max = -Infinity;
  }, [playing]);

  useEffect(() => {
    const node = canvas.current!;
    const { w, h } = size;
    if (!w || !h) return;
    node.width = Math.round(w * devicePixelRatio);
    node.height = Math.round(h * devicePixelRatio);
    const ctx = node.getContext('2d')!;
    ctx.setTransform(devicePixelRatio, 0, 0, devicePixelRatio, 0, 0);
    const top = 5, bottom = h - 5;
    const y = (db: number) => top + (Math.min(0, Math.max(FLOOR, db)) / FLOOR) * (bottom - top);
    const colours = ctx.createLinearGradient(0, y(0), 0, y(FLOOR));
    const at = (db: number) => db / FLOOR;
    colours.addColorStop(0, '#ff4d5e');
    colours.addColorStop(at(-3), '#ff4d5e');
    colours.addColorStop(at(-3), '#f5c623');
    colours.addColorStop(at(-12), '#f5c623');
    colours.addColorStop(at(-12), '#3ecf8e');
    colours.addColorStop(1, '#3ecf8e');
    let raf = 0;
    const tick = () => {
      const s = state.current;
      const now = performance.now();
      const passed = Math.min(0.1, (now - s.at) / 1000);
      s.at = now;
      const levels = player.getLevels();
      let moving = false;
      ctx.clearRect(0, 0, w, h);
      [levels.l, levels.r].forEach((peak, i) => {
        const db = Math.max(FLOOR, decibels(peak));
        // up at once, down at a readable pace
        s.level[i] = Math.max(db, s.level[i] - 36 * passed);
        if (db >= s.hold[i]) {
          s.hold[i] = db;
          s.held[i] = now;
        } else if (now - s.held[i] > HOLD_MS) s.hold[i] = Math.max(FLOOR, s.hold[i] - 30 * passed);
        if (s.level[i] > FLOOR || s.hold[i] > FLOOR) moving = true;
        if (peak >= CLIP) setClipped(true);
        s.max = Math.max(s.max, decibels(peak));
        const x = i * 8;
        ctx.fillStyle = 'rgba(255,255,255,0.08)';
        ctx.fillRect(x, top, 6, bottom - top);
        ctx.fillStyle = colours;
        ctx.fillRect(x, y(s.level[i]), 6, bottom - y(s.level[i]));
        if (s.hold[i] > FLOOR) ctx.fillRect(x, Math.round(y(s.hold[i])), 6, 2);
      });
      ctx.fillStyle = '#6c7382';
      ctx.font = '8.5px "RS RobotoMono-500", ui-monospace, monospace';
      ctx.textBaseline = 'middle';
      ctx.textAlign = 'left';
      let last = -Infinity;
      for (const db of MARKS) {
        const py = y(db);
        if (py - last < 11) continue;
        last = py;
        ctx.fillRect(15, Math.round(py), 2, 1);
        ctx.fillText(String(Math.abs(db)), 19, py);
      }
      if (readout.current) {
        readout.current.textContent = s.max > FLOOR ? (s.max > -0.05 ? '0.0' : s.max.toFixed(1)) : '−∞';
      }
      if (playing || moving) raf = requestAnimationFrame(tick);
    };
    state.current.at = performance.now();
    tick();
    // a scrub while paused is heard shortly after the playhead has moved
    const late = playing ? undefined : setTimeout(() => {
      cancelAnimationFrame(raf);
      tick();
    }, 60);
    return () => {
      clearTimeout(late);
      cancelAnimationFrame(raf);
    };
  }, [playing, playhead, size]);

  return (
    <div className="meter" aria-label="Sound level">
      <button
        type="button"
        className={`clip-light${clipped ? ' on' : ''}`}
        aria-label={clipped ? 'The sound clipped. Click to reset' : 'Clipping light'}
        data-tip={clipped ? 'The sound reached full scale. Turn it down; click to reset.' : 'Lights up when the sound clips'}
        data-side="top"
        onClick={(e) => {
          setClipped(false);
          state.current.max = -Infinity;
          e.currentTarget.blur();
        }}
      />
      <canvas ref={canvas} role="img" aria-label="Level in decibels" />
      <span ref={readout} className="meter-peak" data-tip="Highest peak since playback started, in dB">
        −∞
      </span>
    </div>
  );
}
