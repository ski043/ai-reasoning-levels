// The audio mixer. The browser plays its output and the server encodes its output,
// from the same 48 kHz PCM, with the same gain curves.

import {
  AUDIO_RATE,
  type AudioClip,
  type AudioFx,
  type Clip,
  type Keyframe,
  type Project,
  anySolo,
  audioTrackKey,
  clamp,
  endOf,
  fadeFactor,
  keyframeValue,
  overlayTrackKey,
  projectDuration,
  speedOf,
  trackState,
} from './model.ts';
import { type MediaMap, transitionWindows } from './evaluate.ts';

/** A processed copy of a media file's sound: time-stretched and/or with effects. */
export interface AudioVariant {
  mediaId: string;
  /** Pitch-preserving speed already applied to the file; 1 means none. */
  stretch: number;
  fx?: AudioFx;
}

export function fxKey(fx: AudioFx | undefined): string {
  if (!fx) return '';
  const parts: string[] = [];
  if (fx.denoise && fx.denoise > 0) parts.push(`dn${Math.round(clamp(fx.denoise, 0, 1) * 100)}`);
  if (fx.voice) parts.push('voice');
  if (fx.preset) parts.push(fx.preset);
  return parts.join('-');
}

export function variantKey(v: AudioVariant): string {
  const fx = fxKey(v.fx);
  const stretch = Math.abs(v.stretch - 1) > 1e-4 ? `s${Math.round(v.stretch * 10000)}` : '';
  return [stretch, fx].filter(Boolean).join('-') || 'base';
}

export interface AudioSegment {
  itemId: string;
  variant: AudioVariant;
  key: string;
  /** Timeline sample range [from, to). */
  from: number;
  to: number;
  /** Variant sample at timeline sample n is src0 + (n - base) * rate. */
  base: number;
  src0: number;
  rate: number;
  volume: number;
  keyframes?: Keyframe[];
  itemStart: number;
  itemEnd: number;
  fadeIn: number;
  fadeOut: number;
  /** Equal-power cross-fades, in seconds. */
  crossIn?: [number, number];
  crossOut?: [number, number];
  pan: number;
  /** How much this is lowered under speech, 0..1. */
  duck: number;
  speech: boolean;
}

export interface AudioPlan {
  segments: AudioSegment[];
  master: number;
  /** Total length in samples. */
  length: number;
}

interface Placed {
  item: Clip | AudioClip;
  trackKey: string;
  speech: boolean;
  duck: number;
  crossIn?: [number, number];
  crossOut?: [number, number];
}

export function planAudio(project: Project, media: MediaMap): AudioPlan {
  const placed: Placed[] = [];
  const windows = transitionWindows(project.clips);
  for (const clip of project.clips) {
    const incoming = windows.find((w) => w.clip === clip);
    const outgoing = windows.find((w) => w.prev === clip);
    placed.push({
      item: clip,
      trackKey: 'main',
      speech: true,
      duck: 0,
      crossIn: incoming ? [incoming.from, incoming.to] : undefined,
      crossOut: outgoing ? [outgoing.from, outgoing.to] : undefined,
    });
  }
  for (const clip of project.overlays ?? []) {
    placed.push({ item: clip, trackKey: overlayTrackKey(clip.track), speech: true, duck: 0 });
  }
  for (const a of project.audio) {
    placed.push({
      item: a,
      trackKey: audioTrackKey(a.track),
      // A video's sound or a voice-over counts as speech; music and effects do not.
      speech: a.role === 'voice' || (!a.role && media.get(a.mediaId)?.type === 'video'),
      duck: clamp(a.duck ?? 0, 0, 1),
    });
  }

  const solo = anySolo(project);
  const segments: AudioSegment[] = [];
  for (const p of placed) {
    const item = p.item;
    const m = media.get(item.mediaId);
    const track = trackState(project, p.trackKey);
    if (!m || !m.hasAudio || item.muted || track.muted || (solo && !track.solo)) continue;
    const speed = speedOf(item);
    const stretch = item.preservePitch === false ? 1 : speed;
    const variant: AudioVariant = { mediaId: item.mediaId, stretch, fx: fxKey(item.fx) ? item.fx : undefined };
    const rate = speed / stretch;
    const start = item.start;
    const end = endOf(item);
    const base = Math.round(start * AUDIO_RATE);
    const src0 = item.reversed
      ? Math.round((item.out / stretch) * AUDIO_RATE) - 1
      : Math.round((item.in / stretch) * AUDIO_RATE);
    const from = p.crossIn ? p.crossIn[0] : start;
    const to = p.crossOut ? p.crossOut[1] : end;
    segments.push({
      itemId: item.id,
      variant,
      key: `${item.mediaId}:${variantKey(variant)}`,
      from: Math.max(0, Math.round(from * AUDIO_RATE)),
      to: Math.round(to * AUDIO_RATE),
      base,
      src0,
      rate: item.reversed ? -rate : rate,
      volume: clamp(item.volume, 0, 2) * (track.volume ?? 1),
      keyframes: item.keyframes?.volume,
      itemStart: start,
      itemEnd: end,
      fadeIn: item.fadeIn,
      fadeOut: item.fadeOut,
      crossIn: p.crossIn,
      crossOut: p.crossOut,
      pan: 'pan' in item ? clamp((item as AudioClip).pan ?? 0, -1, 1) : 0,
      duck: p.duck,
      speech: p.speech,
    });
  }
  return { segments, master: clamp(project.masterVolume ?? 1, 0, 4), length: Math.round(projectDuration(project) * AUDIO_RATE) };
}

/** Gain of a segment at timeline sample n, without ducking. */
export function segmentGain(s: AudioSegment, n: number): number {
  const t = n / AUDIO_RATE;
  let g = s.keyframes ? clamp(keyframeValue(s.keyframes, t - s.itemStart, s.volume), 0, 2) : s.volume;
  // Fades belong to the item; outside its own range (cross-fade handles) they stay at their ends.
  if (s.fadeIn > 0 || s.fadeOut > 0) {
    g *= fadeFactor(clamp(t, s.itemStart, s.itemEnd), s.itemStart, s.itemEnd, s.fadeIn, s.fadeOut);
  }
  if (s.crossIn && t < s.crossIn[1]) {
    const q = clamp((t - s.crossIn[0]) / (s.crossIn[1] - s.crossIn[0]), 0, 1);
    g *= Math.sin((q * Math.PI) / 2);
  }
  if (s.crossOut && t > s.crossOut[0]) {
    const q = clamp((t - s.crossOut[0]) / (s.crossOut[1] - s.crossOut[0]), 0, 1);
    g *= Math.cos((q * Math.PI) / 2);
  }
  return g;
}

const CURVE_STEP = AUDIO_RATE / 100;

/**
 * How strongly speech is heard over time (100 values a second, 0..1), used to lower music.
 * peaks(mediaId) holds the loudest sample of every 10 ms of a file, 0..255.
 */
export function speechCurve(plan: AudioPlan, peaks: (mediaId: string) => Uint8Array | null): Float32Array | null {
  if (!plan.segments.some((s) => s.duck > 0)) return null;
  const n = Math.ceil(plan.length / CURVE_STEP) + 1;
  const raw = new Float32Array(n);
  for (const s of plan.segments) {
    if (!s.speech || s.duck > 0) continue;
    const p = peaks(s.variant.mediaId);
    if (!p) continue;
    const a = Math.floor(s.from / CURVE_STEP);
    const b = Math.min(n, Math.ceil(s.to / CURVE_STEP));
    for (let i = a; i < b; i++) {
      const at = i * CURVE_STEP;
      const src = s.src0 + (at - s.base) * s.rate;
      const sourceSeconds = (src / AUDIO_RATE) * s.variant.stretch;
      const level = ((p[Math.floor(sourceSeconds * 100)] ?? 0) / 255) * segmentGain(s, at);
      if (level > 0.07) raw[i] = 1;
    }
  }
  // Start lowering shortly before the words and recover slowly after them.
  const held = new Float32Array(n);
  let last = -1e9;
  for (let i = 0; i < n; i++) {
    if (raw[i]) last = i;
    if (i - last <= 55) held[i] = 1;
  }
  last = 1e9;
  for (let i = n - 1; i >= 0; i--) {
    if (raw[i]) last = i;
    if (last - i <= 18) held[i] = 1;
  }
  const curve = new Float32Array(n);
  let sum = 0;
  const half = 12;
  for (let i = -half; i < n; i++) {
    if (i + half < n) sum += held[i + half]!;
    if (i - half - 1 >= 0) sum -= held[i - half - 1]!;
    if (i >= 0) curve[i] = sum / (2 * half + 1);
  }
  return curve;
}

/** Fill out (interleaved stereo) with variant samples [start, start+count); zeros where there is nothing. */
export type SampleReader = (segment: AudioSegment, start: number, count: number, out: Int16Array) => void;

export function softClip(x: number): number {
  const a = Math.abs(x);
  if (a <= 0.95) return x;
  return Math.sign(x) * (0.95 + 0.05 * Math.tanh((a - 0.95) / 0.05));
}

const BLOCK = 32;

export function mixAudio(plan: AudioPlan, start: number, count: number, read: SampleReader, curve: Float32Array | null): Float32Array {
  const out = new Float32Array(count * 2);
  for (const s of plan.segments) {
    const a = Math.max(start, s.from);
    const b = Math.min(start + count, s.to);
    if (b <= a) continue;
    const p0 = s.src0 + (a - s.base) * s.rate;
    const p1 = s.src0 + (b - 1 - s.base) * s.rate;
    const lo = Math.floor(Math.min(p0, p1));
    const hi = Math.ceil(Math.max(p0, p1)) + 1;
    const buf = new Int16Array((hi - lo + 1) * 2);
    read(s, lo, hi - lo + 1, buf);
    const panL = s.pan === 0 ? 1 : Math.cos(((s.pan + 1) * Math.PI) / 4) * Math.SQRT2;
    const panR = s.pan === 0 ? 1 : Math.sin(((s.pan + 1) * Math.PI) / 4) * Math.SQRT2;

    const gainAt = (n: number) => {
      let g = segmentGain(s, n);
      if (curve && s.duck > 0) g *= 1 - s.duck * (curve[Math.floor(n / CURVE_STEP)] ?? 0);
      return g / 32768;
    };
    for (let block = a; block < b; block += BLOCK) {
      const end = Math.min(b, block + BLOCK);
      const g0 = gainAt(block);
      const g1 = gainAt(end - 1);
      const span = Math.max(1, end - 1 - block);
      for (let n = block; n < end; n++) {
        const g = g0 + ((g1 - g0) * (n - block)) / span;
        const pos = s.src0 + (n - s.base) * s.rate - lo;
        const i = Math.floor(pos);
        const f = pos - i;
        let l = buf[i * 2]!;
        let r = buf[i * 2 + 1]!;
        if (f > 1e-6) {
          l += (buf[i * 2 + 2]! - l) * f;
          r += (buf[i * 2 + 3]! - r) * f;
        }
        const o = (n - start) * 2;
        out[o]! += l * g * panL;
        out[o + 1]! += r * g * panR;
      }
    }
  }
  const master = plan.master;
  for (let i = 0; i < out.length; i++) out[i] = softClip(out[i]! * master);
  return out;
}
