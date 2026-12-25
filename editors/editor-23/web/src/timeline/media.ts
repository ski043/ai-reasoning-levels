// Pictures and waveforms the clips are drawn with, loaded on demand and kept.
import { api } from '../api.ts';
import { duckSpans } from '../../../shared/audio/duck.ts';
import type { Span } from '../../../shared/audio/duck.ts';
import { analysisIds } from '../../../shared/audio/mixer.ts';
import type { AudioAnalysis, MediaItem, ProjectData } from '../../../shared/types.ts';

interface Picture {
  img: HTMLImageElement;
  ok: boolean;
  failedAt: number;
  tries: number;
}

export interface Peaks {
  /** level n holds the maximum of 4^n base values (10 ms each) */
  levels: Uint8Array[];
}

export function buildPeaks(base: Uint8Array): Peaks {
  const levels = [base];
  while (levels[levels.length - 1].length > 4 && levels.length < 6) {
    const prev = levels[levels.length - 1];
    const next = new Uint8Array(Math.ceil(prev.length / 4));
    for (let i = 0; i < prev.length; i++) if (prev[i] > next[i >> 2]) next[i >> 2] = prev[i];
    levels.push(next);
  }
  return { levels };
}

const gains = new WeakMap<Peaks, number>();

/** how much to enlarge a file's waveform so that its speech peaks reach the top */
export function peakGain(p: Peaks): number {
  let g = gains.get(p);
  if (g === undefined) {
    const sorted = p.levels[Math.min(2, p.levels.length - 1)].slice().sort();
    const loud = (sorted[Math.floor(sorted.length * 0.98)] ?? 255) / 255;
    gains.set(p, (g = Math.min(12, 1 / Math.max(0.02, loud))));
  }
  return g;
}

/** loudest value between base positions a and b (may be fractional) */
export function peakMax(p: Peaks, a: number, b: number): number {
  let level = 0;
  while (level < p.levels.length - 1 && b - a > 8 * 4 ** level) level++;
  const data = p.levels[level];
  const scale = 4 ** level;
  const from = Math.max(0, Math.floor(a / scale));
  const to = Math.min(data.length, Math.max(from + 1, Math.ceil(b / scale)));
  let max = 0;
  for (let i = from; i < to; i++) if (data[i] > max) max = data[i];
  return max;
}

export class MediaCache {
  private pictures = new Map<string, Picture>();
  private waves = new Map<string, { data: Peaks | null; loading: boolean; failedAt: number }>();
  private changed: () => void;
  private analyses = new Map<string, { data: AudioAnalysis | null; loading: boolean; failedAt: number }>();
  private ducked: { project: ProjectData; loaded: number; spans: Span[] } | null = null;
  private loaded = 0;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private closed = false;

  constructor(changed: () => void) {
    this.changed = changed;
  }

  /** the loaded picture, or null while it is on its way */
  picture(url: string): HTMLImageElement | null {
    let e = this.pictures.get(url);
    if (e?.ok) return e.img;
    if (e && (!e.failedAt || Date.now() - e.failedAt < Math.min(30000, 1500 * e.tries))) return null;
    const img = new Image();
    e = { img, ok: false, failedAt: 0, tries: e?.tries ?? 0 };
    this.pictures.set(url, e);
    const entry = e;
    img.onload = () => {
      entry.ok = true;
      if (!this.closed) this.changed();
    };
    img.onerror = () => {
      entry.failedAt = Date.now();
      entry.tries++;
      this.retryLater(Math.min(30000, 1500 * entry.tries));
    };
    img.src = url;
    return null;
  }

  peaks(media: MediaItem): Peaks | null {
    // the waveform exists for certain once the file is ready; asking earlier is a 404
    if (!media.hasAudio || media.status !== 'ready') return null;
    let e = this.waves.get(media.id);
    if (e?.data) return e.data;
    if (e && (e.loading || Date.now() - e.failedAt < 1500)) return null;
    e = { data: null, loading: true, failedAt: 0 };
    this.waves.set(media.id, e);
    const entry = e;
    fetch(api.mediaUrl(media.id, 'peaks'))
      .then(async (r) => {
        if (!r.ok) throw new Error(String(r.status));
        entry.data = buildPeaks(new Uint8Array(await r.arrayBuffer()));
        if (!this.closed) this.changed();
      })
      .catch(() => {
        entry.failedAt = Date.now();
        this.retryLater(1600);
      })
      .finally(() => {
        entry.loading = false;
      });
    return null;
  }

  private analysis(id: string): AudioAnalysis | null {
    let e = this.analyses.get(id);
    if (e?.data) return e.data;
    if (e && (e.loading || Date.now() - e.failedAt < 3000)) return null;
    e = { data: null, loading: true, failedAt: 0 };
    this.analyses.set(id, e);
    const entry = e;
    api.analysis(id)
      .then((data) => {
        entry.data = data;
        this.loaded++;
        if (!this.closed) this.changed();
      })
      .catch(() => {
        entry.failedAt = Date.now();
        this.retryLater(3100);
      })
      .finally(() => {
        entry.loading = false;
      });
    return null;
  }

  /** when music is lowered under speech, for drawing it on the music */
  ducking(project: ProjectData, media: Record<string, MediaItem>): Span[] {
    if (!project.ducking?.enabled || !project.audio.some((a) => a.role === 'music')) return [];
    if (this.ducked?.project !== project || this.ducked.loaded !== this.loaded) {
      for (const id of analysisIds(project, media)) if (media[id]?.status === 'ready') this.analysis(id);
      this.ducked = { project, loaded: this.loaded, spans: duckSpans(project, media, (id) => this.analyses.get(id)?.data ?? null) };
    }
    return this.ducked.spans;
  }

  /** redraw later so that a file that was not ready yet is asked for again */
  private retryLater(ms: number) {
    if (this.timer !== undefined || this.closed) return;
    this.timer = setTimeout(() => {
      this.timer = undefined;
      if (!this.closed) this.changed();
    }, ms);
  }

  /** a file finished preparing: ask again for what failed before */
  forgetFailures() {
    for (const [url, p] of this.pictures) if (!p.ok) this.pictures.delete(url);
    for (const [id, w] of this.waves) if (!w.data && !w.loading) this.waves.delete(id);
  }

  dispose() {
    this.closed = true;
    clearTimeout(this.timer);
    this.pictures.clear();
    this.waves.clear();
  }
}
