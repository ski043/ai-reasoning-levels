// Ducking: when is somebody speaking, and how far down should the music be?
// Everything is derived from the whole timeline at once, so it is the same however the
// film is rendered, and the music can start to fall just before the first word.
import type { MediaMap } from '../plan.ts';
import { clipEnd, keyframeValue, speedOf } from '../timeline.ts';
import type { AudioAnalysis, ProjectData } from '../types.ts';
import { RMS_WINDOW, SAMPLE_RATE } from '../types.ts';
import { soundItems } from './items.ts';
import type { SoundItem } from './items.ts';

export interface Span {
  from: number; // seconds
  to: number;
}

export const DUCK_ATTACK = 0.25;
export const DUCK_HOLD = 0.2;
export const DUCK_RELEASE = 0.6;

const thresholds = new WeakMap<AudioAnalysis, number>();

/** the level above which a file's 20 ms window counts as speech */
export function speechThreshold(a: AudioAnalysis): number {
  // a film with many cuts asks once per clip, and again after every edit
  let t = thresholds.get(a);
  if (t === undefined) thresholds.set(a, (t = measureThreshold(a)));
  return t;
}

/** above the recording's own noise floor, within sensible limits */
function measureThreshold(a: AudioAnalysis): number {
  const n = a.rms.length;
  if (!n) return 0.015;
  const step = Math.max(1, Math.floor(n / 5000));
  const sample: number[] = [];
  for (let i = 0; i < n; i += step) sample.push(a.rms[i]);
  sample.sort((x, y) => x - y);
  const floor = sample[Math.floor(sample.length * 0.1)];
  return Math.min(0.045, Math.max(0.015, floor * 3));
}

/**
 * Timeline spans in which one item is audibly speaking.
 * The item plays source time `inPoint` at timeline `start`, at `speed`, until `end`.
 */
export function speechSpans(
  a: AudioAnalysis,
  item: { start: number; end: number; inPoint: number; speed: number },
  gainAt: (t: number) => number,
): Span[] {
  const threshold = speechThreshold(a);
  const { start, end, inPoint, speed } = item;
  const first = Math.max(0, Math.floor(inPoint / RMS_WINDOW + 1e-6));
  const last = Math.min(a.rms.length, Math.ceil((inPoint + (end - start) * speed) / RMS_WINDOW - 1e-6));
  const out: Span[] = [];
  for (let w = first; w < last; w++) {
    const from = Math.max(start, start + (w * RMS_WINDOW - inPoint) / speed);
    const to = Math.min(end, start + ((w + 1) * RMS_WINDOW - inPoint) / speed);
    if (to <= from || a.rms[w] * gainAt((from + to) / 2) <= threshold) continue;
    const prev = out[out.length - 1];
    if (prev && from - prev.to < 1e-6) prev.to = to;
    else out.push({ from, to });
  }
  return out;
}

/** sort and join spans closer than `gap`; spans shorter than `min` are dropped */
export function mergeSpans(spans: Span[], gap: number, min = 0): Span[] {
  const sorted = [...spans].sort((a, b) => a.from - b.from);
  const out: Span[] = [];
  for (const s of sorted) {
    const last = out[out.length - 1];
    if (last && s.from <= last.to + gap) last.to = Math.max(last.to, s.to);
    else out.push({ from: s.from, to: s.to });
  }
  return out.filter((s) => s.to - s.from >= min);
}

const smooth = (p: number) => p * p * (3 - 2 * p);

/** 0 = music at full level, 1 = fully ducked. `spans` must come from mergeSpans. */
export function duckLevel(spans: Span[], t: number): number {
  // last span that starts at or before t
  let lo = 0, hi = spans.length - 1, i = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (spans[mid].from <= t) {
      i = mid;
      lo = mid + 1;
    } else hi = mid - 1;
  }
  let level = 0;
  if (i >= 0) {
    const since = t - spans[i].to - DUCK_HOLD;
    if (since <= 0) return 1;
    if (since < DUCK_RELEASE) level = smooth(1 - since / DUCK_RELEASE);
  }
  const next = spans[i + 1];
  if (next) {
    const until = next.from - t;
    if (until < DUCK_ATTACK) level = Math.max(level, smooth(1 - until / DUCK_ATTACK));
  }
  return level;
}

/**
 * The speech spans the mixer lowers music under, from the items it hears. Empty when nothing
 * is ducked: ducking off, or no music on the timeline.
 */
export function duckedSpans(
  project: ProjectData,
  items: SoundItem[],
  analysisOf: (mediaId: string) => AudioAnalysis | null,
): Span[] {
  if (!project.ducking?.enabled || !(project.ducking.amount > 0)) return [];
  const music = items.some(({ item, kind, role }) =>
    kind === 'audio' && role === 'music' && Math.round(clipEnd(item) * SAMPLE_RATE) > Math.round(item.start * SAMPLE_RATE));
  if (!music) return [];
  const spans: Span[] = [];
  for (const { item, kind, role, sourceId, offset } of items) {
    if (kind === 'audio' && role !== 'voice') continue;
    const start = item.start, end = clipEnd(item);
    // the master volume scales speech and music alike, so it has no say here
    const volumeAt = (t: number) => keyframeValue(item.keyframes?.volume, t - start, item.volume);
    const analysis = analysisOf(sourceId);
    if (analysis) spans.push(...speechSpans(analysis, { start, end, inPoint: item.in + offset, speed: speedOf(item) }, volumeAt));
    else if (role === 'voice' && item.volume > 0) spans.push({ from: start, to: end });
  }
  // short pauses between words must not let the music swell up again
  return mergeSpans(spans, DUCK_ATTACK + DUCK_HOLD, 0.06);
}

/**
 * The speech spans the mixer lowers music under, for drawing: at time t the music is at
 * `1 - amount * duckLevel(spans, t)`. `analysisOf` is asked for the files named by
 * `analysisIds(project, media)` (mixer.ts).
 */
export function duckSpans(
  project: ProjectData,
  media: MediaMap,
  analysisOf: (mediaId: string) => AudioAnalysis | null,
): Span[] {
  return duckedSpans(project, soundItems(project, media), analysisOf);
}
