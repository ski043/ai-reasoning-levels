import type { Project } from '../../../shared/types.ts';
import { formatTime, itemDuration, speedOf, transitionWindows } from '../../../shared/timeline.ts';
import { PEAK_RATE } from '../../../shared/audio.ts';
import * as ops from '../ops.ts';
import { image, peaks } from '../engine/assets.ts';
import { mediaById } from '../store.ts';
import { DRAWN, HEADER, RULER, rowOf, type Layout } from './timeline-model.ts';

export interface View {
  pps: number;
  scrollX: number;
  scrollY: number;
  width: number;
  height: number;
}

export interface Extras {
  playhead: number;
  snapLine: number | null;
  marquee: { x0: number; y0: number; x1: number; y1: number } | null;
  drop: { x: number; y: number; h: number; w: number } | null;
}

export const xOf = (v: View, t: number) => HEADER + t * v.pps - v.scrollX;
export const tOf = (v: View, x: number) => (x - HEADER + v.scrollX) / v.pps;

const COLORS: Record<ops.Kind, [string, string]> = {
  clip: ['#2b3a55', '#5b7fc4'], overlay: ['#3b2f57', '#9a7be0'], audio: ['#17423a', '#35b596'],
  title: ['#5a3420', '#e8884f'], caption: ['#55491c', '#d5b53d'], marker: ['#000', '#fff'],
};

function roundRect(c: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r = 5) {
  c.beginPath();
  c.roundRect(x, y, w, h, Math.min(r, w / 2, h / 2));
}

function wave(c: CanvasRenderingContext2D, pk: Uint8Array, it: any, x: number, w: number, top: number, h: number, v: View, color: string) {
  const speed = speedOf(it);
  const from = Math.max(x, HEADER);
  const to = Math.min(x + w, v.width);
  c.fillStyle = color;
  const perPx = (speed / v.pps) * PEAK_RATE;
  const vol = it.muted ? 0 : it.volume;
  for (let px = Math.floor(from); px < to; px++) {
    const i = it.in * PEAK_RATE + (px - x) * perPx;
    let max = 0;
    for (let k = Math.floor(i); k < i + Math.max(1, perPx); k++) if (pk[k] > max) max = pk[k];
    // A square-root scale keeps quiet sound visible.
    const bar = Math.min(1, Math.sqrt((max / 255) * vol)) * h;
    c.fillRect(px, top + h - bar, 1, Math.max(0.5, bar));
  }
}

function filmstrip(c: CanvasRenderingContext2D, it: any, x: number, w: number, top: number, h: number, v: View) {
  const m = mediaById(it.mediaId);
  const t = m?.thumbs;
  if (!m || !t) return;
  const sheet = image(`/api/media/${m.id}/thumbs`);
  if (!sheet) return;
  const tile = (h * t.width) / t.height;
  const speed = speedOf(it);
  const first = Math.max(0, Math.floor((HEADER - x) / tile));
  for (let i = first; x + i * tile < Math.min(x + w, v.width); i++) {
    const src = m.type === 'image' ? 0 : it.in + ((i * tile + tile / 2) / v.pps) * speed;
    const index = Math.min(t.count - 1, Math.max(0, Math.floor(src / t.interval)));
    c.drawImage(sheet, (index % t.cols) * t.width, Math.floor(index / t.cols) * t.height, t.width, t.height, x + i * tile, top, tile, h);
  }
}

export function draw(c: CanvasRenderingContext2D, p: Project, l: Layout, v: View, selection: Set<ops.Ref>, extra: Extras) {
  const { width, height } = v;
  c.clearRect(0, 0, width, height);
  c.fillStyle = '#121317';
  c.fillRect(0, 0, width, height);
  c.font = '11px cl-inter, system-ui, sans-serif';
  c.textBaseline = 'middle';

  c.save();
  c.beginPath();
  c.rect(0, RULER, width, height - RULER);
  c.clip();
  c.translate(0, -v.scrollY);
  for (const r of l.rows) {
    c.fillStyle = r.type === 'main' ? '#1a1c23' : '#16181d';
    c.fillRect(HEADER, r.y, width - HEADER, r.h);
  }

  c.save();
  c.beginPath();
  c.rect(HEADER, 0, width - HEADER, l.height + height);
  c.clip();
  for (const kind of DRAWN) {
    for (const it of ops.listOf({ ...p }, kind)) {
      const row = rowOf(l, kind, it);
      if (!row) continue;
      const x = xOf(v, it.start);
      const w = Math.max(3, (ops.endOf(kind, it) - it.start) * v.pps);
      if (x + w < HEADER || x > width) continue;
      const y = row.y, h = row.h;
      const chosen = selection.has(ops.ref(kind, it.id));
      const [bg, fg] = COLORS[kind];
      c.save();
      roundRect(c, x + 0.5, y, w - 1, h);
      c.fillStyle = bg;
      c.fill();
      c.clip();
      const m = it.mediaId ? mediaById(it.mediaId) : undefined;
      let label = '';
      if (kind === 'title' || kind === 'caption') label = it.text.replace(/\n/g, ' ');
      else if (kind === 'overlay' && it.kind && it.kind !== 'media') label = it.kind === 'rect' ? 'Rectangle' : it.kind === 'ellipse' ? 'Circle' : it.kind === 'arrow' ? 'Arrow' : it.kind === 'blur' ? 'Blur area' : 'Pixelate area';
      else label = m?.name ?? 'Missing file';
      if (kind === 'clip' || (kind === 'overlay' && m)) {
        const strip = kind === 'clip' && m?.hasAudio ? h - 26 : h;
        filmstrip(c, it, x, w, y, strip, v);
        if (kind === 'clip' && m?.hasAudio) {
          const pk = m.status === 'ready' ? peaks(m.id) : null;
          c.fillStyle = '#10222c';
          c.fillRect(x, y + h - 26, w, 26);
          if (pk) wave(c, pk, it, x, w, y + h - 25, 25, v, it.muted ? '#56606b' : '#4cc3e0');
        }
      }
      if (kind === 'audio' && m) {
        const pk = m.status === 'ready' ? peaks(m.id) : null;
        if (pk) wave(c, pk, it, x, w, y + 2, h - 3, v, it.muted ? '#56606b' : '#3fd0a8');
      }
      // Label on a small backing so it reads over pictures.
      const name = label + (it.speed && it.speed !== 1 ? `  ${it.speed}×` : '') + (it.muted ? '  (muted)' : '');
      const lx = Math.max(x, HEADER) + 6;
      if (w > 24) {
        const tw = Math.min(c.measureText(name).width, x + w - lx - 4);
        c.fillStyle = 'rgba(8,9,12,.55)';
        if (tw > 0 && (kind === 'clip' || kind === 'overlay')) c.fillRect(lx - 3, y + 3, tw + 6, 15);
        c.fillStyle = '#f2f3f5';
        c.fillText(name, lx, y + (h <= 26 ? h / 2 : 11));
      }
      // Fades.
      if (it.fadeIn > 0 || it.fadeOut > 0) {
        c.fillStyle = 'rgba(0,0,0,.45)';
        const a = it.fadeIn * v.pps, b = it.fadeOut * v.pps;
        if (a > 0) { c.beginPath(); c.moveTo(x, y); c.lineTo(x + a, y); c.lineTo(x, y + h); c.fill(); }
        if (b > 0) { c.beginPath(); c.moveTo(x + w, y); c.lineTo(x + w - b, y); c.lineTo(x + w, y + h); c.fill(); }
      }
      if (it.keyframes?.length) {
        c.fillStyle = '#ffe14d';
        for (const k of it.keyframes) {
          const kx = x + k.t * v.pps;
          c.beginPath(); c.moveTo(kx, y + h - 8); c.lineTo(kx + 3.5, y + h - 4.5); c.lineTo(kx, y + h - 1); c.lineTo(kx - 3.5, y + h - 4.5); c.fill();
        }
      }
      // Volume line for selected sounding items.
      if (chosen && m?.hasAudio && (kind === 'audio' || kind === 'clip')) {
        const top = kind === 'clip' ? y + h - 26 : y + 2;
        const hh = kind === 'clip' ? 26 : h - 3;
        const vy = top + hh - (it.volume / 2) * hh;
        c.strokeStyle = '#ffe14d';
        c.lineWidth = 1.5;
        c.beginPath(); c.moveTo(x, vy); c.lineTo(x + w, vy); c.stroke();
      }
      c.restore();
      roundRect(c, x + 0.5, y + 0.5, w - 1, h - 1);
      c.strokeStyle = chosen ? '#ff7a4d' : fg;
      c.lineWidth = chosen ? 2 : 1;
      c.stroke();
      if (chosen && w > 14) {
        c.fillStyle = '#ff7a4d';
        c.fillRect(x + 1, y + h / 2 - 9, 4, 18);
        c.fillRect(x + w - 5, y + h / 2 - 9, 4, 18);
        if (kind !== 'title' && kind !== 'caption') {
          for (const fx of [x + it.fadeIn * v.pps, x + w - it.fadeOut * v.pps]) {
            c.beginPath(); c.arc(Math.min(x + w - 6, Math.max(x + 6, fx)), y + 6, 4.5, 0, Math.PI * 2);
            c.fillStyle = '#fff'; c.fill(); c.strokeStyle = '#ff7a4d'; c.lineWidth = 1.5; c.stroke();
          }
        }
      }
    }
  }
  // Transitions sit across the cut.
  const main = l.rows.find((r) => r.type === 'main')!;
  for (const w of transitionWindows(p)) {
    const x = xOf(v, w.start);
    const ww = Math.max(10, (w.end - w.start) * v.pps);
    roundRect(c, x, main.y + 20, ww, 30, 4);
    c.fillStyle = 'rgba(255,255,255,.82)';
    c.fill();
    c.fillStyle = '#20232b';
    c.beginPath();
    c.moveTo(x + ww / 2 - 6, main.y + 29); c.lineTo(x + ww / 2, main.y + 35); c.lineTo(x + ww / 2 - 6, main.y + 41);
    c.moveTo(x + ww / 2 + 6, main.y + 29); c.lineTo(x + ww / 2, main.y + 35); c.lineTo(x + ww / 2 + 6, main.y + 41);
    c.fill();
  }
  if (!p.clips.length) {
    c.fillStyle = '#6b7080';
    c.fillText('Drag media here to start your video', HEADER + 16, main.y + main.h / 2);
  }
  if (extra.drop) {
    c.fillStyle = 'rgba(255,122,77,.28)';
    c.strokeStyle = '#ff7a4d';
    roundRect(c, extra.drop.x, extra.drop.y, extra.drop.w, extra.drop.h);
    c.fill();
    c.stroke();
  }
  c.restore();

  // Track names.
  c.fillStyle = '#121317';
  c.fillRect(0, 0, HEADER, l.height + v.scrollY);
  c.fillStyle = '#8b90a0';
  for (const r of l.rows) if (r.label) c.fillText(r.label, 12, r.y + r.h / 2);
  c.restore();

  // Scroll position, when there are more tracks than fit.
  if (l.height > height) {
    const room = height - RULER;
    const all = l.height - RULER;
    c.fillStyle = 'rgba(255,255,255,.28)';
    roundRect(c, width - 7, RULER + (v.scrollY / all) * room, 4, (room / all) * room, 2);
    c.fill();
  }

  // Ruler.
  c.fillStyle = '#181a20';
  c.fillRect(0, 0, width, RULER);
  const steps = [1 / p.fps, 2 / p.fps, 5 / p.fps, 10 / p.fps, 0.5, 1, 2, 5, 10, 15, 30, 60, 120, 300, 600, 1200, 3600];
  const major = steps.find((s) => s * v.pps >= 72) ?? 3600;
  const first = Math.max(0, Math.floor(tOf(v, HEADER) / major));
  c.strokeStyle = '#3a3e4a';
  c.fillStyle = '#9aa0b0';
  c.lineWidth = 1;
  for (let i = first; ; i++) {
    const t = i * major;
    const x = Math.round(xOf(v, t)) + 0.5;
    if (x > width) break;
    for (let k = 0; k < 5; k++) {
      const mx = Math.round(xOf(v, t + (major * k) / 5)) + 0.5;
      if (mx >= HEADER) { c.beginPath(); c.moveTo(mx, RULER - (k ? 4 : 9)); c.lineTo(mx, RULER); c.stroke(); }
    }
    if (x >= HEADER) c.fillText(formatTime(t + 1e-6, p.fps, major < 1), x + 4, 9);
  }
  for (const m of p.markers ?? []) {
    const x = xOf(v, m.t);
    if (x < HEADER || x > width) continue;
    c.fillStyle = selection.has(ops.ref('marker', m.id)) ? '#ff7a4d' : (m.color ?? '#46d3a0');
    c.beginPath(); c.moveTo(x - 5, 12); c.lineTo(x + 5, 12); c.lineTo(x + 5, 20); c.lineTo(x, RULER); c.lineTo(x - 5, 20); c.fill();
  }
  c.fillStyle = '#181a20';
  c.fillRect(0, 0, HEADER, RULER);

  if (extra.snapLine !== null) {
    const x = Math.round(xOf(v, extra.snapLine)) + 0.5;
    c.strokeStyle = '#ffe14d';
    c.beginPath(); c.moveTo(x, RULER); c.lineTo(x, height); c.stroke();
  }
  const px = Math.round(xOf(v, extra.playhead)) + 0.5;
  if (px >= HEADER && px <= width) {
    c.strokeStyle = '#ff5a36';
    c.lineWidth = 1.5;
    c.beginPath(); c.moveTo(px, 4); c.lineTo(px, height); c.stroke();
    c.fillStyle = '#ff5a36';
    c.beginPath(); c.moveTo(px - 6, 0); c.lineTo(px + 6, 0); c.lineTo(px + 6, 8); c.lineTo(px, 15); c.lineTo(px - 6, 8); c.fill();
  }
  if (extra.marquee) {
    const m = extra.marquee;
    c.fillStyle = 'rgba(122,162,255,.15)';
    c.strokeStyle = '#7aa2ff';
    c.lineWidth = 1;
    c.fillRect(m.x0, m.y0, m.x1 - m.x0, m.y1 - m.y0);
    c.strokeRect(m.x0, m.y0, m.x1 - m.x0, m.y1 - m.y0);
  }
  void itemDuration;
}
