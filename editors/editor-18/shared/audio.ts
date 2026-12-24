/**
 * The audio mixer. The preview and the export both build the same plan and
 * call `mix`, so they sound the same sample for sample.
 */
import type { AudioItem, Clip, Media, ProjectData } from './types.ts';
import { SAMPLE_RATE, clamp, cuts, itemDuration, itemEnd, itemSpeed, keyed } from './timeline.ts';

export const PEAKS_PER_SECOND = 100;

export interface Segment {
  key: string;
  itemId: string;
  mediaId: string;
  variant: string; // which processed version of the media's sound
  from: number; // timeline seconds where the segment is audible
  to: number;
  start: number; // timeline start of the item
  end: number;
  offset: number; // position in the variant's sound at `start`, seconds
  volume: number;
  keyframes?: { t: number; v: number }[];
  fadeIn: number;
  fadeOut: number;
  xIn: [number, number] | null; // crossfade window
  xOut: [number, number] | null;
  duck: boolean;
}

export function variantKey(it: Clip | AudioItem): string {
  const s = Math.round(itemSpeed(it) * 1000) / 1000;
  return `s${s}-d${it.denoise ? 1 : 0}-e${it.enhance ? 1 : 0}`;
}

export function audioPlan(p: ProjectData, media: (id: string) => Media | undefined): Segment[] {
  const out: Segment[] = [];
  const add = (it: Clip | AudioItem, key: string, ext?: { xIn?: [number, number]; xOut?: [number, number] }) => {
    const m = media(it.mediaId);
    if (!m || !m.hasAudio || it.muted || (it as Clip).freezeAt != null) return;
    const end = itemEnd(it);
    out.push({
      key: `${key}:${it.id}`, itemId: it.id, mediaId: it.mediaId, variant: variantKey(it),
      from: ext?.xIn ? ext.xIn[0] : it.start, to: ext?.xOut ? ext.xOut[1] : end,
      start: it.start, end, offset: it.in / itemSpeed(it),
      volume: it.volume, keyframes: it.keyframes?.volume, fadeIn: it.fadeIn, fadeOut: it.fadeOut,
      xIn: ext?.xIn ?? null, xOut: ext?.xOut ?? null, duck: !!it.duck,
    });
  };
  if (!p.tracks?.v1?.muted) {
    const tr = cuts(p.clips);
    for (const c of p.clips) {
      const before = tr.find((x) => x.b === c), after = tr.find((x) => x.a === c);
      add(c, 'v1', {
        xIn: before ? [before.from, before.to] : undefined,
        xOut: after ? [after.from, after.to] : undefined,
      });
    }
  }
  for (const c of p.overlays ?? []) if (!p.tracks?.[`v${(c.lane ?? 1) + 1}`]?.muted) add(c, 'ov');
  for (const a of p.audio) if (!p.tracks?.[`a${(a.lane ?? 0) + 1}`]?.muted) add(a, 'au');
  return out;
}

function baseGain(s: Segment, t: number): number {
  const local = t - s.start;
  let g = s.keyframes?.length ? keyed(s.keyframes, local, s.volume) : s.volume;
  if (s.fadeIn > 0) g *= clamp(local / s.fadeIn, 0, 1);
  if (s.fadeOut > 0) g *= clamp((s.end - t) / s.fadeOut, 0, 1);
  if (s.xIn && t < s.xIn[1]) g *= Math.sin((clamp((t - s.xIn[0]) / (s.xIn[1] - s.xIn[0]), 0, 1) * Math.PI) / 2);
  if (s.xOut && t > s.xOut[0]) g *= Math.cos((clamp((t - s.xOut[0]) / (s.xOut[1] - s.xOut[0]), 0, 1) * Math.PI) / 2);
  return g;
}

export const DUCK_STEP = 0.02;
const DUCK_LEVEL = 0.22;

/**
 * Gain curve for items that lower themselves while others are talking.
 * `peak` returns the loudness (0..1) of a segment's media at a time in the variant.
 */
export function duckCurve(plan: Segment[], peak: (s: Segment, at: number) => number): Float32Array | null {
  if (!plan.some((s) => s.duck)) return null;
  const end = Math.max(0, ...plan.map((s) => s.to));
  const n = Math.ceil(end / DUCK_STEP) + 1;
  const active = new Uint8Array(n);
  for (const s of plan) {
    if (s.duck) continue;
    for (let i = Math.max(0, Math.floor(s.from / DUCK_STEP)); i < Math.min(n, Math.ceil(s.to / DUCK_STEP)); i++) {
      const t = i * DUCK_STEP;
      const g = baseGain(s, t);
      if (g <= 0) continue;
      const at = s.offset + (t - s.start);
      let p = 0;
      for (let k = 0; k < 2; k++) p = Math.max(p, peak(s, at + k * 0.01));
      if (p * g > 0.06) active[i] = 1;
    }
  }
  const hold = Math.round(0.45 / DUCK_STEP), look = Math.round(0.2 / DUCK_STEP);
  const target = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    if (!active[i]) continue;
    target.fill(1, Math.max(0, i - look), Math.min(n, i + hold));
  }
  const out = new Float32Array(n);
  let g = 1;
  const down = (1 - DUCK_LEVEL) / (0.18 / DUCK_STEP), up = (1 - DUCK_LEVEL) / (0.6 / DUCK_STEP);
  for (let i = 0; i < n; i++) {
    const goal = target[i] ? DUCK_LEVEL : 1;
    g = goal < g ? Math.max(goal, g - down) : Math.min(goal, g + up);
    out[i] = g;
  }
  return out;
}

export function gainAt(s: Segment, t: number, duck: Float32Array | null): number {
  let g = baseGain(s, t);
  if (s.duck && duck) {
    const x = clamp(t / DUCK_STEP, 0, duck.length - 1), i = Math.floor(x);
    g *= duck[i] + (duck[Math.min(duck.length - 1, i + 1)] - duck[i]) * (x - i);
  }
  return g;
}

/** Returns interleaved stereo 16 bit samples [first, first+count) of a variant, zero outside the file. */
export type PcmReader = (s: Segment, first: number, count: number) => Int16Array | null;

const BLOCK = 64;

/** Mixes `count` stereo samples starting at timeline sample `first` into `out` (interleaved). */
export function mix(plan: Segment[], read: PcmReader, duck: Float32Array | null, first: number, count: number, out: Float32Array, master = 1): void {
  out.fill(0, 0, count * 2);
  for (const s of plan) {
    const a = Math.max(first, Math.ceil(s.from * SAMPLE_RATE - 1e-6));
    const b = Math.min(first + count, Math.ceil(s.to * SAMPLE_RATE - 1e-6));
    if (b <= a) continue;
    const shift = Math.round((s.offset - s.start) * SAMPLE_RATE);
    const pcm = read(s, a + shift, b - a);
    if (!pcm) continue;
    for (let blockStart = Math.floor(a / BLOCK) * BLOCK; blockStart < b; blockStart += BLOCK) {
      // gain is evaluated on a fixed grid, so the result does not depend on how blocks are requested
      const g0 = gainAt(s, clamp(blockStart / SAMPLE_RATE, s.from, s.to), duck) * master;
      const g1 = gainAt(s, clamp((blockStart + BLOCK) / SAMPLE_RATE, s.from, s.to), duck) * master;
      const lo = Math.max(a, blockStart), hi = Math.min(b, blockStart + BLOCK);
      for (let i = lo; i < hi; i++) {
        const g = (g0 + ((g1 - g0) * (i - blockStart)) / BLOCK) / 32768;
        const o = (i - first) * 2, j = (i - a) * 2;
        out[o] += pcm[j] * g;
        out[o + 1] += pcm[j + 1] * g;
      }
    }
  }
  for (let i = 0; i < count * 2; i++) {
    if (out[i] > 1) out[i] = 1;
    else if (out[i] < -1) out[i] = -1;
  }
}

export const audioDuration = (it: AudioItem) => itemDuration(it);
