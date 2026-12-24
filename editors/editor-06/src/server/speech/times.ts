// Whisper's word times are right to about a tenth of a second and run on into the pauses. Where the voice is, and how
// loud every hundredth of a second is, puts the edges of each word where people would cut.
import type { Range } from '@shared/audio/base';
import type { TimedWord } from './align';
import { RATE } from './mel';

/** Levels per second. */
const FINE = 100;
/** A word without any voice under it may be moved so far, in seconds. Further away it is not a word. */
const NEAR = 0.3;
/** How far the edge of a word may move to a better place. */
const REACH = 0.15;
const SHORTEST = 0.06;
/** Quieter than this part of the words next to it counts as a pause. */
const PAUSE = 0.12;

/** Root mean square of every hundredth of a second. */
export function fineLevels(sound: Float32Array): Float32Array {
  const size = RATE / FINE, out = new Float32Array(Math.ceil(sound.length / size));
  for (let i = 0; i < out.length; i++) {
    let sum = 0;
    for (let k = i * size; k < Math.min(sound.length, (i + 1) * size); k++) sum += sound[k] ** 2;
    out[i] = Math.sqrt(sum / size);
  }
  return out;
}

/** `voice`: where somebody speaks. Everything in seconds from the start of the window. The result is in order, without overlaps, and every word has a length. */
export function settle(words: TimedWord[], voice: Range[], levels: Float32Array): TimedWord[] {
  const placed = words.flatMap((w) => { const at = onVoice(w, voice); return at ? [{ ...w, ...at }] : []; });
  const loudest = (a: number, b: number) => { let max = 0; for (let i = Math.floor(a * FINE); i < b * FINE; i++) max = Math.max(max, levels[i] ?? 0); return max; };
  const peaks = placed.map((w) => loudest(w.start, w.end));
  for (let i = 0; i <= placed.length; i++) {
    const before = placed[i - 1], after = placed[i];
    const limit = PAUSE * Math.min(peaks[i - 1] ?? Infinity, peaks[i] ?? Infinity);
    if (before && after && after.start - before.end < 2 / FINE) {
      const gap = quietPlace(levels, (before.end + after.start) / 2, middle(before), middle(after), limit);
      before.end = gap.start;
      after.start = gap.end;
      continue;
    }
    // Next to a pause: up to where it is really quiet.
    if (before) before.end = quietEdge(levels, before.end, middle(before), Math.min(after?.start ?? Infinity, before.end + REACH), limit, 1);
    if (after) after.start = quietEdge(levels, after.start, middle(after), Math.max(before?.end ?? 0, after.start - REACH), limit, -1);
  }
  let end = 0;
  for (const w of placed) {
    w.start = Math.max(w.start, end);
    end = w.end = Math.max(w.end, w.start + SHORTEST);
  }
  return placed;
}

const middle = (r: Range) => (r.start + r.end) / 2;

/** The part of a word during which somebody speaks. When there is a pause in it, one side of the pause was a mistake. */
function onVoice(w: TimedWord, voice: Range[]): Range | null {
  let best: Range | null = null, most = 0;
  for (const v of voice) {
    const start = Math.max(w.start, v.start), end = Math.min(w.end, v.end);
    if (end - start > most) { most = end - start; best = { start, end }; }
  }
  if (best) return best;
  const nearest = voice.reduce<Range | null>((a, v) => (!a || distance(w, v) < distance(w, a) ? v : a), null);
  if (!nearest || distance(w, nearest) > NEAR) return null;
  return w.start >= nearest.end ? { start: nearest.end - SHORTEST, end: nearest.end } : { start: nearest.start, end: nearest.start + SHORTEST };
}
const distance = (a: Range, b: Range) => Math.max(0, b.start - a.end, a.start - b.end);

/** The quietest place near `at`, with all the quiet around it, between `from` and `to`. */
function quietPlace(levels: Float32Array, at: number, from: number, to: number, limit: number): Range {
  const first = Math.ceil(Math.max(from, at - REACH) * FINE), last = Math.floor(Math.min(to, at + REACH) * FINE) - 1;
  let best = -1, least = Infinity;
  for (let i = first; i <= last; i++) {
    const cost = (levels[i] ?? 0) * (1 + Math.abs(i / FINE - at) / REACH);
    if (cost < least) { least = cost; best = i; }
  }
  if (best < 0) return { start: at, end: at };
  let a = best, b = best + 1;
  while (a > Math.ceil(from * FINE) && levels[a - 1] < limit) a--;
  while (b < Math.floor(to * FINE) && levels[b] < limit) b++;
  return b - a < 3 ? { start: best / FINE, end: best / FINE } : { start: a / FINE, end: b / FINE };
}

/**
 * Moves the edge of a word outwards while there is still sound, or inwards over silence, but not past `inner` and
 * `outer`. Where it is never quiet, because of music, the edge stays.
 */
function quietEdge(levels: Float32Array, at: number, inner: number, outer: number, limit: number, direction: 1 | -1): number {
  /** The hundredth next to the edge `i`, on its inner or outer side. */
  const side = (i: number, out: boolean) => levels[direction === 1 === out ? i : i - 1] ?? 0;
  const inside = (i: number, bound: number) => (direction === 1 ? i < bound * FINE : i > bound * FINE);
  let i = Math.round(at * FINE);
  while (inside(i, outer) && side(i, true) >= limit) i += direction;
  if (!inside(i, outer)) return at;
  while (!inside(i, inner + direction / FINE) && side(i, false) < limit) i -= direction;
  return i / FINE;
}
