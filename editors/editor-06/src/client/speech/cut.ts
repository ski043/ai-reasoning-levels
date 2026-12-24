// Turns words that shall go into stretches of time: cuts lie in the pauses, on frames, and leave no scraps.
import { frameToTime, timeToFrame } from '@shared/timing';

export interface Span { start: number; end: number }
/** Words `from`..`to`, the last one included. */
export interface WordSpan { from: number; to: number }

export interface CutPlace {
  words: readonly Span[];
  fps: number;
  /** End of the video. */
  end: number;
  /** Every start and end of a clip on the main track and where somebody speaks, in order. */
  edges: readonly number[];
  /** Quietest moment between two times, as near to `wish` as makes no difference. Without it the wish is taken. */
  quietest?: (from: number, to: number, wish: number) => number;
}

/** Room that stays between a word and a cut, if there is any. */
const ROOM = 0.1;
/** Recognised times are off by about this much. */
const UNSURE = 0.08;
/** A piece without words that is shorter than this only flashes by. */
const SCRAP = 0.3;

/** The time that one run of words takes. Of the pauses before and after it the longer one stays, so the rhythm does too. */
function spanOf(p: CutPlace, { from, to }: WordSpan): Span {
  const first = p.words[from], last = p.words[to], before = p.words[from - 1], after = p.words[to + 1];
  const said = Math.max(last.end, first.start);
  const open = before ? Math.min(before.end, first.start) : 0, close = after ? Math.max(after.start, said) : Math.max(p.end, said);
  const lead = first.start - open, trail = close - said, longLead = lead >= trail;
  const x = longLead ? first.start - Math.min(lead / 2, ROOM) : open + Math.min(lead / 2, ROOM);
  const y = longLead ? close - Math.min(trail / 2, ROOM) : said + Math.min(trail / 2, ROOM);
  const calm = (wish: number, low: number, high: number) => p.quietest?.(Math.max(low, wish - ROOM), Math.min(high, wish + ROOM), wish) ?? wish;
  // However quiet it is in there, most of each word goes.
  const start = before || x > 0 ? calm(x, open - UNSURE, Math.min(first.start + UNSURE, first.start + (first.end - first.start) / 3)) : 0;
  const end = after ? calm(y, Math.max(said - UNSURE, said - (last.end - last.start) / 3), close + UNSURE) : trail < SCRAP ? close : y;
  return timeToFrame(end, p.fps) > timeToFrame(start, p.fps) ? { start, end } : { start: first.start, end: Math.max(said, first.start + 1 / p.fps) };
}

/** Runs of words that touch are one. */
function mergeSpans(list: readonly WordSpan[]): WordSpan[] {
  const out: WordSpan[] = [];
  for (const s of [...list].sort((a, b) => a.from - b.from)) {
    const last = out.at(-1);
    if (last && s.from <= last.to + 1) last.to = Math.max(last.to, s.to); else out.push({ ...s });
  }
  return out;
}

/** What to cut out of the video so that these words, and these sounds between words, are gone. */
export function cutsFor(p: CutPlace, picked: readonly WordSpan[], sounds: readonly Span[] = []): Span[] {
  if (!sounds.length) return tidyCuts(p, mergeSpans(picked).map((s) => spanOf(p, s)));
  const all = [...p.words.map((w, at) => ({ w, at })), ...sounds.map((w) => ({ w, at: -1 }))].sort((a, b) => a.w.start - b.w.start);
  const now = new Map(all.map(({ at }, i) => [at, i])), own = all.flatMap(({ at }, i) => (at < 0 ? [{ from: i, to: i }] : []));
  return cutsFor({ ...p, words: all.map((x) => x.w) }, [...picked.map((s) => ({ from: now.get(s.from)!, to: now.get(s.to)! })), ...own]);
}

/** Puts cuts on frames, takes scraps next to them along and joins cuts with nothing but a scrap between them. */
function tidyCuts(p: CutPlace, cuts: readonly Span[]): Span[] {
  const snap = (t: number) => frameToTime(timeToFrame(t, p.fps), p.fps), out: Span[] = [];
  const isEmpty = (from: number, to: number) => !p.words.some((w) => (w.start + w.end) / 2 > from && (w.start + w.end) / 2 < to);
  for (const cut of [...cuts].sort((a, b) => a.start - b.start)) {
    const left = p.edges.findLast((e) => e <= cut.start + 1e-6), right = p.edges.find((e) => e >= cut.end - 1e-6);
    const start = left !== undefined && cut.start - left < SCRAP && isEmpty(left, cut.start) ? left : cut.start;
    const end = right !== undefined && right - cut.end < SCRAP && isEmpty(cut.end, right) ? right : cut.end;
    const s = { start: Math.max(0, snap(start)), end: Math.min(snap(end), snap(p.end)) }, last = out.at(-1);
    if (s.end <= s.start) continue;
    if (last && s.start - last.end < SCRAP && isEmpty(last.end, s.start)) last.end = Math.max(last.end, s.end); else out.push(s);
  }
  return out;
}

// ---------------------------------------------------------------- pauses

/** A silence before word `at`; `at` is the number of words for the one at the end. */
export interface Pause extends Span { at: number; length: number }

/** Shorter ones are how people talk. */
export const SHORTEST_PAUSE = 0.5;

/**
 * Pauses between two words that are said in one go: the same clip, or clips that touch. `silent` finds where it is
 * really quiet between two times.
 */
export function pausesIn(words: readonly Span[], spoken: readonly Span[], silent: (from: number, to: number) => Span = (start, end) => ({ start, end })): Pause[] {
  const out: Pause[] = [];
  let k = 0;
  for (let at = 1; at < words.length; at++) {
    const start = words[at - 1].end, end = words[at].start;
    if (end - start < SHORTEST_PAUSE) continue;
    while (k < spoken.length - 1 && spoken[k].end < end - 1e-6) k++;
    if (!spoken[k] || spoken[k].start > start + 1e-6 || spoken[k].end < end - 1e-6) continue;
    const s = silent(start, end);
    if (s.end - s.start >= SHORTEST_PAUSE) out.push({ at, start: s.start, end: s.end, length: s.end - s.start });
  }
  return out;
}

/** Stretches in which clips follow each other without a hole. */
export function unbroken(items: readonly Span[]): Span[] {
  const out: Span[] = [];
  for (const { start, end } of [...items].sort((a, b) => a.start - b.start)) {
    const last = out.at(-1);
    if (last && start <= last.end + 1e-3) last.end = Math.max(last.end, end); else out.push({ start, end });
  }
  return out;
}

/** Cuts that leave `keep` seconds of each pause, half on either side. */
export const pauseCuts = (p: CutPlace, pauses: readonly Pause[], keep: number): Span[] =>
  tidyCuts(p, pauses.filter((x) => x.length > keep).map((x) => ({ start: x.start + keep / 2, end: x.end - keep / 2 })));
