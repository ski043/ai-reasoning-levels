// The recogniser knows well what is said, and a little less well when: next to a pause it often puts a word on the
// wrong side. Here the words are laid onto the stretches of sound that are really there. It matters most for cuts:
// "um" has to be the sound that goes, and not the word after it.
import { suggestThreshold } from '@shared/audio';
import { PEAKS_PER_SECOND } from '@shared/segments';
import type { SpokenWord } from '@shared/speech';
import type { Span } from './cut';

/** Shorter holes are inside of words, as before a "t". */
const HOLE = 0.18;
/** Shorter sounds are clicks. */
const CLICK = 0.05;
/** The recogniser is never further off than this, in seconds. */
const REACH = 1;

const levelOf = (peaks: Uint8Array, i: number) => peaks[2 * i + 1] ?? 0;

/** Stretches in which there is sound without a pause. */
export function soundsIn(peaks: Uint8Array): Span[] {
  const quiet = 255 * 10 ** (suggestThreshold(peaks) / 20), out: Span[] = [];
  for (let i = 0; i < peaks.length >> 1; i++) {
    if (levelOf(peaks, i) <= quiet) continue;
    const start = i / PEAKS_PER_SECOND, end = (i + 1) / PEAKS_PER_SECOND, last = out.at(-1);
    if (last && start - last.end < HOLE) last.end = end; else out.push({ start, end });
  }
  return out.filter((s) => s.end - s.start > CLICK);
}

// ---------------------------------------------------------------- which word is in which sound

const FILL = /^(u+h*m*|a+h+m*|e+h*m*|e+r+m*|[äö]+h*m*|h+m+|euh+)$/;
const bare = (text: string) => text.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
/** Seconds a word takes at a usual pace. */
function usual(text: string): number {
  let n = 0.09;
  for (const c of bare(text)) n += /\p{N}/u.test(c) ? 0.25 : /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u.test(c) ? 0.18 : 0.055;
  return n;
}
/** What it costs to go on without a pause after this word. */
const stopOf = (text: string) => (/(\.\.\.|…)$/.test(text) ? 1.2 : /[.!?。！？]["'”’»)]*$/.test(text) ? 0.5 : /[,;:，、]["'”’»)]*$/.test(text) ? 0.25 : 0);

const middle = (w: Span) => (w.start + w.end) / 2;
const away = (w: Span, s: Span) => Math.max(0, s.start - middle(w), middle(w) - s.end);

/** For each word the sound it was put in, or -1 when that is a pause. */
function homes(words: readonly SpokenWord[], sounds: readonly Span[]): number[] {
  let g = 0;
  return words.map((w) => {
    while (g < sounds.length - 1 && sounds[g].end < middle(w)) g++;
    return away(w, sounds[g]) === 0 ? g : -1;
  });
}

/** For each sound the word after its last one. The words are in order, so the first one is where the sound before ended. */
function share(words: readonly SpokenWord[], sounds: readonly Span[]): number[] {
  const n = words.length, time = new Float64Array(n + 1), stops = new Float64Array(n + 1);
  words.forEach((w, i) => { time[i + 1] = time[i] + usual(w.text); stops[i + 1] = stops[i] + stopOf(w.text); });
  const pace = Math.min(1.8, Math.max(0.5, sounds.reduce((sum, s) => sum + s.end - s.start, 0) / time[n]));
  const before = (t: number) => { let lo = 0, hi = n; while (lo < hi) { const m = (lo + hi) >> 1; if (middle(words[m]) < t) lo = m + 1; else hi = m; } return lo; };

  const home = homes(words, sounds);
  /** It takes good reasons to move a word, and better ones when there is sound where it is. */
  const moved = (i: number, s: Span) => 1.2 * away(words[i], s) + (home[i] < 0 ? 0 : 0.3);
  const cost = (s: Span, pause: number, from: number, to: number): number => {
    const length = s.end - s.start, count = to - from;
    if (!count) return length < 0.1 ? 0.2 : 0.9 + 4 * Math.max(0, length - 0.4);
    let sum = stops[to - 1] - stops[from] + (pause > 0.2 && !stopOf(words[to - 1].text) ? 0.6 : 0);
    for (let i = from; i < to && middle(words[i]) < s.start; i++) sum += moved(i, s);
    for (let i = to - 1; i >= from && middle(words[i]) > s.end; i--) sum += moved(i, s);
    if (count === 1 && FILL.test(bare(words[from].text))) return sum + (length < 1.2 ? 0 : 1);
    return sum + Math.min(6, Math.log(((time[to] - time[from]) * pace) / length) ** 2 / (0.4 / count + 0.06));
  };

  /** Cheapest ways to have used up some of the words after each sound, and where each of them came from. */
  const ways: { first: number; cost: number[]; from: number[] }[] = [];
  sounds.forEach((s, g) => {
    const pause = (sounds[g + 1]?.start ?? Infinity) - s.end, last = g === sounds.length - 1, was = ways[g - 1] ?? { first: 0, cost: [0], from: [] };
    const first = last ? n : Math.max(was.first, before(s.end - REACH)), end = last ? n : Math.max(first, before(s.end + REACH));
    const way = { first, cost: [] as number[], from: [] as number[] };
    for (let to = first; to <= end; to++) {
      let least = Infinity, best = was.first;
      for (let k = 0; k < was.cost.length && was.first + k <= to; k++) {
        const c = was.cost[k] + cost(s, pause, was.first + k, to);
        if (c < least) { least = c; best = was.first + k; }
      }
      way.cost.push(least);
      way.from.push(best);
    }
    ways.push(way);
  });
  const ends = new Array<number>(sounds.length);
  for (let g = sounds.length - 1, to = n; g >= 0; g--) { ends[g] = to; to = ways[g].from[to - ways[g].first]; }
  return ends;
}

// ---------------------------------------------------------------- when each word is said

/** Words `from`..`to` - 1 side by side in one sound. Where two of them were in it before, their border stays. */
function lay(words: readonly SpokenWord[], from: number, to: number, s: Span, peaks: Uint8Array): SpokenWord[] {
  const inside = (i: number) => away(words[i], s) === 0;
  const out = words.slice(from, to).map((w) => ({ ...w }));
  let since = 0, at = s.start;
  out[0].start = s.start;
  for (let i = 1; i <= out.length; i++) {
    const fixed = i === out.length || (inside(from + i - 1) && inside(from + i));
    if (!fixed) continue;
    const until = i === out.length ? s.end : Math.min(s.end, out[i - 1].end), sum = out.slice(since, i).reduce((n, w) => n + usual(w.text), 0);
    // The words between two borders share the time as long as they are.
    for (let k = since; k < i - 1; k++) {
      const part = (usual(out[k].text) / sum) * Math.max(0, until - at), wish = out[k].start + part;
      out[k].end = out[k + 1].start = dip(peaks, wish, Math.min(0.08, part / 3));
    }
    out[i - 1].end = Math.max(out[i - 1].start, until);
    if (i < out.length) { since = i; at = out[i].start; }
  }
  return out;
}
/** A dip in the sound near `wish`, where one word ends and the next begins. */
function dip(peaks: Uint8Array, wish: number, room: number): number {
  let best = wish, least = Infinity;
  for (let i = Math.ceil((wish - room) * PEAKS_PER_SECOND); i <= (wish + room) * PEAKS_PER_SECOND; i++) {
    const level = levelOf(peaks, i);
    if (level < least && level < 0.7 * Math.min(levelOf(peaks, i - 5), levelOf(peaks, i + 5))) { least = level; best = i / PEAKS_PER_SECOND; }
  }
  return best;
}

export interface Settled { words: SpokenWord[]; /** Sounds that are none of the words: often an "uh" that the recogniser left out. */ others: Span[] }

/** "is...um," is two words. */
function apart(words: readonly SpokenWord[]): SpokenWord[] {
  return words.flatMap((w) => {
    const parts = w.text.match(/.+?(?:\.{3}|…)(?=[\p{L}\p{N}])|.+$/gu) ?? [];
    if (parts.length < 2) return [w];
    const all = parts.reduce((n, x) => n + usual(x), 0);
    let at = w.start;
    return parts.map((text) => ({ text, start: at, end: at += (usual(text) / all) * (w.end - w.start) }));
  });
}

/** Moves words out of pauses and into the sound they belong to. Words that are right already keep their times. */
export function settleWords(given: readonly SpokenWord[], peaks: Uint8Array): Settled {
  const words = apart(given), end = words.at(-1)?.end ?? 0, sounds = soundsIn(peaks).filter((s) => s.start < end + HOLE);
  if (!words.length || !sounds.length) return { words, others: [] };
  const ends = share(words, sounds), home = homes(words, sounds), out = [...words], others: Span[] = [];
  let from = 0;
  sounds.forEach((s, g) => {
    let a = from, b = ends[g];
    from = b;
    if (a === b) { others.push(s); return; }
    // Words in the middle of nowhere stay there.
    while (a < b && away(words[a], s) > REACH) a++;
    while (b > a && away(words[b - 1], s) > REACH) b--;
    const left = (i: number) => i >= 0 && i < words.length && home[i] === g;
    const right = words.slice(a, b).every((_, i) => home[a + i] === g) && !left(a - 1) && !left(b);
    if (a < b && !right) out.splice(a, b - a, ...lay(words, a, b, s, peaks));
  });
  return { words: out, others: others.filter(isLoud(out, peaks)) };
}

/** An "uh" is about as loud as the words. Breath is not. */
function isLoud(words: readonly SpokenWord[], peaks: Uint8Array): (s: Span) => boolean {
  const loudest = (s: Span) => { let most = 0; for (let i = Math.floor(s.start * PEAKS_PER_SECOND); i < s.end * PEAKS_PER_SECOND; i++) most = Math.max(most, levelOf(peaks, i)); return most; };
  const usualLevel = words.map(loudest).sort((a, b) => a - b)[words.length >> 1];
  return (s) => loudest(s) > 0.3 * usualLevel;
}
