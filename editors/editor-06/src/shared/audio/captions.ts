// "Paste your script and it is timed to the speech": splits text into captions and spreads them over the speech.
import type { Range } from './base';
import { mergeRanges } from './silence';

export interface TimedText { text: string; start: number; end: number }

export interface TranscriptOptions {
  /** Characters per line. */
  maxChars?: number;
  /** Lines per caption; a caption with several lines contains \n. */
  maxLines?: number;
  /** Characters per second people can read; captions stay longer if there is room. */
  maxCps?: number;
  /** Seconds a caption stays at least, if there is room. */
  minDuration?: number;
}

interface Token { text: string; /** Written directly after the one before, as in Japanese. */ glued: boolean; /** A new line of the script starts here. */ hard: boolean; /** Seconds of silence before it, where the speech is known. */ pause?: number }

const SENTENCE_END = /[.!?…。！？]["'”’»)\]]*$/;
const CLAUSE_END = /[,;:，、；：–—]["'”’»)\]]*$/;
const NO_SPACES = /[\u3040-\u30ff\u3400-\u9fff\uf900-\ufaff\u0e00-\u0e7f]/;
/** Words that belong to what follows: a line should not end with them. */
const LEADING = new Set('a an the of to in on at by for with from and or but my your our his her their this that these those is are was were be not i we you he she they it der die das den dem ein eine einen einem einer zu zum zur von vom im am und oder aber mit für auf in ich wir du er sie es ist sind nicht le la les un une des de du et ou à el los las una y o en con por para il lo gli e di da'.split(' '));
/** Words before which a line can well end. */
const JOINING = new Set('and or but because that which who when while where how what why so then if wie was warum und oder aber weil dass denn wenn während wo also dann ob et ou mais parce que qui quand y o pero porque cuando si e ma perché quando se'.split(' '));

const plain = (word: string) => word.toLowerCase().replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '');

/** The parts of a script that always start a new caption: its lines if they have the size of captions, else its paragraphs. */
export function scriptParts(text: string, { maxChars = 42, maxLines = 1 }: TranscriptOptions = {}): string[] {
  const lines = text.replace(/\r\n?/g, '\n').split('\n').map((l) => l.trim()), filled = lines.filter(Boolean);
  // Short lines were broken on purpose; long ones are paragraphs or wrapped text.
  if (filled.length > 1 && filled.every((l) => l.length <= limitOf(maxChars, maxLines))) return filled;
  return lines.join('\n').split(/\n{2,}/).map((part) => part.trim()).filter(Boolean);
}

function tokenize(part: string, limit: number): Token[] {
  const out: Token[] = [];
  for (const word of part.split(/\s+/)) {
    (NO_SPACES.test(word) ? segments(word) : pieces(word, limit)).forEach((text, i) => out.push({ text, glued: i > 0, hard: !out.length }));
  }
  return out;
}
function segments(word: string): string[] {
  const out: string[] = [];
  for (const { segment, isWordLike } of new Intl.Segmenter(undefined, { granularity: 'word' }).segment(word)) {
    if (!isWordLike && out.length) out[out.length - 1] += segment; else out.push(segment);
  }
  return out;
}
function pieces(word: string, limit: number): string[] {
  if (word.length <= limit) return [word];
  const chars = [...word], out: string[] = [];
  for (let i = 0; i < chars.length; i += limit) out.push(chars.slice(i, i + limit).join(''));
  return out;
}

const join = (tokens: Token[]) => tokens.reduce((s, t, i) => s + (i && !t.glued ? ' ' : '') + t.text, '');

/** How bad it is to end a line between two words. The longer somebody pauses there, the better. */
const breakCost = (before: Token, after: Token): number => textCost(before, after) * Math.max(0, 1 - (after.pause ?? 0) / 0.6);
function textCost(before: Token, after: Token): number {
  if (after.hard || SENTENCE_END.test(before.text)) return 0;
  if (CLAUSE_END.test(before.text)) return 1;
  if (after.glued) return 3;
  if (JOINING.has(plain(after.text))) return 1.6;
  return LEADING.has(plain(before.text)) ? 6 : 3;
}

/** What a single word costs that is no sentence: two halves of about the same length read better. */
const LONELY = 4;

/** Splits text at the best places into pieces of at most `limit` characters. */
function splitTokens(tokens: Token[], limit: number): Token[][] {
  const n = tokens.length, best = new Array<number>(n + 1).fill(Infinity), from = new Array<number>(n + 1).fill(0);
  best[0] = 0;
  for (let end = 1; end <= n; end++) {
    let length = 0, inner = 0;
    for (let start = end - 1; start >= 0; start--) {
      const t = tokens[start];
      length += t.text.length + (start < end - 1 && !tokens[start + 1].glued ? 1 : 0);
      if (start < end - 1) {
        if (tokens[start + 1].hard) break;
        if (SENTENCE_END.test(t.text)) inner++;
      }
      if (length > limit && start < end - 1) break;
      // Two short sentences can share a caption, the end of one and the start of the next should not.
      const complete = SENTENCE_END.test(tokens[end - 1].text) && (start === 0 || t.hard || SENTENCE_END.test(tokens[start - 1].text));
      const empty = 1 - Math.min(1, length / limit);
      const lonely = end - start === 1 && !complete ? LONELY : 0;
      const cost = best[start] + 1 + 4 * empty * empty + lonely + inner * (complete ? 1.5 : 8) + (end < n ? breakCost(tokens[end - 1], tokens[end]) : 0);
      if (cost < best[end]) { best[end] = cost; from[end] = start; }
    }
  }
  const out: Token[][] = [];
  for (let end = n; end > 0; end = from[end]) out.unshift(tokens.slice(from[end], end));
  return out;
}

/** Breaks one caption into lines of about equal length. */
function wrap(tokens: Token[], maxChars: number, maxLines: number): string {
  const whole = join(tokens);
  if (maxLines <= 1 || whole.length <= maxChars) return whole;
  let top = whole, cost = Infinity;
  for (let i = 1; i < tokens.length; i++) {
    const first = join(tokens.slice(0, i));
    if (first.length > maxChars) break;
    const rest = wrap(tokens.slice(i), maxChars, maxLines - 1);
    const widths = [first, ...rest.split('\n')].map((l) => l.length), widest = Math.max(...widths);
    const c = Math.max(0, widest - maxChars) * 10 + (widest - Math.min(...widths)) / 4 + breakCost(tokens[i - 1], tokens[i]);
    if (c < cost) { cost = c; top = `${first}\n${rest}`; }
  }
  return top;
}

/** Characters that fit into a caption whose lines cannot all be full. */
const limitOf = (maxChars: number, maxLines: number) => (maxLines > 1 ? Math.floor(maxChars * maxLines * 0.92) : maxChars);

function toCaptions(text: string | string[], maxChars: number, maxLines: number): Token[][] {
  const limit = limitOf(maxChars, maxLines), given = typeof text === 'string' ? [text] : text;
  return given.flatMap((g) => splitTokens(scriptParts(g, { maxChars, maxLines }).flatMap((part) => tokenize(part, limit)), limit)).filter((c) => c.length > 0);
}

/** Text split into captions, without times. */
export const splitCaptions = (text: string | string[], { maxChars = 42, maxLines = 1 }: TranscriptOptions = {}): string[] =>
  toCaptions(text, maxChars, maxLines).map((c) => wrap(c, maxChars, maxLines));

/** A silence this long always ends a caption: the next words must not be seen before they are said. */
const LONG_PAUSE = 0.8;

/** Divides spoken words into captions. `from`..`to` are the words of each. `pause`: seconds of silence before a word. */
export function groupWords(words: readonly { text: string; pause: number }[], { maxChars = 42, maxLines = 1 }: TranscriptOptions = {}): { from: number; to: number; text: string }[] {
  const tokens = words.map((w, i): Token => ({
    text: w.text, pause: w.pause, hard: i > 0 && w.pause >= LONG_PAUSE,
    glued: i > 0 && NO_SPACES.test(w.text[0] ?? '') && NO_SPACES.test(words[i - 1].text.replace(/[\p{P}]+$/u, '').at(-1) ?? ''),
  }));
  let from = 0;
  return splitTokens(tokens, limitOf(maxChars, maxLines)).map((part) => ({ from, to: from += part.length, text: wrap(part, maxChars, maxLines) }));
}

/** About how long it takes to say, in syllables. */
function spokenLength(tokens: Token[]): number {
  let sum = 0;
  for (const { text } of tokens) {
    if (NO_SPACES.test(text)) { sum += [...text].length * 0.8; continue; }
    const digits = (text.match(/\d/g) ?? []).length;
    const vowels = (text.toLowerCase().match(/[aeiouyäöüáéíóúàèìòùâêîôûãõåæøаеёиоуыэюя]+/g) ?? []).length;
    // A final e is silent in English and French, but not in German.
    const silent = /[^aeiouyl]e[^\p{L}]*$/iu.test(text) && vowels > 1 ? 0.5 : 0;
    sum += Math.max(1, vowels) - silent + digits * 1.2 + text.length * 0.08;
  }
  return sum;
}

/** Speech time without the pauses, and the way back to real time. */
class SpeechClock {
  /** Speech time at which each range ends, and the pause after it. */
  readonly ends: number[] = [];
  readonly pauses: number[] = [];
  readonly total: number;
  constructor(private readonly speech: Range[]) {
    let sum = 0;
    speech.forEach((r, i) => { sum += r.end - r.start; this.ends.push(sum); this.pauses.push(i + 1 < speech.length ? speech[i + 1].start - r.end : 0); });
    this.total = sum;
  }
  /** At a pause, `before` tells whether its beginning or its end is meant. */
  toTime(at: number, before: boolean): number {
    let i = 0;
    while (i < this.ends.length - 1 && (before ? at > this.ends[i] + 1e-6 : at >= this.ends[i] - 1e-6)) i++;
    const r = this.speech[i];
    return Math.min(r.end, Math.max(r.start, r.end - (this.ends[i] - at)));
  }
}

interface Place { at: number; /** Pause at this place, 0 inside speech */ pause: number; cost: number; from: number }

/**
 * Times a script to the speech. `text` is the whole script, or a list of captions that stay separate.
 * `speech` are the parts of the timeline in which somebody talks (see timelineActivity).
 *
 * Longer words take longer to say; the ends of sentences are drawn to the pauses between the ranges.
 */
export function timeTranscript(text: string | string[], speech: Range[], options: TranscriptOptions = {}): TimedText[] {
  const { maxChars = 42, maxLines = 1, maxCps = 20, minDuration = 0.7 } = options;
  const captions = toCaptions(text, maxChars, maxLines), ranges = mergeRanges(speech.filter((r) => r.end > r.start), 0.12);
  if (!captions.length || !ranges.length) return [];
  const clock = new SpeechClock(ranges);
  const cuts = placeCuts(captions, clock);
  const round = (t: number) => Math.round(t * 1000) / 1000;
  const out = captions.map((c, i) => ({ text: wrap(c, maxChars, maxLines), start: clock.toTime(cuts[i], false), end: clock.toTime(cuts[i + 1], true) }));
  out.forEach((c, i) => {
    const room = i + 1 < out.length ? out[i + 1].start : c.end + 1;
    c.end = Math.min(room, Math.max(c.end, c.start + Math.max(minDuration, c.text.length / maxCps)));
    // A blink of nothing between two captions looks like a mistake.
    if (room - c.end < 0.25 && i + 1 < out.length) c.end = room;
  });
  return out.map((c) => ({ text: c.text, start: round(c.start), end: round(c.end) })).filter((c) => c.end > c.start);
}

/** Speech times at which each caption starts, plus the end. */
function placeCuts(captions: Token[][], clock: SpeechClock): number[] {
  const { ends, pauses, total } = clock;
  const weights = captions.map(spokenLength), sum = weights.reduce((a, b) => a + b, 0);
  const expected = weights.map((w) => (w / sum) * total);
  const reach = Math.min(12, Math.max(2.5, total * 0.05)), grid = reach / 25;
  const unused = (p: number) => (p < 0.2 ? 0 : Math.min(p, 1.2) * 2.5);
  const passed = [0];
  for (const p of pauses) passed.push(passed[passed.length - 1] + unused(p));
  /** Cost of all pauses before speech time `at`. */
  const pausesBefore = (at: number) => { let lo = 0, hi = ends.length; while (lo < hi) { const m = (lo + hi) >> 1; if (ends[m] < at - 1e-6) lo = m + 1; else hi = m; } return passed[lo]; };

  let layer: Place[] = [{ at: 0, pause: 0, cost: 0, from: -1 }];
  const layers = [layer];
  let natural = 0;
  captions.forEach((caption, i) => {
    natural += expected[i];
    const last = i === captions.length - 1;
    const places: Place[] = [];
    if (last) places.push({ at: total, pause: 0, cost: Infinity, from: -1 });
    else {
      for (let at = natural - reach; at <= natural + reach; at += grid) if (at > 0 && at < total) places.push({ at, pause: 0, cost: Infinity, from: -1 });
      ends.forEach((at, j) => { if (Math.abs(at - natural) <= reach && at < total - 1e-6) places.push({ at, pause: pauses[j], cost: Infinity, from: -1 }); });
      if (!places.length) places.push({ at: natural, pause: 0, cost: Infinity, from: -1 });
    }
    const text = caption[caption.length - 1].text;
    const strength = SENTENCE_END.test(text) ? 1 : CLAUSE_END.test(text) ? 0.4 : 0.1;
    const passedAt = layer.map((q) => pausesBefore(q.at + 2e-6));
    for (const p of places) {
      const place = last ? 0 : p.pause > 0 ? -strength * Math.min(1, p.pause) : 1.5 * strength;
      const pausesAt = pausesBefore(p.at);
      layer.forEach((q, j) => {
        const length = p.at - q.at;
        // Captions never swap places; squeezing one to nothing is the last resort.
        const off = Math.log(Math.max(length, expected[i] * 0.02) / expected[i]);
        const inside = Math.max(0, pausesAt - passedAt[j]);
        const c = q.cost + place + 3 * off * off + inside + (length <= 0 ? 1000 - length * 100 : 0);
        if (c < p.cost) { p.cost = c; p.from = j; }
      });
    }
    layer = places;
    layers.push(layer);
  });
  const cuts: number[] = [];
  let j = 0;
  for (let i = layers.length - 1; i >= 0; i--) { cuts.unshift(layers[i][j].at); j = layers[i][j].from; }
  for (let i = 1; i < cuts.length; i++) cuts[i] = Math.max(cuts[i], cuts[i - 1]);
  return cuts;
}
