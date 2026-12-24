// The audio mixer. The preview mixes with it in the browser and the export mixes
// with it on the server, reading the same decoded PCM, so both sound the same.
import type { AudioClip, Clip, ProjectData } from './model.ts';
import { transitionWindows } from './layers.ts';
import { clamp, clipDuration, fadeEnvelope, keyframeValue, speedOf } from './time.ts';

export const SAMPLE_RATE = 48000;

export interface MediaAudioInfo {
  hasAudio: boolean;
  duration: number | null;
  /** LUFS. */
  loudness?: number | null;
  /** Loud stretches of the file in seconds, for ducking. */
  activity?: [number, number][];
}

/** A processed copy of a file's sound (tempo change, cleanup). */
export interface AudioVariant {
  tempo?: number;
  denoise?: boolean;
  voice?: boolean;
}

export function variantKey(v: AudioVariant): string {
  const parts: string[] = [];
  if (v.tempo && Math.abs(v.tempo - 1) > 1e-3) parts.push(`t${v.tempo.toFixed(3)}`);
  if (v.denoise) parts.push('dn');
  if (v.voice) parts.push('vx');
  return parts.join('-');
}

export function parseVariant(key: string): AudioVariant {
  const v: AudioVariant = {};
  for (const part of key.split('-')) {
    if (part === 'dn') v.denoise = true;
    else if (part === 'vx') v.voice = true;
    else if (/^t\d+(\.\d+)?$/.test(part)) v.tempo = clamp(Number(part.slice(1)), 0.05, 20);
  }
  return v;
}

export interface Voice {
  itemId: string;
  mediaId: string;
  variant: string;
  /** Timeline seconds during which it can be heard. */
  from: number;
  to: number;
  /** Timeline time of the clip start, and the file position (seconds) there. */
  origin: number;
  position: number;
  /** File seconds per timeline second (negative when reversed). */
  rate: number;
  pan: number;
  duck: boolean;
  gain: (t: number) => number;
}

interface TransitionEnvelope {
  inFrom?: number;
  inTo?: number;
  outFrom?: number;
  outTo?: number;
}

function voiceFor(
  p: ProjectData,
  item: Clip | AudioClip,
  media: MediaAudioInfo,
  trackKey: string,
  env: TransitionEnvelope,
): Voice | null {
  if (!media.hasAudio || item.muted || p.tracks?.[trackKey]?.muted) return null;
  const speed = speedOf(item);
  const keep = item.preservePitch !== false && Math.abs(speed - 1) > 1e-3;
  const variant = variantKey({ tempo: keep ? speed : 1, denoise: item.denoise, voice: item.voice });
  const tempo = keep ? speed : 1;
  const sourceStart = item.reversed ? item.out : item.in;
  const rate = (item.reversed ? -1 : 1) * (keep ? 1 : speed);
  const duration = clipDuration(item);
  let base = 1;
  if (item.normalize && media.loudness != null && isFinite(media.loudness)) {
    base = clamp(Math.pow(10, (-16 - media.loudness) / 20), 0.1, 6);
  }
  base *= p.master?.volume ?? 1;
  const from = env.inFrom ?? item.start;
  const to = env.outTo ?? item.start + duration;
  const gain = (t: number): number => {
    const local = clamp(t - item.start, 0, duration);
    let g = base * keyframeValue(item.keyframes?.volume, local, item.volume);
    g *= fadeEnvelope(local, duration, item.fadeIn, item.fadeOut);
    // Equal-power crossfade across transitions.
    if (env.inTo !== undefined && env.inFrom !== undefined && t < env.inTo) {
      g *= Math.sin(clamp((t - env.inFrom) / (env.inTo - env.inFrom), 0, 1) * (Math.PI / 2));
    }
    if (env.outFrom !== undefined && env.outTo !== undefined && t > env.outFrom) {
      g *= Math.cos(clamp((t - env.outFrom) / (env.outTo - env.outFrom), 0, 1) * (Math.PI / 2));
    }
    return g;
  };
  return {
    itemId: item.id,
    mediaId: item.mediaId,
    variant,
    from,
    to,
    origin: item.start,
    position: sourceStart / tempo,
    rate,
    pan: clamp(item.pan ?? 0, -1, 1),
    duck: 'duck' in item ? !!item.duck : false,
    gain,
  };
}

export function buildVoices(p: ProjectData, media: (id: string) => MediaAudioInfo | undefined): Voice[] {
  const voices: Voice[] = [];
  const windows = transitionWindows(p);
  const add = (item: Clip | AudioClip, key: string, env: TransitionEnvelope = {}) => {
    const m = media(item.mediaId);
    if (!m) return;
    const v = voiceFor(p, item, m, key, env);
    if (v) voices.push(v);
  };
  if (!p.tracks?.main?.hidden) {
    for (const clip of p.clips) {
      const env: TransitionEnvelope = {};
      const incoming = windows.find((w) => w.to.id === clip.id);
      const outgoing = windows.find((w) => w.from.id === clip.id);
      if (incoming) {
        env.inFrom = incoming.frameFrom / p.fps;
        env.inTo = incoming.frameTo / p.fps;
      }
      if (outgoing) {
        env.outFrom = outgoing.frameFrom / p.fps;
        env.outTo = outgoing.frameTo / p.fps;
      }
      add(clip, 'main', env);
    }
  }
  for (const clip of p.overlays ?? []) {
    if (!p.tracks?.[`v${clip.track ?? 1}`]?.hidden) add(clip, `v${clip.track ?? 1}`);
  }
  for (const a of p.audio) add(a, `a${a.track ?? 0}`);
  return voices;
}

/** A sound that is turned all the way down must not lower the music. */
function heard(v: Voice, from: number, to: number): boolean {
  for (let t = from; t < to; t += 0.1) if (v.gain(t) > 0.02) return true;
  return v.gain((from + to) / 2) > 0.02;
}

/** Where the non-ducked voices are loud, on the timeline. */
function speechRanges(voices: Voice[], media: (id: string) => MediaAudioInfo | undefined): [number, number][] {
  const ranges: [number, number][] = [];
  for (const v of voices) {
    if (v.duck) continue;
    const activity = media(v.mediaId)?.activity;
    if (!activity) continue;
    const tempo = parseVariant(v.variant).tempo ?? 1;
    for (const [s, e] of activity) {
      let a = v.origin + (s / tempo - v.position) / v.rate;
      let b = v.origin + (e / tempo - v.position) / v.rate;
      if (a > b) [a, b] = [b, a];
      a = Math.max(a, v.from);
      b = Math.min(b, v.to);
      if (b > a && heard(v, a, b)) ranges.push([a, b]);
    }
  }
  ranges.sort((x, y) => x[0] - y[0]);
  const merged: [number, number][] = [];
  for (const r of ranges) {
    const last = merged[merged.length - 1];
    if (last && r[0] - last[1] < 0.8) last[1] = Math.max(last[1], r[1]);
    else merged.push([r[0], r[1]]);
  }
  return merged;
}

const ATTACK = 0.25;
const RELEASE = 0.6;

export function duckingCurve(
  p: ProjectData,
  voices: Voice[],
  media: (id: string) => MediaAudioInfo | undefined,
): (t: number) => number {
  if (!voices.some((v) => v.duck)) return () => 1;
  const ranges = speechRanges(voices, media);
  const amount = clamp(p.duckAmount ?? 0.72, 0, 1);
  return (t: number) => {
    // Binary search for the first range that ends after t - RELEASE.
    let lo = 0;
    let hi = ranges.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (ranges[mid][1] + RELEASE <= t) lo = mid + 1;
      else hi = mid;
    }
    const r = ranges[lo];
    if (!r || t < r[0] - ATTACK) return 1;
    let k = 1;
    if (t < r[0]) k = (t - (r[0] - ATTACK)) / ATTACK;
    else if (t > r[1]) k = 1 - (t - r[1]) / RELEASE;
    return 1 - amount * clamp(k, 0, 1);
  };
}

/**
 * Returns `count` stereo frames (interleaved) of a variant starting at frame
 * `start`; frames outside the file are zero. Null when not loaded yet.
 */
export type PcmReader = (mediaId: string, variant: string, start: number, count: number) => Int16Array | null;

const GAIN_STEP = 64;

export function softClip(x: number): number {
  if (x > 0.9) return 0.9 + 0.1 * Math.tanh((x - 0.9) / 0.1);
  if (x < -0.9) return -0.9 - 0.1 * Math.tanh((-x - 0.9) / 0.1);
  return x;
}

/** Mixes `frames` stereo frames starting at timeline sample `start`. */
export function mix(voices: Voice[], duck: (t: number) => number, start: number, frames: number, read: PcmReader): Float32Array {
  const out = new Float32Array(frames * 2);
  const end = start + frames;
  for (const v of voices) {
    const first = Math.max(start, Math.ceil(v.from * SAMPLE_RATE - 1e-6));
    const last = Math.min(end, Math.ceil(v.to * SAMPLE_RATE - 1e-6));
    if (last <= first) continue;
    const originSample = v.origin * SAMPLE_RATE;
    const base = v.position * SAMPLE_RATE;
    const posAt = (n: number) => base + (n - originSample) * v.rate;
    const a = posAt(first);
    const b = posAt(last - 1);
    const readFrom = Math.floor(Math.min(a, b)) - 1;
    const readCount = Math.ceil(Math.max(a, b)) + 2 - readFrom;
    const pcm = read(v.mediaId, v.variant, readFrom, readCount);
    if (!pcm) continue;
    const gainAt = (n: number) => {
      const t = n / SAMPLE_RATE;
      return v.gain(t) * (v.duck ? duck(t) : 1);
    };
    const left = v.pan > 0 ? 1 - v.pan : 1;
    const right = v.pan < 0 ? 1 + v.pan : 1;
    // Gain is sampled on a fixed grid so the result does not depend on block size.
    let grid = Math.floor(first / GAIN_STEP) * GAIN_STEP;
    let g0 = gainAt(grid);
    let g1 = gainAt(grid + GAIN_STEP);
    for (let n = first; n < last; n++) {
      if (n >= grid + GAIN_STEP) {
        grid += GAIN_STEP;
        g0 = g1;
        g1 = gainAt(grid + GAIN_STEP);
      }
      const g = g0 + ((g1 - g0) * (n - grid)) / GAIN_STEP;
      if (g === 0) continue;
      const pos = posAt(n) - readFrom;
      let i = Math.floor(pos);
      let f = pos - i;
      if (f > 0.999) {
        i += 1;
        f = 0;
      } else if (f < 0.001) f = 0;
      if (i < 0 || i + 1 >= readCount) continue;
      const k = i * 2;
      let l = pcm[k];
      let r = pcm[k + 1];
      if (f > 0) {
        l += (pcm[k + 2] - l) * f;
        r += (pcm[k + 3] - r) * f;
      }
      const o = (n - start) * 2;
      out[o] += (l / 32768) * g * left;
      out[o + 1] += (r / 32768) * g * right;
    }
  }
  for (let i = 0; i < out.length; i++) {
    const x = out[i];
    if (x > 0.9 || x < -0.9) out[i] = softClip(x);
  }
  return out;
}
