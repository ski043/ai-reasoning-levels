// The sound mixer used by both the preview and the export.
//
// Each timeline item with sound is a "voice": a span of the film that reads one media
// file, optionally time-stretched and processed, times a gain envelope. Everything is a
// function of the absolute sample position (filters run on fixed blocks with a warm-up,
// stretching on independent blocks, the limiter on a fixed grid with a fixed window), so
// any chunking of `render` gives the same samples.
import { clipEnd, fadeGain, keyframeValue, projectDuration, resolveTransitions, speedOf } from '../timeline.ts';
import type { MediaMap } from '../plan.ts';
import type { Clip, Keyframe, ProjectData, TimedSound } from '../types.ts';
import { SAMPLE_RATE } from '../types.ts';
import { duckLevel, duckedSpans } from './duck.ts';
import { fxSettings, processFx, NOISE_FRAME } from './fx.ts';
import type { FxSettings } from './fx.ts';
import { lookup, soundItems, soundSourceId } from './items.ts';
import { LIMIT_AFTER, LIMIT_BEFORE, LIMIT_BLOCK, limiterReduction, reductionFor } from './limiter.ts';
import { MAX_GAIN } from './loudness.ts';
import { Stretcher } from './stretch.ts';
import type { AudioProvider, Mixer, PcmSource, SourceRange } from './types.ts';

/** processed sound is computed in blocks of this many samples ... */
const FX_BLOCK = 1 << 16;
/** ... after running the filters over this much sound before the block ... */
const FX_WARMUP = 96 * 256;
/** ... and neighbouring blocks are crossfaded over this many samples */
const FX_BLEND = 256;
const FX_CACHE = 48;
const CHUNK = 1 << 14;
/** ramp that removes the click of a cut through the middle of a waveform (2 ms) */
const DECLICK = 96;
const KEY_GRID = 64;
const DUCK_GRID = 128;

interface Cross {
  from: number;
  to: number;
  /** equal power for unrelated material, linear for the same signal on both sides */
  power: boolean;
}

interface Voice {
  index: number;
  /** the file the sound is read from */
  mediaId: string;
  /** samples from a position in the item's source to the same moment in that file */
  shift: number;
  /** length of the item's own file and of the sound file, seconds (null: unknown) */
  itemDuration: number | null;
  fileDuration: number | null;
  /** the item's own span, samples */
  start: number;
  end: number;
  /** audible span: longer than the item when a transition borrows material */
  head: number;
  tail: number;
  /** source sample heard at `start` */
  inSample: number;
  speed: number;
  volume: number;
  keys: Keyframe[] | null;
  fadeIn: number; // samples
  fadeOut: number;
  declickIn: boolean;
  declickOut: boolean;
  crossIn: Cross | null;
  crossOut: Cross | null;
  fx: FxSettings | null;
  music: boolean;
  stretcher: Stretcher | null;
  source: PcmSource | null;
}

const toSample = (seconds: number) => Math.round(seconds * SAMPLE_RATE);

const ducks = (p: ProjectData) => !!p.ducking?.enabled && p.ducking.amount > 0;

/** the files whose sound the mixer reads: an item's own, or the one named by `soundFrom` */
export function soundIds(project: ProjectData, media: MediaMap): string[] {
  return [...new Set(soundItems(project, media).map((s) => s.sourceId))];
}

/** noise reduction needs the noise profile, voice enhancement the speech level */
const wantsAnalysis = (item: TimedSound) => (item.audioFx?.denoise ?? 0) > 0 || !!item.audioFx?.voice;

/** media whose analysis the mixer wants (noise profiles, levels and speech detection) */
export function analysisIds(project: ProjectData, media: MediaMap): string[] {
  const ids = new Set<string>();
  const items = soundItems(project, media);
  const music = ducks(project) && items.some((s) => s.kind === 'audio' && s.role === 'music');
  for (const { item, kind, role, sourceId } of items) {
    const speech = music && (kind !== 'audio' || role === 'voice');
    if (speech || wantsAnalysis(item)) ids.add(sourceId);
  }
  return [...ids];
}

/** 0.9 and below passes untouched; above it the signal bends smoothly and stays under 1 */
export function softLimit(x: number): number {
  if (x > 0.9) return 0.9 + 0.099 * Math.tanh((x - 0.9) / 0.099);
  if (x < -0.9) return -0.9 - 0.099 * Math.tanh((-x - 0.9) / 0.099);
  return x === x ? x : 0;
}

// the inner loops are separate so that the engine can optimise each of them well

function addScaled(out: Float32Array, at: number, x: Float32Array, g: number, n: number): void {
  for (let i = 0; i < n; i++) out[at + i] += x[i] * g;
}

function addShaped(out: Float32Array, at: number, x: Float32Array, g: Float64Array, n: number): void {
  for (let i = 0; i < n; i++) out[at + i] += x[i] * g[i];
}

function scale(x: Float32Array, n: number, g: number): void {
  for (let i = 0; i < n; i++) {
    const v = x[i] * g;
    x[i] = v === v ? v : 0;
  }
}

/** master volume and limiter (projects without a loudness gain) */
function finish(x: Float32Array, n: number, master: number): void {
  for (let i = 0; i < n; i++) {
    const v = x[i] * master;
    x[i] = v <= 0.9 && v >= -0.9 ? v : softLimit(v);
  }
}

export interface MixerOptions {
  /** the plain sum times the master volume, with no limiter and no loudness gain (for measuring) */
  unlimited?: boolean;
}

export function createMixer(project: ProjectData, media: MediaMap, provider: AudioProvider, options: MixerOptions = {}): Mixer {
  const length = Math.max(0, toSample(projectDuration(project)));
  const items = soundItems(project, media);
  const master = Math.min(2, Math.max(0, project.masterVolume ?? 1));
  const loudness = options.unlimited ? null : (project.loudness ?? null);
  const boost = loudness && Number.isFinite(loudness.gain) ? Math.min(MAX_GAIN, Math.max(0, loudness.gain)) : 1;
  const voices: Voice[] = [];
  // a clip with further sound tracks has a voice for each of them
  const byItem = new Map<TimedSound, Voice[]>();

  for (const { item, kind, role, sourceId, offset, clip } of items) {
    const speed = speedOf(item);
    const start = toSample(item.start);
    const end = toSample(clipEnd(item));
    if (!(end > start)) continue;
    const keys = item.keyframes?.volume?.length ? item.keyframes.volume : null;
    const voice: Voice = {
      index: voices.length,
      mediaId: sourceId,
      shift: toSample(offset),
      itemDuration: lookup(media, item.mediaId)?.duration ?? null,
      fileDuration: lookup(media, sourceId)?.duration ?? null,
      start,
      end,
      head: start,
      tail: end,
      inSample: toSample(item.in),
      speed,
      volume: Number.isFinite(item.volume) ? Math.max(0, item.volume) : 1,
      keys,
      fadeIn: Math.max(0, item.fadeIn ?? 0) * SAMPLE_RATE,
      fadeOut: Math.max(0, item.fadeOut ?? 0) * SAMPLE_RATE,
      declickIn: false,
      declickOut: false,
      crossIn: null,
      crossOut: null,
      fx: fxSettings(item.audioFx, wantsAnalysis(item) ? provider.analysis(sourceId) : null),
      music: kind === 'audio' && role === 'music',
      stretcher: null,
      source: null,
    };
    voices.push(voice);
    const owner = clip ?? item;
    byItem.set(owner, [...(byItem.get(owner) ?? []), voice]);
  }

  applyTransitions(project, byItem);
  applyDeclick(voices);
  for (const v of voices) {
    if (v.speed === 1) continue;
    v.stretcher = new Stretcher(
      (from, n, l, r) => v.source!.read(from + v.shift, n, l, r),
      v.inSample, v.speed, v.head - v.start, undefined, v.itemDuration == null ? Infinity : toSample(v.itemDuration),
    );
  }

  // ---- ducking -------------------------------------------------------------
  const duckAmount = ducks(project) && voices.some((v) => v.music) ? Math.min(1, project.ducking!.amount) : 0;
  const speech = duckAmount ? duckedSpans(project, items, (id) => provider.analysis(id)) : [];

  // ---- signals -------------------------------------------------------------

  /** the voice's sound before effects and gain, at sample offsets relative to its start */
  function raw(v: Voice, offset: number, count: number, l: Float32Array, r: Float32Array): void {
    if (!v.stretcher) {
      v.source!.read(v.inSample + v.shift + offset, count, l, r);
      return;
    }
    // stretched sound does not exist before the voice's head
    const skip = Math.max(0, Math.min(count, v.head - v.start - offset));
    l.fill(0, 0, skip);
    r.fill(0, 0, skip);
    if (skip < count) v.stretcher.render(offset + skip, count - skip, l.subarray(skip, count), r.subarray(skip, count));
  }

  const blocks = new Map<string, { l: Float32Array; r: Float32Array }>();

  /** processed block k of a voice: samples [k*FX_BLOCK, (k+1)*FX_BLOCK + FX_BLEND) after its head */
  function fxBlock(v: Voice, k: number): { l: Float32Array; r: Float32Array } {
    const key = `${v.index}:${k}`;
    let block = blocks.get(key);
    if (block) {
      blocks.delete(key);
      blocks.set(key, block);
      return block;
    }
    // nothing after the voice's end is ever heard, and nothing looks further ahead than a frame
    const wanted = Math.min(FX_BLOCK + FX_BLEND, v.tail - v.head - k * FX_BLOCK);
    const total = FX_WARMUP + wanted + NOISE_FRAME;
    const l = new Float32Array(total);
    const r = new Float32Array(total);
    raw(v, v.head - v.start + k * FX_BLOCK - FX_WARMUP, total, l, r);
    processFx(l, r, v.fx!);
    block = { l: l.slice(FX_WARMUP, FX_WARMUP + wanted), r: r.slice(FX_WARMUP, FX_WARMUP + wanted) };
    blocks.set(key, block);
    if (blocks.size > FX_CACHE) blocks.delete(blocks.keys().next().value!);
    return block;
  }

  /** the voice's sound at [n, n + count) on the timeline, effects included */
  function signal(v: Voice, n: number, count: number, l: Float32Array, r: Float32Array): void {
    if (!v.fx) {
      raw(v, n - v.start, count, l, r);
      return;
    }
    let done = 0;
    while (done < count) {
      const q = n + done - v.head;
      const k = Math.floor(q / FX_BLOCK);
      const at = q - k * FX_BLOCK;
      const take = Math.min(count - done, FX_BLOCK - at);
      const block = fxBlock(v, k);
      l.set(block.l.subarray(at, at + take), done);
      r.set(block.r.subarray(at, at + take), done);
      if (k > 0 && at < FX_BLEND) {
        const before = fxBlock(v, k - 1);
        for (let i = at; i < Math.min(FX_BLEND, at + take); i++) {
          const w = (i + 0.5) / FX_BLEND;
          const j = done + i - at;
          l[j] = before.l[FX_BLOCK + i] * (1 - w) + l[j] * w;
          r[j] = before.r[FX_BLOCK + i] * (1 - w) + r[j] * w;
        }
      }
      done += take;
    }
  }

  // ---- gain ----------------------------------------------------------------

  // Float64 so that a constant gain and a per-sample gain round identically
  const gain = new Float64Array(CHUNK);

  /** the voice's gain over [n, n + count): a number when constant, else written to `gain` */
  function envelope(v: Voice, n: number, count: number): number | null {
    const duck = duckAmount && v.music;
    const fadedIn = v.fadeIn > 0 && n < v.start + v.fadeIn;
    const fadedOut = v.fadeOut > 0 && n + count > v.end - v.fadeOut;
    const crossing = (v.crossIn && n < v.crossIn.to) || (v.crossOut && n + count > v.crossOut.from);
    const declick = (v.declickIn && n < v.head + DECLICK) || (v.declickOut && n + count > v.tail - DECLICK);
    if (!v.keys && !duck && !fadedIn && !fadedOut && !crossing && !declick) return v.volume;

    if (v.keys) {
      let g0 = NaN, a = 0, b = 0;
      for (let i = 0; i < count; i++) {
        const g = Math.floor((n + i) / KEY_GRID) * KEY_GRID;
        if (g !== g0) {
          g0 = g;
          a = keyframeValue(v.keys, (g - v.start) / SAMPLE_RATE, v.volume);
          b = keyframeValue(v.keys, (g + KEY_GRID - v.start) / SAMPLE_RATE, v.volume);
        }
        gain[i] = Math.max(0, a + ((b - a) * (n + i - g0)) / KEY_GRID);
      }
    } else gain.fill(v.volume, 0, count);

    if (fadedIn || fadedOut) {
      for (let i = 0; i < count; i++) gain[i] *= fadeGain(n + i, v.start, v.end, v.fadeIn, v.fadeOut);
    }
    if (crossing) {
      const { crossIn: i0, crossOut: o0 } = v;
      for (let i = 0; i < count; i++) {
        const at = n + i;
        if (i0 && at < i0.to) {
          const p = Math.min(1, Math.max(0, (at - i0.from) / Math.max(1, i0.to - i0.from)));
          gain[i] *= i0.power ? Math.sin((p * Math.PI) / 2) : p;
        }
        if (o0 && at >= o0.from) {
          const p = Math.min(1, Math.max(0, (at - o0.from) / Math.max(1, o0.to - o0.from)));
          gain[i] *= o0.power ? Math.cos((p * Math.PI) / 2) : 1 - p;
        }
      }
    }
    if (declick) {
      for (let i = 0; i < count; i++) {
        const at = n + i;
        if (v.declickIn && at < v.head + DECLICK) gain[i] *= (at - v.head + 1) / DECLICK;
        if (v.declickOut && at >= v.tail - DECLICK) gain[i] *= (v.tail - at) / DECLICK;
      }
    }
    if (duck) {
      let g0 = NaN, a = 0, b = 0;
      for (let i = 0; i < count; i++) {
        const g = Math.floor((n + i) / DUCK_GRID) * DUCK_GRID;
        if (g !== g0) {
          g0 = g;
          a = duckLevel(speech, g / SAMPLE_RATE);
          b = duckLevel(speech, (g + DUCK_GRID) / SAMPLE_RATE);
        }
        const level = a + ((b - a) * (n + i - g0)) / DUCK_GRID;
        gain[i] *= 1 - duckAmount * level;
      }
    }
    return null;
  }

  // ---- the mixer -----------------------------------------------------------

  const tmpL = new Float32Array(CHUNK);
  const tmpR = new Float32Array(CHUNK);

  /** the sum of all voices; false when some file could not be read */
  function sum(start: number, count: number, l: Float32Array, r: Float32Array): boolean {
    l.fill(0, 0, count);
    r.fill(0, 0, count);
    let complete = true;
    const active: Voice[] = [];
    for (const v of voices) {
      if (v.head >= start + count || v.tail <= start) continue;
      v.source = provider.pcm(v.mediaId);
      if (v.source) active.push(v);
      else complete = false;
    }
    for (let done = 0; done < count; done += CHUNK) {
      const at = start + done;
      const size = Math.min(CHUNK, count - done);
      for (const v of active) {
        const from = Math.max(at, v.head);
        const n = Math.min(at + size, v.tail) - from;
        if (n <= 0) continue;
        const g = envelope(v, from, n);
        if (g === 0) continue;
        signal(v, from, n, tmpL, tmpR);
        const off = done + from - at;
        if (g === null) {
          addShaped(l, off, tmpL, gain, n);
          addShaped(r, off, tmpR, gain, n);
        } else {
          addScaled(l, off, tmpL, g, n);
          addScaled(r, off, tmpR, g, n);
        }
      }
    }
    return complete;
  }

  // ---- loudness match: gain and limiter ------------------------------------

  /** reduction each limiter block of the film asks for; -1 = not looked at yet */
  let asked: Float32Array | null = null;
  const work = { l: new Float32Array(0), r: new Float32Array(0) };
  const side = { l: new Float32Array(0), r: new Float32Array(0) };

  const room = (b: { l: Float32Array; r: Float32Array }, n: number) => {
    if (b.l.length < n) {
      b.l = new Float32Array(n);
      b.r = new Float32Array(n);
    }
  };

  /** the mix before the limiter, on the grid; also notes what each of its blocks asks for */
  function premix(k0: number, k1: number, to: { l: Float32Array; r: Float32Array }): boolean {
    const n = (k1 - k0) * LIMIT_BLOCK;
    room(to, n);
    const { l, r } = to;
    const complete = sum(k0 * LIMIT_BLOCK, n, l, r);
    scale(l, n, master * boost);
    scale(r, n, master * boost);
    for (let k = Math.max(0, k0); k < Math.min(k1, asked!.length); k++) {
      let peak = 0;
      for (let i = (k - k0) * LIMIT_BLOCK, end = i + LIMIT_BLOCK; i < end; i++) {
        const a = Math.abs(l[i]), b = Math.abs(r[i]);
        if (a > peak) peak = a;
        if (b > peak) peak = b;
      }
      asked![k] = reductionFor(peak);
    }
    return complete;
  }

  let reduction = new Float64Array(0);

  function renderLimited(start: number, count: number, l: Float32Array, r: Float32Array): void {
    asked ??= new Float32Array(Math.ceil(length / LIMIT_BLOCK)).fill(-1);
    const k0 = Math.floor(start / LIMIT_BLOCK);
    const k1 = Math.floor((start + count - 1) / LIMIT_BLOCK) + 1;
    // ranges measured while a file was missing
    const unsure: [number, number][] = premix(k0, k1, work) ? [] : [[Math.max(0, k0), Math.max(0, k1)]];
    // the blocks around them that have a say in the gain and are not known yet
    const look = (from: number, to: number) => {
      const end = Math.min(to, asked!.length);
      for (let k = Math.max(0, from); k < end; k++) {
        if (asked![k] >= 0) continue;
        let stop = k + 1;
        while (stop < end && asked![stop] < 0) stop++;
        if (!premix(k, stop, side)) unsure.push([k, stop]);
        k = stop - 1;
      }
    };
    look(k0 - LIMIT_BEFORE, k0);
    look(k1, k1 + LIMIT_AFTER + 1);
    if (reduction.length < k1 - k0 + 1) reduction = new Float64Array(k1 - k0 + 1);
    limiterReduction(asked, 0, k0, k1, reduction);
    // measured while a file was missing: ask again next time
    for (const [a, b] of unsure) asked.fill(-1, a, b);

    const gridStart = k0 * LIMIT_BLOCK;
    let after = 10 ** (-reduction[0] / 20);
    for (let k = k0; k < k1; k++) {
      const before = after;
      after = 10 ** (-reduction[k - k0 + 1] / 20);
      const at = k * LIMIT_BLOCK;
      const from = Math.max(start, at);
      const to = Math.min(start + count, at + LIMIT_BLOCK);
      const step = (after - before) / LIMIT_BLOCK;
      for (let n = from; n < to; n++) {
        const g = before + step * (n - at);
        l[n - start] = work.l[n - gridStart] * g;
        r[n - start] = work.r[n - gridStart] * g;
      }
    }
  }

  function render(start: number, count: number, l: Float32Array, r: Float32Array): void {
    if (count <= 0) return;
    if (loudness) {
      renderLimited(start, count, l, r);
      return;
    }
    sum(start, count, l, r);
    if (options.unlimited) {
      scale(l, count, master);
      scale(r, count, master);
    } else {
      finish(l, count, master);
      finish(r, count, master);
    }
  }

  /** with a loudness gain the limiter also listens a little before and after */
  function needs(start: number, count: number): SourceRange[] {
    if (!loudness || count <= 0) return reads(start, count);
    const from = (Math.floor(start / LIMIT_BLOCK) - LIMIT_BEFORE) * LIMIT_BLOCK;
    const to = (Math.floor((start + count - 1) / LIMIT_BLOCK) + LIMIT_AFTER + 2) * LIMIT_BLOCK;
    return reads(from, to - from);
  }

  function reads(start: number, count: number): SourceRange[] {
    const ranges = new Map<string, [number, number][]>();
    for (const v of voices) {
      const from = Math.max(start, v.head);
      const to = Math.min(start + count, v.tail);
      if (to <= from) continue;
      let o0 = from - v.start;
      let o1 = to - v.start;
      if (v.fx) {
        const lead = v.head - v.start;
        const k0 = Math.max(0, Math.floor((from - v.head) / FX_BLOCK) - 1);
        const k1 = Math.floor((to - 1 - v.head) / FX_BLOCK);
        o0 = lead + k0 * FX_BLOCK - FX_WARMUP;
        o1 = lead + (k1 + 1) * FX_BLOCK + FX_BLEND + NOISE_FRAME;
      }
      let a: number, b: number;
      if (v.stretcher) {
        const span = v.stretcher.span(Math.max(o0, v.head - v.start), o1);
        a = span.from;
        b = span.to;
      } else {
        a = v.inSample + o0;
        b = v.inSample + o1;
      }
      a = Math.max(0, a + v.shift);
      b += v.shift;
      if (v.fileDuration != null) b = Math.min(b, toSample(v.fileDuration + 1));
      if (b <= a) continue;
      let list = ranges.get(v.mediaId);
      if (!list) ranges.set(v.mediaId, (list = []));
      list.push([a, b]);
    }
    const out: SourceRange[] = [];
    for (const [mediaId, list] of ranges) {
      list.sort((x, y) => x[0] - y[0]);
      let [a, b] = list[0];
      for (const [c, d] of list.slice(1)) {
        if (c <= b) b = Math.max(b, d);
        else {
          out.push({ mediaId, from: a, to: b });
          [a, b] = [c, d];
        }
      }
      out.push({ mediaId, from: a, to: b });
    }
    return out;
  }

  return { length, needs, render };
}

/** crossfade the sound of neighbouring main clips over their transition window */
function applyTransitions(project: ProjectData, byItem: Map<TimedSound, Voice[]>): void {
  for (const tr of resolveTransitions(project.clips ?? [])) {
    const window = toSample(tr.duration);
    const from = toSample(tr.at) - Math.floor(window / 2);
    const to = from + window;
    const power = !continues(tr.a, tr.b);
    for (const a of byItem.get(tr.a) ?? []) {
      // play on past the out point while the file lasts
      const file = a.itemDuration;
      const last = file == null ? to : a.start + Math.floor((toSample(file) - a.inSample) / a.speed);
      a.tail = Math.max(a.end, Math.min(to, last));
      a.crossOut = { from, to: a.tail, power };
    }
    for (const b of byItem.get(tr.b) ?? []) {
      const first = b.start - Math.floor(b.inSample / b.speed);
      b.head = Math.min(b.start, Math.max(from, first));
      b.crossIn = { from: b.head, to, power };
    }
  }
}

/** b carries on exactly where a stops, in the same file */
function continues(a: Clip, b: Clip): boolean {
  const end = a.out + (a.soundFrom?.offset ?? 0), next = b.in + (b.soundFrom?.offset ?? 0);
  return soundSourceId(a) === soundSourceId(b) && speedOf(a) === 1 && speedOf(b) === 1 && Math.abs(end - next) < 1e-3 && a.volume === b.volume;
}

/** ramp the edges that cut into the middle of a file's sound */
function applyDeclick(voices: Voice[]): void {
  const byStart = new Map<string, Voice[]>();
  for (const v of voices) {
    const key = `${v.mediaId}:${v.start}`;
    let list = byStart.get(key);
    if (!list) byStart.set(key, (list = []));
    list.push(v);
  }
  const joined = new Set<Voice>();
  for (const v of voices) {
    const duration = v.fileDuration;
    const sourceEnd = v.inSample + v.shift + Math.round((v.end - v.start) * v.speed);
    let next: Voice | undefined;
    if (v.speed === 1) {
      for (const at of [v.end, v.end - 1, v.end + 1]) {
        next = byStart.get(`${v.mediaId}:${at}`)?.find((w) => w !== v && w.speed === 1 && !joined.has(w) && Math.abs(w.inSample + w.shift - sourceEnd) <= 2);
        if (next) break;
      }
    }
    if (next) joined.add(next);
    const interiorEnd = duration == null || sourceEnd < toSample(duration) - SAMPLE_RATE / 50;
    v.declickOut = !next && interiorEnd && !v.fadeOut && !v.crossOut;
  }
  // a recording that only starts inside an item needs no ramp: that is its own beginning
  for (const v of voices) v.declickIn = !joined.has(v) && v.inSample + v.shift > 0 && !v.fadeIn && !v.crossIn;
}
