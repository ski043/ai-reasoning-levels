/**
 * The audio mixer. The preview feeds its output to Web Audio and the export
 * encodes it to AAC, so both sound the same.
 */
import type { AudioItem, Clip, MediaItem, Overlay, ProjectData } from './types.ts';
import { clamp, endOf, fadeFactor, keyValue, lengthOf, projectDuration, speedOf, transitionSpans } from './timeline.ts';
import type { MediaLookup } from './scene.ts';

export const SAMPLE_RATE = 48000;
export const DUCK_LEVEL = 0.25;
export const PEAKS_PER_SECOND = 100;

/** A version of a file's sound that the server prepares with ffmpeg. */
export interface Variant { speed: number; reverse: boolean; denoise: boolean; fx: string }

export function variantOf(item: MediaItem): Variant {
  return { speed: Math.round(speedOf(item) * 1000) / 1000, reverse: !!item.reverse, denoise: !!item.denoise, fx: item.voiceFx || '' };
}

export function variantKey(v: Variant): string {
  if (v.speed === 1 && !v.reverse && !v.denoise && !v.fx) return 'base';
  return `s${v.speed}-r${v.reverse ? 1 : 0}-d${v.denoise ? 1 : 0}-f${v.fx || 'none'}-v2`;
}

export const VOICE_FX = [
  { id: '', label: 'None' },
  { id: 'deep', label: 'Deep' },
  { id: 'high', label: 'Chipmunk' },
  { id: 'telephone', label: 'Telephone' },
  { id: 'radio', label: 'Radio' },
  { id: 'echo', label: 'Echo' },
  { id: 'hall', label: 'Big room' },
  { id: 'enhance', label: 'Voice boost' },
];

export interface AudioSegment {
  itemId: string;
  mediaId: string;
  variant: Variant;
  from: number; // timeline
  to: number;
  offset: number; // seconds into the variant at `from`
  gain: (t: number) => number;
  sourceAt: (t: number) => number; // seconds into the original file
  panL: number;
  panR: number;
  duck: boolean;
}

export function audioSegments(p: ProjectData, lookup: MediaLookup): AudioSegment[] {
  const out: AudioSegment[] = [];
  const spans = transitionSpans(p);
  const master = p.masterVolume ?? 1;
  const add = (item: Clip | Overlay | AudioItem, duck: boolean, isClip: boolean) => {
    const media = lookup(item.mediaId);
    if (!media || media.type === 'image' || !media.hasAudio || item.muted) return;
    if (item.volume <= 0 && !item.keyframes?.volume?.length) return;
    const incoming = isClip ? spans.find((s) => s.b === item) : undefined;
    const outgoing = isClip ? spans.find((s) => s.a === item) : undefined;
    const length = lengthOf(item);
    const speed = speedOf(item);
    const from = incoming ? Math.min(item.start, incoming.from) : item.start;
    const to = outgoing ? Math.max(endOf(item), outgoing.to) : endOf(item);
    const duration = media.duration ?? item.out;
    const startOffset = item.reverse ? (duration - item.out) / speed : item.in / speed;
    const fades = { fadeIn: incoming ? 0 : item.fadeIn, fadeOut: outgoing ? 0 : item.fadeOut };
    const gain = (t: number) => {
      const local = clamp(t - item.start, 0, length);
      let g = keyValue(item.keyframes?.volume, local, item.volume) * master * fadeFactor(fades, local, length);
      if (incoming && t < incoming.to) {
        const q = clamp((t - incoming.from) / (incoming.to - incoming.from), 0, 1);
        g *= incoming.a ? Math.sin((q * Math.PI) / 2) : q;
      }
      if (outgoing && t > outgoing.from) {
        const q = clamp((t - outgoing.from) / (outgoing.to - outgoing.from), 0, 1);
        g *= Math.cos((q * Math.PI) / 2);
      }
      return g;
    };
    const pan = clamp(item.pan ?? 0, -1, 1);
    out.push({
      itemId: item.id,
      mediaId: item.mediaId,
      variant: variantOf(item),
      from,
      to,
      offset: startOffset + (from - item.start),
      gain,
      sourceAt: (t) => (item.reverse ? item.out - (t - item.start) * speed : item.in + (t - item.start) * speed),
      panL: Math.min(1, 1 - pan),
      panR: Math.min(1, 1 + pan),
      duck,
    });
  };
  for (const c of p.clips) add(c, false, true);
  for (const o of p.overlays ?? []) add(o, false, false);
  for (const a of p.audio) add(a, !!a.duck, false);
  return out;
}

/**
 * How strongly ducked sounds are pushed down, one value per 10 ms from 0 to 1.
 * `peakAt` gives the loudness (0..1) of an original file at a moment.
 */
export function duckCurve(p: ProjectData, segments: AudioSegment[], peakAt: (mediaId: string, t: number) => number): Float32Array | null {
  if (!segments.some((s) => s.duck)) return null;
  const n = Math.ceil(projectDuration(p) * PEAKS_PER_SECOND) + 1;
  const active = new Uint8Array(n);
  for (const s of segments) {
    if (s.duck) continue;
    const a = Math.max(0, Math.floor(s.from * PEAKS_PER_SECOND));
    const b = Math.min(n, Math.ceil(s.to * PEAKS_PER_SECOND));
    for (let k = a; k < b; k++) {
      const t = k / PEAKS_PER_SECOND;
      if (s.gain(t) > 0.05 && peakAt(s.mediaId, s.sourceAt(t)) > 0.06) active[k] = 1;
    }
  }
  // Hold: start a little before speech and stay down over short pauses.
  const held = new Uint8Array(n);
  let last = -1e9;
  for (let k = 0; k < n; k++) { if (active[k]) last = k; if (k - last <= 50) held[k] = 1; }
  last = 1e9;
  for (let k = n - 1; k >= 0; k--) { if (active[k]) last = k; if (last - k <= 15) held[k] = 1; }
  // Smooth the edges over 400 ms.
  const prefix = new Float64Array(n + 1);
  for (let k = 0; k < n; k++) prefix[k + 1] = prefix[k]! + held[k]!;
  const curve = new Float32Array(n);
  for (let k = 0; k < n; k++) {
    const a = Math.max(0, k - 20);
    const b = Math.min(n, k + 21);
    curve[k] = (prefix[b]! - prefix[a]!) / (b - a);
  }
  return curve;
}

const BLOCK = 128;

const softClip = (x: number) => (x > 0.92 ? 0.92 + 0.08 * Math.tanh((x - 0.92) / 0.08) : x < -0.92 ? -0.92 - 0.08 * Math.tanh((-x - 0.92) / 0.08) : x);

/**
 * Mix `frames` stereo samples starting at sample `start` of the timeline.
 * `read` returns interleaved 16-bit stereo for a segment's variant, or null
 * if it is not loaded; samples outside the file must be zero.
 */
export function mixBlock(
  segments: AudioSegment[],
  start: number,
  frames: number,
  read: (seg: AudioSegment, first: number, count: number) => Int16Array | null,
  duck: Float32Array | null,
): Float32Array {
  const out = new Float32Array(frames * 2);
  const end = start + frames;
  const duckAt = (t: number) => {
    if (!duck || duck.length === 0) return 0;
    const x = clamp(t * PEAKS_PER_SECOND, 0, duck.length - 1);
    const i = Math.floor(x);
    const a = duck[i]!;
    return a + ((duck[Math.min(duck.length - 1, i + 1)]!) - a) * (x - i);
  };
  for (const s of segments) {
    const a = Math.max(start, Math.ceil(s.from * SAMPLE_RATE - 1e-6));
    const b = Math.min(end, Math.ceil(s.to * SAMPLE_RATE - 1e-6));
    if (b <= a) continue;
    const shift = Math.round((s.offset - s.from) * SAMPLE_RATE);
    const pcm = read(s, a + shift, b - a);
    if (!pcm) continue;
    const gainAt = (i: number) => {
      const t = i / SAMPLE_RATE;
      let g = s.gain(t);
      if (s.duck && duck) g *= 1 - (1 - DUCK_LEVEL) * duckAt(t);
      return g;
    };
    // Gains are evaluated on a fixed grid so that the result does not depend on block sizes.
    let grid = Math.floor(a / BLOCK) * BLOCK;
    for (; grid < b; grid += BLOCK) {
      const g0 = gainAt(grid);
      const g1 = gainAt(grid + BLOCK);
      const lo = Math.max(a, grid);
      const hi = Math.min(b, grid + BLOCK);
      for (let i = lo; i < hi; i++) {
        const g = (g0 + ((g1 - g0) * (i - grid)) / BLOCK) / 32768;
        const j = (i - a) * 2;
        const k = (i - start) * 2;
        out[k] = out[k]! + pcm[j]! * g * s.panL;
        out[k + 1] = out[k + 1]! + pcm[j + 1]! * g * s.panR;
      }
    }
  }
  for (let i = 0; i < out.length; i++) out[i] = softClip(out[i]!);
  return out;
}
