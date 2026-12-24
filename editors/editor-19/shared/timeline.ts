// Pure timeline maths shared by the preview, the export renderer and the server.
import type { Clip, Item, MediaLookup, Overlay, ProjectData, TransitionType, Visual } from './types.ts';

export const EPS = 1e-6;
export const clamp = (v: number, lo: number, hi: number) => (v < lo ? lo : v > hi ? hi : v);

export const speedOf = (it: { speed?: number }) => (it.speed && it.speed > 0 ? it.speed : 1);
export const itemDuration = (it: Item) => (it.out - it.in) / speedOf(it);
export const itemEnd = (it: Item) => it.start + itemDuration(it);

export function projectDuration(p: ProjectData): number {
  let d = 0;
  for (const c of p.clips) d = Math.max(d, itemEnd(c));
  for (const a of p.audio) d = Math.max(d, itemEnd(a));
  for (const t of p.titles) d = Math.max(d, t.end);
  for (const o of p.overlays ?? []) d = Math.max(d, itemEnd(o));
  for (const c of p.captions ?? []) d = Math.max(d, c.end);
  return d;
}

export function frameCount(p: ProjectData): number {
  return Math.max(0, Math.ceil(projectDuration(p) * p.fps - 1e-3));
}

/** Linear fade factor for time t (timeline seconds) on an item. */
export function fadeAt(it: Item, t: number): number {
  const d = itemDuration(it);
  const local = t - it.start;
  let g = 1;
  if (it.fadeIn > 0 && local < it.fadeIn) g *= clamp(local / it.fadeIn, 0, 1);
  if (it.fadeOut > 0 && d - local < it.fadeOut) g *= clamp((d - local) / it.fadeOut, 0, 1);
  return g;
}

/** Position in the source file for timeline time t. `limit` is the file length. */
export function sourceTime(it: Item, t: number, limit: number | null): number {
  const s = it.in + (t - it.start) * speedOf(it);
  return clamp(s, 0, limit == null ? Number.MAX_VALUE : Math.max(0, limit - 1e-3));
}

export interface Placement {
  x: number;
  y: number;
  scale: number;
  rotation: number;
  opacity: number;
}

const smooth = (u: number) => u * u * (3 - 2 * u);

/** Transform of a visual item at `local` seconds after its start, with keyframes. */
export function placementAt(v: Visual, local: number): Placement {
  const base: Placement = {
    x: v.x ?? 0.5,
    y: v.y ?? 0.5,
    scale: v.scale ?? 1,
    rotation: v.rotation ?? 0,
    opacity: v.opacity ?? 1,
  };
  const kf = v.keyframes;
  if (!kf || kf.length === 0) return base;
  const sorted = [...kf].sort((a, b) => a.t - b.t);
  for (const key of ['x', 'y', 'scale', 'rotation', 'opacity'] as const) {
    const pts = sorted.filter((k) => k[key] !== undefined);
    if (pts.length === 0) continue;
    if (local <= pts[0].t) base[key] = pts[0][key]!;
    else if (local >= pts[pts.length - 1].t) base[key] = pts[pts.length - 1][key]!;
    else {
      let i = 0;
      while (local > pts[i + 1].t) i++;
      const a = pts[i];
      const b = pts[i + 1];
      const u = smooth((local - a.t) / Math.max(EPS, b.t - a.t));
      base[key] = a[key]! + (b[key]! - a[key]!) * u;
    }
  }
  return base;
}

export const sortedClips = (p: ProjectData): Clip[] => [...p.clips].sort((a, b) => a.start - b.start);

export interface TransitionWindow {
  type: TransitionType;
  from: Clip | null;
  to: Clip;
  start: number;
  end: number;
}

export function transitionWindows(p: ProjectData): TransitionWindow[] {
  const clips = sortedClips(p);
  const out: TransitionWindow[] = [];
  const frame = 1 / p.fps;
  for (let i = 0; i < clips.length; i++) {
    const to = clips[i];
    const tr = to.transition;
    if (!tr || !(tr.duration > 0)) continue;
    const prev = i > 0 ? clips[i - 1] : null;
    const adjacent = prev && Math.abs(itemEnd(prev) - to.start) <= frame + EPS;
    if (adjacent) {
      const d = Math.min(tr.duration, itemDuration(prev), itemDuration(to));
      out.push({ type: tr.type, from: prev, to, start: to.start - d / 2, end: to.start + d / 2 });
    } else {
      const d = Math.min(tr.duration, itemDuration(to));
      out.push({ type: tr.type, from: null, to, start: to.start, end: to.start + d });
    }
  }
  return out;
}

export interface SourceRef {
  key: string;
  mediaId: string;
  sourceTime: number;
  clip: Clip | Overlay;
}

export interface FrameState {
  transition: { type: TransitionType; progress: number; from: Clip | null; to: Clip } | null;
  clip: Clip | null;
  overlays: Overlay[];
}

export function activeAt(p: ProjectData, t: number, windows = transitionWindows(p)): FrameState {
  const state: FrameState = { transition: null, clip: null, overlays: [] };
  const win = windows.find((w) => t >= w.start - EPS && t < w.end - EPS);
  if (win) {
    state.transition = {
      type: win.type,
      progress: clamp((t - win.start) / (win.end - win.start), 0, 1),
      from: win.from,
      to: win.to,
    };
  } else {
    for (const c of p.clips) {
      if (t >= c.start - EPS && t < itemEnd(c) - EPS) {
        state.clip = c;
        break;
      }
    }
  }
  state.overlays = (p.overlays ?? [])
    .filter((o) => t >= o.start - EPS && t < itemEnd(o) - EPS)
    .sort((a, b) => (a.track ?? 1) - (b.track ?? 1));
  return state;
}

/** Every picture source needed to draw time t. */
export function sourcesAt(p: ProjectData, t: number, media: MediaLookup, windows = transitionWindows(p)): SourceRef[] {
  const s = activeAt(p, t, windows);
  const refs: SourceRef[] = [];
  const add = (prefix: string, clip: Clip | Overlay) => {
    const m = clip.mediaId ? media(clip.mediaId) : undefined;
    if (!m || m.type === 'audio') return;
    refs.push({
      key: prefix + clip.id,
      mediaId: m.id,
      sourceTime: m.type === 'image' ? 0 : sourceTime(clip, t, m.duration),
      clip,
    });
  };
  if (s.transition) {
    if (s.transition.from) add('c:', s.transition.from);
    add('c:', s.transition.to);
  } else if (s.clip) add('c:', s.clip);
  for (const o of s.overlays) if ((o.kind ?? 'media') === 'media') add('o:', o);
  return refs;
}

export function formatTime(s: number, fps = 30, frames = true): string {
  if (!isFinite(s) || s < 0) s = 0;
  const total = Math.floor(s * fps + 1e-4);
  const f = total % Math.round(fps);
  const sec = Math.floor(total / Math.round(fps));
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const ss = sec % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${h ? h + ':' : ''}${pad(m)}:${pad(ss)}${frames ? ':' + pad(f) : ''}`;
}
