// Waveform data of files: fetched once, with smaller copies for when much of it is shown at once.
import { PEAKS_PER_SECOND } from '@shared/segments';
import { api } from '../state/api';
import { getMedia, useEditor } from '../state/store';
import { repaintMedia } from './paint';

/** Highest peak and mean loudness per bucket, 0..255 each. Level n has FACTOR^n times fewer buckets than the file. */
export interface Waveform { raw: Uint8Array; levels: Uint8Array[] }
const FACTOR = 4;

const known = new Map<string, Waveform>();
const loading = new Map<string, Promise<Waveform | null>>();

export function buildWaveform(raw: Uint8Array): Waveform {
  const levels = [raw];
  while (levels.at(-1)!.length > 2 * 512) {
    const from = levels.at(-1)!, n = from.length >> 1, out = new Uint8Array(2 * Math.ceil(n / FACTOR));
    for (let i = 0; i < out.length >> 1; i++) {
      let peak = 0, sum = 0, count = 0;
      for (let k = i * FACTOR; k < Math.min(n, (i + 1) * FACTOR); k++) { if (from[2 * k] > peak) peak = from[2 * k]; sum += from[2 * k + 1]; count++; }
      out[2 * i] = peak;
      out[2 * i + 1] = sum / count;
    }
    levels.push(out);
  }
  return { raw, levels };
}

/** Loads the waveform of a file. null when it has none or it is not ready yet. */
export function loadWaveform(mediaId: string): Promise<Waveform | null> {
  const there = known.get(mediaId);
  if (there) return Promise.resolve(there);
  if (getMedia(mediaId)?.derived.audio !== 'ready') return Promise.resolve(null);
  let job = loading.get(mediaId);
  if (!job) {
    job = api.peaks(mediaId).then((raw) => {
      const w = buildWaveform(raw);
      known.set(mediaId, w);
      loading.delete(mediaId);
      repaintMedia(mediaId);
      return w;
    }, () => {
      // The next drawing asks again.
      setTimeout(() => loading.delete(mediaId), 4000);
      return null;
    });
    loading.set(mediaId, job);
  }
  return job;
}

/** The waveform if it is there; otherwise it gets fetched and drawn as soon as it arrives. */
export function waveformOf(mediaId: string): Waveform | null {
  const there = known.get(mediaId);
  if (!there) void loadWaveform(mediaId);
  return there ?? null;
}

/** Loudest peak and mean level (0..1) between two seconds of the file, from the level that fits their distance. */
export function levelBetween(w: Waveform, from: number, to: number, out: [number, number]): void {
  const buckets = (to - from) * PEAKS_PER_SECOND;
  let level = 0, scale = PEAKS_PER_SECOND;
  while (level < w.levels.length - 1 && buckets / FACTOR ** (level + 1) >= 1) { level++; scale /= FACTOR; }
  const data = w.levels[level], n = data.length >> 1;
  const a = Math.max(0, Math.floor(from * scale)), b = Math.min(n, Math.max(a + 1, Math.ceil(to * scale)));
  let peak = 0, sum = 0;
  for (let i = a; i < b; i++) { if (data[2 * i] > peak) peak = data[2 * i]; sum += data[2 * i + 1]; }
  out[0] = peak / 255;
  out[1] = b > a ? sum / (b - a) / 255 : 0;
}

useEditor.subscribe((s, before) => {
  if (s.media === before.media) return;
  for (const [id, m] of Object.entries(s.media)) if (m.derived.audio === 'ready' && before.media[id]?.derived.audio === 'pending') repaintMedia(id);
});
