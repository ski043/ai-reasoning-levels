// The audio mixer. The preview (Web Audio) and the export (ffmpeg input) both
// call it on the same 48 kHz PCM, so they produce the same samples.
import type { AudioItem, Item, MediaLookup, ProjectData } from './types.ts';
import { clamp, itemDuration, itemEnd, speedOf, transitionWindows } from './timeline.ts';

export const RATE = 48000;
/** Waveform peaks per second of source audio. */
export const PEAK_RATE = 100;

export interface Segment {
  id: string;
  mediaId: string;
  speed: number;
  /** Audible range on the timeline, seconds. */
  from: number;
  to: number;
  /** Own range of the item, for fades. */
  start: number;
  end: number;
  /** Position in the (speed-adjusted) source at `start`, seconds. */
  offset: number;
  volume: number;
  fadeIn: number;
  fadeOut: number;
  pan: number;
  duck: number;
  crossIn?: [number, number];
  crossOut?: [number, number];
}

export function audioSegments(p: ProjectData, media: MediaLookup): Segment[] {
  const segs: Segment[] = [];
  const windows = transitionWindows(p);
  const add = (item: Item & { mediaId?: string }, duck: number): Segment | null => {
    const m = item.mediaId ? media(item.mediaId) : undefined;
    if (!m || !m.hasAudio || item.muted || !(item.volume > 0)) return null;
    const speed = speedOf(item);
    const seg: Segment = {
      id: item.id, mediaId: m.id, speed,
      from: item.start, to: itemEnd(item), start: item.start, end: itemEnd(item),
      offset: item.in / speed, volume: item.volume, fadeIn: item.fadeIn || 0, fadeOut: item.fadeOut || 0,
      pan: item.pan ?? 0, duck,
    };
    segs.push(seg);
    return seg;
  };
  for (const c of p.clips) {
    const seg = add(c, 0);
    if (!seg) continue;
    const incoming = windows.find((w) => w.to.id === c.id);
    const outgoing = windows.find((w) => w.from?.id === c.id);
    if (incoming) {
      seg.crossIn = [incoming.start, incoming.end];
      seg.from = Math.max(incoming.start, seg.start - seg.offset);
    }
    if (outgoing) {
      seg.crossOut = [outgoing.start, outgoing.end];
      seg.to = outgoing.end;
    }
  }
  for (const a of p.audio) add(a, (a as AudioItem).duck ?? 0);
  for (const o of p.overlays ?? []) if ((o.kind ?? 'media') === 'media') add(o, 0);
  return segs;
}

export const DUCK_RATE = 20;

/** Where speech or other clip sound is present, 0..1 at DUCK_RATE per second. */
export function duckEnvelope(p: ProjectData, segments: Segment[], peaks: (mediaId: string) => Uint8Array | null): Float32Array {
  const total = Math.max(0, ...segments.map((s) => s.to));
  const n = Math.ceil(total * DUCK_RATE) + 2;
  const active = new Uint8Array(n);
  for (const s of segments) {
    if (s.duck > 0) continue;
    const pk = peaks(s.mediaId);
    if (!pk) continue;
    const a = Math.max(0, Math.floor(s.from * DUCK_RATE));
    const b = Math.min(n - 1, Math.ceil(s.to * DUCK_RATE));
    for (let i = a; i <= b; i++) {
      const t = i / DUCK_RATE;
      const src = (s.offset + (t - s.start)) * s.speed;
      const j = Math.floor(src * PEAK_RATE);
      let max = 0;
      for (let k = j; k < j + PEAK_RATE / DUCK_RATE; k++) if (k >= 0 && k < pk.length && pk[k] > max) max = pk[k];
      if ((max / 255) * s.volume > 0.05) active[i] = 1;
    }
  }
  const env = new Float32Array(n);
  // Look ahead a little so the music is already down when the voice starts.
  const ahead = Math.round(0.2 * DUCK_RATE);
  const hold = Math.round(0.45 * DUCK_RATE);
  let level = 0;
  let held = 0;
  for (let i = 0; i < n; i++) {
    let on = false;
    for (let k = i; k <= Math.min(n - 1, i + ahead); k++) if (active[k]) { on = true; break; }
    if (on) held = hold;
    const target = on || held-- > 0 ? 1 : 0;
    level = target > level ? Math.min(target, level + 1 / (0.2 * DUCK_RATE)) : Math.max(target, level - 1 / (0.6 * DUCK_RATE));
    env[i] = level;
  }
  return env;
}

/** Fills `out` with interleaved stereo frames of one speed-adjusted source. */
export type ReadPcm = (mediaId: string, speed: number, fromFrame: number, frames: number, out: Int16Array) => void;

const HALF_PI = Math.PI / 2;

function limit(x: number): number {
  const a = x < 0 ? -x : x;
  if (a <= 0.9) return x;
  const y = 0.9 + 0.1 * Math.tanh((a - 0.9) / 0.1);
  return x < 0 ? -y : y;
}

export function mix(
  out: Float32Array, startFrame: number, segments: Segment[], read: ReadPcm,
  duck: Float32Array | null, master = 1,
): Float32Array {
  const frames = out.length / 2;
  out.fill(0);
  let buf = new Int16Array(out.length);
  for (const s of segments) {
    const first = Math.max(startFrame, Math.round(s.from * RATE));
    const last = Math.min(startFrame + frames, Math.round(s.to * RATE));
    if (last <= first) continue;
    const count = last - first;
    const startSample = Math.round(s.start * RATE);
    const srcFrame = Math.round(s.offset * RATE) + (first - startSample);
    const part = buf.subarray(0, count * 2);
    part.fill(0);
    read(s.mediaId, s.speed, srcFrame, count, part);
    const len = s.end - s.start;
    const left = s.pan > 0 ? 1 - s.pan : 1;
    const right = s.pan < 0 ? 1 + s.pan : 1;
    const base = first - startFrame;
    for (let i = 0; i < count; i++) {
      const t = (first + i) / RATE;
      let g = s.volume;
      const local = clamp(t - s.start, 0, len);
      if (s.fadeIn > 0 && local < s.fadeIn) g *= local / s.fadeIn;
      if (s.fadeOut > 0 && len - local < s.fadeOut) g *= (len - local) / s.fadeOut;
      if (s.crossIn && t < s.crossIn[1]) g *= Math.sin(HALF_PI * clamp((t - s.crossIn[0]) / (s.crossIn[1] - s.crossIn[0]), 0, 1));
      if (s.crossOut && t > s.crossOut[0]) g *= Math.cos(HALF_PI * clamp((t - s.crossOut[0]) / (s.crossOut[1] - s.crossOut[0]), 0, 1));
      // Very short ramps at the cut points avoid clicks.
      const edge = Math.min(t - s.from, s.to - t) * RATE;
      if (edge < 96) g *= Math.max(0, edge / 96);
      if (s.duck > 0 && duck) {
        const x = t * DUCK_RATE;
        const j = Math.floor(x);
        const a = duck[j] ?? 0;
        const b = duck[j + 1] ?? a;
        g *= 1 - s.duck * (a + (b - a) * (x - j));
      }
      out[(base + i) * 2] += (part[i * 2] / 32768) * g * left;
      out[(base + i) * 2 + 1] += (part[i * 2 + 1] / 32768) * g * right;
    }
  }
  for (let i = 0; i < out.length; i++) out[i] = limit(out[i] * master);
  return out;
}

export { itemDuration };
