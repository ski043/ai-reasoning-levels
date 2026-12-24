// Everything about *when*: frame grid, keyframes, transitions and sound levels.
// Preview and export both run this exact code.
import type { Clip, Key, KeyProp, Kind, Media, MediaMap, Placed, Project, Shape, Title, AudioFx } from './types.ts';

export const RATE = 48000;

export const num = (v: unknown, d: number, lo = -Infinity, hi = Infinity) =>
  typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d;
export const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
export const lerp = (a: number, b: number, p: number) => a + (b - a) * p;

const NTSC: [number, number][] = [[23.976, 24000], [29.97, 30000], [59.94, 60000], [47.952, 48000], [119.88, 120000]];
export function rate(fps: number): { value: number; text: string } {
  for (const [f, n] of NTSC) if (Math.abs(fps - f) < 0.006) return { value: n / 1001, text: `${n}/1001` };
  if (Number.isInteger(fps)) return { value: fps, text: String(fps) };
  return { value: Math.round(fps * 1000) / 1000, text: `${Math.round(fps * 1000)}/1000` };
}

export const speedOf = (c: { speed?: number }) => num(c.speed, 1, 0.05, 32);
export const clipLength = (c: Clip) => (c.out - c.in) / speedOf(c);
export const clipEnd = (c: Clip) => c.start + clipLength(c);
export function endOf(it: Clip | Title | Shape | { end: number }): number {
  return 'end' in it ? it.end : clipEnd(it);
}

export function projectDuration(p: Project): number {
  let d = 0;
  for (const c of p.clips) d = Math.max(d, clipEnd(c));
  for (const c of p.audio) d = Math.max(d, clipEnd(c));
  for (const c of p.overlays ?? []) d = Math.max(d, clipEnd(c));
  for (const c of p.titles) d = Math.max(d, c.end);
  for (const c of p.shapes ?? []) d = Math.max(d, c.end);
  for (const c of p.captions ?? []) d = Math.max(d, c.end);
  return d;
}

// ---- easing and keyframes
export const easeInOut = (p: number) => (p < 0.5 ? 4 * p * p * p : 1 - Math.pow(-2 * p + 2, 3) / 2);
export const easeOut = (p: number) => 1 - Math.pow(1 - p, 3);
export const easeBack = (p: number) => 1 + 2.70158 * Math.pow(p - 1, 3) + 1.70158 * Math.pow(p - 1, 2);

export function keyValue(keys: Key[] | undefined, t: number, base: number): number {
  if (!keys || !keys.length) return base;
  if (t <= keys[0].t) return keys[0].v;
  for (let i = 1; i < keys.length; i++) {
    const a = keys[i - 1], b = keys[i];
    if (t < b.t) {
      if (a.e === 'hold') return a.v;
      const p = (t - a.t) / Math.max(1e-6, b.t - a.t);
      return lerp(a.v, b.v, a.e === 'linear' ? p : easeInOut(p));
    }
  }
  return keys[keys.length - 1].v;
}
export const PROP_DEFAULT: Record<KeyProp, number> = { x: 0.5, y: 0.5, scale: 1, rotation: 0, opacity: 1 };
/** Value of an animatable property `t` seconds after the item starts. */
export const propAt = (it: Placed, prop: KeyProp, t: number) =>
  num(keyValue(it.keys?.[prop], t, num(it[prop], PROP_DEFAULT[prop])), PROP_DEFAULT[prop], -1e4, 1e4);

/** Fade level between 0 and 1. */
export function fadeAt(t: number, len: number, fi: number, fo: number): number {
  let g = 1;
  if (fi > 0) g = Math.min(g, clamp(t / fi, 0, 1));
  if (fo > 0) g = Math.min(g, clamp((len - t) / fo, 0, 1));
  return g;
}

// ---- compiled timeline
export interface Junction { type: string; f0: number; f1: number; other: Entry }
export interface Entry {
  kind: Exclude<Kind, 'audio'>;
  item: any;
  media?: Media;
  /** nominal frames */ s0: number; s1: number;
  /** drawn frames, longer than nominal when a transition reaches past a cut */ f0: number; f1: number;
  tin?: Junction; tout?: Junction;
  z: number;
}
export interface Sound {
  item: Clip; media: Media; main: boolean;
  start: number; end: number;
  /** time range that is heard, with transition handles */ a: number; b: number;
  xin?: [number, number]; xout?: [number, number];
  key: string; gain: number; pan: number;
}
export interface Compiled {
  fps: number; frames: number; duration: number;
  main: Entry[]; upper: Entry[]; captions: Entry[]; sounds: Sound[]; master: number;
}

export const laneKey = (kind: Kind, track?: number) =>
  kind === 'clip' ? 'v0' : kind === 'audio' ? `a${track ?? 1}` : kind === 'caption' ? 'cc' : `v${track ?? 1}`;

export function audioKey(c: Clip): string {
  const s = speedOf(c), a: AudioFx = c.afx ?? {};
  const parts: string[] = [];
  if (Math.abs(s - 1) > 1e-6) parts.push(`s${+s.toFixed(4)}${c.keepPitch === false ? 'r' : ''}`);
  if (num(a.denoise, 0, 0, 1) > 0) parts.push(`n${num(a.denoise, 0, 0, 1).toFixed(2)}`);
  if (a.voice === true) parts.push('v');
  if (a.level === true) parts.push('l');
  if (num(a.bass, 0, -15, 15)) parts.push(`b${num(a.bass, 0, -15, 15).toFixed(1)}`);
  if (num(a.treble, 0, -15, 15)) parts.push(`t${num(a.treble, 0, -15, 15).toFixed(1)}`);
  if (typeof a.effect === 'string' && /^(deep|high|robot|phone|echo|hall|muffled|radio)$/.test(a.effect)) parts.push(`e${a.effect}`);
  return parts.length ? parts.join('_') : 'base';
}

const cache = new WeakMap<Project, { media: MediaMap; c: Compiled }>();
export function compile(p: Project, media: MediaMap): Compiled {
  const hit = cache.get(p);
  if (hit && hit.media === media) return hit.c;
  const fps = rate(p.fps).value;
  const F = (t: number) => Math.round(t * fps + 1e-6);
  const lanes = p.lanes ?? {};
  const main: Entry[] = [];
  const sounds: Sound[] = [];
  const sorted = [...p.clips].sort((a, b) => a.start - b.start);
  const v0 = lanes.v0 ?? {};
  for (const c of sorted) {
    const m = media.get(c.mediaId);
    const s0 = F(c.start), s1 = F(clipEnd(c));
    main.push({ kind: 'clip', item: c, media: m, s0, s1, f0: s0, f1: s1, z: 0 });
  }
  for (let i = 1; i < main.length; i++) {
    const a = main[i - 1], b = main[i], tr = (b.item as Clip).transition;
    if (!tr || tr.type === 'none' || Math.abs(a.s1 - b.s0) > 1) continue;
    const h = Math.round(Math.min(num(tr.duration, 0, 0, 10) * fps / 2, (a.s1 - a.s0) / 2, (b.s1 - b.s0) / 2));
    if (h < 1) continue;
    const f0 = b.s0 - h, f1 = b.s0 + h;
    a.f1 = f1; b.f0 = f0;
    a.tout = { type: tr.type, f0, f1, other: b };
    b.tin = { type: tr.type, f0, f1, other: a };
  }
  const master = num(p.masterVolume, 1, 0, 2);
  const addSound = (c: Clip, isMain: boolean, muted: boolean, e?: Entry) => {
    const m = media.get(c.mediaId);
    if (!m || !m.hasAudio || muted || c.muted || (num(c.volume, 1) <= 0 && !c.volumeKeys?.length)) return;
    const start = c.start, end = clipEnd(c), sp = speedOf(c);
    const s: Sound = { item: c, media: m, main: isMain, start, end, a: start, b: end, key: audioKey(c), gain: num(c.volume, 1, 0, 2), pan: num(c.pan, 0, -1, 1) };
    if (e?.tin) { s.a = Math.max(e.tin.f0 / fps, start - c.in / sp); s.xin = [e.tin.f0 / fps, e.tin.f1 / fps]; }
    if (e?.tout) { s.b = Math.min(e.tout.f1 / fps, end + ((m.duration ?? 0) - c.out) / sp); s.xout = [e.tout.f0 / fps, e.tout.f1 / fps]; }
    sounds.push(s);
  };
  for (const e of main) addSound(e.item, true, !!v0.muted, e);
  for (const c of p.overlays ?? []) addSound(c, false, !!lanes[laneKey('overlay', c.track)]?.muted);
  for (const c of p.audio) addSound(c, false, !!lanes[laneKey('audio', c.track)]?.muted);

  const upper: Entry[] = [];
  const add = (kind: Entry['kind'], it: any, start: number, end: number, dz: number) => {
    if (it.hidden || (it.track != null && lanes[laneKey(kind, it.track)]?.hidden)) return;
    const s0 = F(start), s1 = F(end);
    upper.push({ kind, item: it, media: kind === 'overlay' ? media.get(it.mediaId) : undefined, s0, s1, f0: s0, f1: s1, z: num(it.track, dz) });
  };
  for (const c of p.overlays ?? []) add('overlay', c, c.start, clipEnd(c), 1);
  for (const s of p.shapes ?? []) add('shape', s, s.start, s.end, 500);
  for (const t of p.titles) add('title', t, t.start, t.end, 1000);
  upper.sort((a, b) => a.z - b.z);
  const captions: Entry[] = [];
  if (!p.captionStyle?.hidden && !lanes.cc?.hidden) for (const c of p.captions ?? []) {
    const s0 = F(c.start), s1 = F(c.end);
    captions.push({ kind: 'caption', item: c, s0, s1, f0: s0, f1: s1, z: 1e6 });
  }
  const duration = projectDuration(p);
  const c: Compiled = {
    fps, duration, frames: F(duration), main: v0.hidden ? [] : main.filter((e) => !e.item.hidden),
    upper, captions, sounds, master,
  };
  cache.set(p, { media, c });
  return c;
}

/** Where in the source file an entry is at a timeline frame. */
export function sourceTime(e: Entry, frame: number, fps: number): number {
  const c = e.item as Clip;
  if (!e.media || e.media.type === 'image') return 0;
  return clamp(c.in + ((frame - e.s0) / fps) * speedOf(c), 0, Math.max(0, (e.media.duration ?? 0) - 0.001));
}

export function activeMedia(c: Compiled, frame: number): Entry[] {
  const r: Entry[] = [];
  for (const e of c.main) if (e.media && frame >= e.f0 && frame < e.f1) r.push(e);
  for (const e of c.upper) if (e.kind === 'overlay' && e.media && frame >= e.f0 && frame < e.f1) r.push(e);
  return r;
}

export function gainAt(s: Sound, t: number): number {
  const c = s.item, len = s.end - s.start, k = t - s.start;
  let g = s.gain;
  if (c.volumeKeys?.length) g *= clamp(keyValue(c.volumeKeys, k, 1), 0, 4);
  const fi = num(c.fadeIn, 0, 0), fo = num(c.fadeOut, 0, 0);
  if (fi > 0 || fo > 0) g *= fadeAt(k, len, fi, fo);
  if (s.xin) g *= clamp((t - s.xin[0]) / (s.xin[1] - s.xin[0]), 0, 1);
  if (s.xout) g *= clamp((s.xout[1] - t) / (s.xout[1] - s.xout[0]), 0, 1);
  return g;
}

/** Copies stereo 16-bit samples of a sound's processed file. Returns false when they are not there yet. */
export type PcmReader = (s: Sound, from: number, count: number) => Int16Array | null;
const STEP = 240; // levels are computed every 5 ms and are straight lines in between

/** Mixes `n` stereo samples, starting at timeline sample `from`, into `out` (interleaved). */
export function mix(c: Compiled, from: number, n: number, read: PcmReader, out: Float32Array): boolean {
  out.fill(0, 0, n * 2);
  let complete = true;
  for (const s of c.sounds) {
    const a = Math.round(s.a * RATE), b = Math.round(s.b * RATE);
    const lo = Math.max(from, a), hi = Math.min(from + n, b);
    if (hi <= lo) continue;
    const sp = speedOf(s.item);
    const src = Math.round((s.item.in / sp) * RATE) + (lo - Math.round(s.start * RATE));
    const pcm = read(s, Math.max(0, src), hi - lo);
    if (!pcm) { complete = false; continue; }
    const l = (s.pan > 0 ? 1 - s.pan : 1) * c.master / 32768, r = (s.pan < 0 ? 1 + s.pan : 1) * c.master / 32768;
    let i = lo, j = 0;
    while (i < hi) {
      const g0i = Math.floor(i / STEP) * STEP, end = Math.min(hi, g0i + STEP);
      const g0 = gainAt(s, g0i / RATE), g1 = gainAt(s, (g0i + STEP) / RATE), d = (g1 - g0) / STEP;
      let g = g0 + d * (i - g0i);
      for (; i < end; i++, j += 2, g += d) {
        const o = (i - from) * 2;
        if (j + 1 >= pcm.length) continue;
        out[o] += pcm[j] * g * l;
        out[o + 1] += pcm[j + 1] * g * r;
      }
    }
  }
  for (let i = 0; i < n * 2; i++) { const v = out[i]; if (v > 1) out[i] = 1; else if (v < -1) out[i] = -1; }
  return complete;
}

export function timecode(t: number, fps: number): string {
  const r = Math.round(fps), f = Math.max(0, Math.round(t * fps));
  const s = Math.floor(f / r), p = (v: number) => String(v).padStart(2, '0');
  return `${p(Math.floor(s / 3600))}:${p(Math.floor(s / 60) % 60)}:${p(s % 60)}:${p(f % r)}`;
}
