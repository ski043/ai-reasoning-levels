// From a PCM file to the raw sound of an item: position, direction, speed and pitch.
import { BLOCK, SAMPLE_RATE, type PcmReader } from './base';
import { Path, type Laid } from './path';
import { Resampler } from './resample';
import { Stretcher } from './stretch';

/**
 * How timeline samples map to samples of the file. To treat both directions alike, a reversed item reads a mirrored
 * file: mirrored sample m is file sample -1 - m. Timeline sample n plays (mirrored) sample `offset + n * speed`, or
 * what its path says if the speed changes on the way.
 */
export interface Mapping {
  mediaId: string;
  reverse: boolean;
  offset: number;
  speed: number;
  /** Then `offset` is where it begins, and `speed` the slowest it gets. */
  path?: Path;
  /** With a path: the pitch also goes up and down with the speed, on top of `pitch`. */
  tape?: boolean;
  /** Change of pitch as a factor. The part of `speed` that is not covered by it is done by time-stretching. */
  pitch: number;
  /** First sample of the file and the one after its last, in (mirrored) samples. */
  first: number; end: number;
}

export interface MappedItem { mediaId: string; start: number; in: number; out: number; speed: number; reverse: boolean; keepPitch: boolean; semitones: number; duration: number | null }

const near = (a: number, b: number) => Math.abs(a - b) < 1e-6;
const lengthOf = (duration: number | null) => (duration == null ? Infinity : duration * SAMPLE_RATE);

/** The (mirrored) file sample at timeline sample `n`, and the other way round. */
export const sampleAt = (map: Mapping, n: number) => (map.path ? map.path.at(n) : map.offset + n * map.speed);
export const whenHeard = (map: Mapping, m: number) => (map.path ? map.path.when(m) : (m - map.offset) / map.speed);

export function mapItem(it: MappedItem): Mapping {
  const length = lengthOf(it.duration);
  const pitch = 2 ** (it.semitones / 12) * (it.keepPitch ? 1 : it.speed);
  const begin = it.reverse ? -it.out : it.in;
  const offset = (begin - it.start * it.speed) * SAMPLE_RATE;
  const plain = near(it.speed, 1) && near(pitch, 1);
  return {
    mediaId: it.mediaId, reverse: it.reverse,
    offset: plain ? Math.round(offset) : offset,
    speed: plain ? 1 : it.speed, pitch: near(pitch, 1) ? 1 : near(pitch, it.speed) ? it.speed : pitch,
    first: it.reverse ? -length : 0, end: it.reverse ? 0 : length,
  };
}

/** For items that follow each other in the same file, at least one of them with a speed that changes. */
export function mapPath(items: readonly Laid[], it: Pick<MappedItem, 'mediaId' | 'reverse' | 'keepPitch' | 'semitones' | 'duration'>): Mapping {
  const path = new Path(items), length = lengthOf(it.duration);
  return {
    mediaId: it.mediaId, reverse: it.reverse, path, tape: !it.keepPitch, offset: path.at(path.from), speed: path.slowest, pitch: 2 ** (it.semitones / 12),
    first: it.reverse ? -length : 0, end: it.reverse ? 0 : length,
  };
}

/** What played `a` until now can go on with `b`: the same file at the same place, at least as far as `b` reaches. */
export function sameMapping(a: Mapping, b: Mapping): boolean {
  if (a.mediaId !== b.mediaId || a.reverse !== b.reverse || !near(a.pitch, b.pitch)) return false;
  if (a.path || b.path) return !!a.path && !!b.path && a.tape === b.tape && b.path.isLike(a.path);
  return near(a.speed, b.speed) && Math.abs(a.offset - b.offset) < 1.01 * Math.max(1, a.speed);
}

/** Reads (mirrored) samples [from, from + left.length) as floats. What is missing or outside the file is silence. */
export function readSamples(pcm: PcmReader, map: Mapping, from: number, count: number, left: Float32Array, right: Float32Array, at = 0): void {
  const [start, length] = fileRange(map, from, count);
  const data = length > 0 ? pcm.get(map.mediaId, start, length) : null;
  if (!data) { left.fill(0, at, at + count); right.fill(0, at, at + count); return; }
  const have = Math.min(length, data.length >> 1);
  const s = 1 / 32768;
  if (!map.reverse) {
    const lead = at + (start - from);
    left.fill(0, at, lead); right.fill(0, at, lead);
    for (let i = 0; i < have; i++) { left[lead + i] = data[2 * i] * s; right[lead + i] = data[2 * i + 1] * s; }
    left.fill(0, lead + have, at + count); right.fill(0, lead + have, at + count);
  } else {
    const last = at + (-1 - start - from);
    left.fill(0, at, at + count); right.fill(0, at, at + count);
    for (let i = 0; i < have; i++) { left[last - i] = data[2 * i] * s; right[last - i] = data[2 * i + 1] * s; }
  }
}

/** The part of the file behind (mirrored) samples [from, from + count), never before the start of the file. */
export function fileRange(map: Mapping, from: number, count: number): [start: number, count: number] {
  const lo = map.reverse ? -(from + count) : from;
  const start = Math.max(0, lo);
  return [start, Math.max(0, lo + count - start)];
}

/** Produces the sound of an item block by block, in timeline samples. */
export class Source {
  private readonly stretcher: Stretcher | null;
  private readonly resampler: Resampler | null;
  /** On tape: where the resampler reads and how fast, in samples of the file or of the stretched sound. */
  private readonly tape: { at(n: number): number; speedAt(n: number): number } | null = null;

  constructor(readonly map: Mapping) {
    const { path, pitch, offset } = map;
    if (path && map.tape) {
      const tempo = 1 / pitch, fastest = path.fastest * pitch;
      this.stretcher = near(pitch, 1) ? null : new Stretcher(map, { at: (q) => offset + q * tempo, speedAt: () => tempo }, tempo);
      this.resampler = new Resampler(fastest);
      this.tape = this.stretcher ? { at: (n) => (path.at(n) - offset) * pitch, speedAt: (n) => path.speedAt(n) * pitch } : path;
      return;
    }
    if (path) this.stretcher = new Stretcher(map, { at: (q) => path.at(q / pitch), speedAt: (q) => path.speedAt(q / pitch) / pitch }, path.fastest / pitch);
    else {
      const tempo = map.speed / pitch;
      this.stretcher = near(tempo, 1) ? null : new Stretcher(map, { at: (q) => offset + q * tempo, speedAt: () => tempo }, tempo);
    }
    this.resampler = near(pitch, 1) ? null : new Resampler(pitch);
  }

  /** How much earlier than needed a stretched sound should start, so that it settles into the same pieces. */
  get warmUp(): number { return this.stretcher ? Math.min(2.5, 6 / this.map.speed) * SAMPLE_RATE : 0; }

  /** Timeline samples [n, n + BLOCK). */
  render(n: number, pcm: PcmReader, left: Float32Array, right: Float32Array): void {
    const { map, stretcher, resampler, tape } = this;
    if (!stretcher && !resampler) { readSamples(pcm, map, n + map.offset, BLOCK, left, right); return; }
    if (!resampler) { stretcher!.read(pcm, n, BLOCK, left, right); return; }
    // Without a stretcher the resampler reads the file itself, otherwise the stretched sound.
    const read = (from: number, count: number, l: Float32Array, r: Float32Array) => {
      if (stretcher) stretcher.read(pcm, from, count, l, r); else readSamples(pcm, map, from, count, l, r);
    };
    if (tape) resampler.renderAlong(n, tape, left, right, read);
    else resampler.render((stretcher ? 0 : map.offset) + n * map.pitch, left, right, read);
  }

  /** (Mirrored) samples touched when rendering timeline samples [n0, n1) from a fresh start. */
  range(n0: number, n1: number): [from: number, to: number] {
    const { map, stretcher, resampler, tape } = this;
    if (!stretcher && !resampler) return [n0 + map.offset, n1 + map.offset];
    const reach = resampler ? resampler.reach : 0;
    if (tape) {
      const from = Math.floor(tape.at(n0)) - reach, to = Math.ceil(tape.at(n1)) + reach;
      return stretcher ? stretcher.range(from, to) : [from, to];
    }
    if (!stretcher) return [Math.floor(map.offset + n0 * map.pitch) - reach, Math.ceil(map.offset + n1 * map.pitch) + reach];
    return stretcher.range(Math.floor(n0 * map.pitch) - reach, Math.ceil(n1 * map.pitch) + reach);
  }
}
