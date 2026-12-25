// Cleaning up what the model says: noise tags, loops and made-up phrases are
// removed, and word boundaries are moved onto the sound actually in the file.
import type { TranscriptWord } from '../types.ts';
import type { Region } from './audio.ts';

const HAS_TEXT = /[\p{L}\p{N}]/u;

/** remove [BLANK_AUDIO], (music), *laughs*, music notes and bare punctuation */
export function stripTags(words: TranscriptWord[]): TranscriptWord[] {
  let joined = '';
  const spans = words.map((w) => {
    const from = joined.length;
    joined += w.text.trim();
    const to = joined.length;
    joined += ' ';
    return { from, to };
  });
  const cut = new Uint8Array(joined.length);
  const tags = /\[[^\]]*\]|\([^)]*\)|\{[^}]*\}|<\|[^|]*\|>|♪[^♪]*♪|(?<=^|\s)\*[^*]*\p{L}[^*]*\*(?=$|\s|[.,!?])/gu;
  for (const match of joined.matchAll(tags)) cut.fill(1, match.index, match.index + match[0].length);
  const out: TranscriptWord[] = [];
  words.forEach((w, i) => {
    let text = '';
    for (let c = spans[i].from; c < spans[i].to; c++) if (!cut[c]) text += joined[c];
    text = text.replace(/[[\]{}♪♫�]/g, '').trim();
    if (HAS_TEXT.test(text)) out.push({ ...w, text });
  });
  return out;
}

const normal = (text: string) => text.toLowerCase().replace(/[^\p{L}\p{N}']+/gu, '');

/** seconds of [start, end] that lie in one of the regions */
export function overlap(start: number, end: number, regions: Region[]): number {
  let sum = 0;
  for (const r of regions) {
    if (r.start >= end) break;
    sum += Math.max(0, Math.min(end, r.end) - Math.max(start, r.start));
  }
  return sum;
}

function coverage(words: TranscriptWord[], regions: Region[]): number {
  let covered = 0;
  let total = 0;
  for (const w of words) {
    const end = Math.max(w.end, w.start + 0.02);
    covered += overlap(w.start, end, regions);
    total += end - w.start;
  }
  return total > 0 ? covered / total : 0;
}

/**
 * The model sometimes gets stuck and says the same thing again and again. People
 * repeat themselves too ("no, no, no"), so only long runs are shortened.
 */
export function collapseRepeats(words: TranscriptWord[], regions: Region[]): TranscriptWord[] {
  const keys = words.map((w) => normal(w.text));
  const out: TranscriptWord[] = [];
  let i = 0;
  while (i < words.length) {
    let best: { n: number; count: number } | null = null;
    for (let n = 1; n <= 10 && i + 2 * n <= words.length; n++) {
      let count = 1;
      while (i + (count + 1) * n <= words.length) {
        let same = true;
        for (let k = 0; k < n && same; k++) same = keys[i + count * n + k] === keys[i + k];
        if (!same) break;
        count++;
      }
      if (count < 3) continue;
      const run = words.slice(i, i + n * count);
      const durations = run.map((w) => w.end - w.start).sort((a, b) => a - b);
      const weak = durations[durations.length >> 1] < 0.08 || coverage(run, regions) < 0.5;
      const stuck = weak ? count >= 3 && n * count >= 4 : n === 1 ? count >= 6 : count >= 4;
      if (stuck && (!best || n * count > best.n * best.count)) best = { n, count };
    }
    if (!best) {
      out.push(words[i++]);
      continue;
    }
    const keep = best.n === 1 ? 3 : best.n === 2 ? 2 : 1;
    out.push(...words.slice(i, i + best.n * keep));
    i += best.n * best.count;
  }
  return out;
}

/** credits that only ever come from the training data */
const CREDITS = /amara\.org|subtitles by|subtitled by|transcription by|transcribed by|captions by|untertitel(ung)? (von|im auftrag)|sous-titr/i;
/** what the model tends to say when it hears nothing */
const FILLERS_OF_SILENCE = new Set([
  'you', 'thankyou', 'thankyouverymuch', 'thanksforwatching', 'thankyouforwatching', 'thanksforlistening',
  'pleasesubscribe', 'bye', 'byebye', 'okay', 'so', 'vielendank', 'merci', 'gracias',
]);

/** drop words with no sound under them and stock phrases heard in noise */
export function dropPhantoms(words: TranscriptWord[], regions: Region[]): TranscriptWord[] {
  const near = regions.map((r) => ({ start: r.start - 0.3, end: r.end + 0.3 }));
  const out: TranscriptWord[] = [];
  let sentence: TranscriptWord[] = [];
  const flush = () => {
    if (!sentence.length) return;
    const text = sentence.map((w) => w.text).join(' ');
    const made = CREDITS.test(text) || (FILLERS_OF_SILENCE.has(normal(text)) && coverage(sentence, regions) < 0.35);
    if (!made) out.push(...sentence.filter((w) => overlap(w.start, Math.max(w.end, w.start + 0.05), near) > 0));
    sentence = [];
  };
  for (const w of words) {
    const last = sentence[sentence.length - 1];
    if (last && (w.start - last.end > 0.8 || /[.!?。！？]$/.test(last.text))) flush();
    sentence.push(w);
  }
  flush();
  return out;
}

/** a silence shorter than this is a stop inside a word as often as a gap between two */
const GAP = 0.03;
/** a stretch of sound shorter than this is a click */
const CLICK = 0.04;
/** sound this close to a word, and to no other, is part of it */
const REACH = 0.3;

/** "um", "umum", "uh", "erm", "ähm" and their longer spellings */
const HESITATION = /^((u+h*m+)+|u+h+|e+r+m*|h+m+|m+h*m+|a+h+|e+h+|ä+h*m*|ö+h*m*)$/;
/** words that begin with a sound that stops or hisses: easy to find the start of */
const SHARP_START = /^[bcdfgkpqstvxz]/;

/** how much too early the model tends to put a word that runs on from the one before */
const LEAD = 0.04;
/** words that begin or end with a hiss, as they are mostly spelled */
const HISS_START = /^(s|z|j|ch|c[eiy])/;
const HISS_END = /(s|x|sh|ch|ce|se|ze)$/;
/** brightness (see analyzePcm) above which a sound is a hiss */
const HISS = 0.12;

/** where the previous word may end and the next may begin, and how unlikely that is */
interface Edge {
  from: number;
  to: number;
  cost: number;
}

/** the stretches of an envelope that are quiet for at least GAP, in seconds */
export function quietStretches(db: Float32Array, step: number, threshold: number): Region[] {
  const out: Region[] = [{ start: -10, end: 0 }];
  let from = 0;
  for (let i = 0; i <= db.length; i++) {
    if (i < db.length && db[i] < threshold) continue;
    if ((i - from) * step >= GAP - 1e-9) {
      const last = out[out.length - 1];
      if (from === 0) last.end = i * step;
      else out.push({ start: from * step, end: i * step });
    }
    from = i + 1;
  }
  const end = db.length * step;
  const last = out[out.length - 1];
  if (last.end >= end - 1e-6 && out.length > 1) last.end = end + 10;
  else out.push({ start: end, end: end + 10 });
  return out;
}

/**
 * Where a hesitation really ends when the next word follows without a pause. A drawn-out
 * "m" is often timed as part of that next word; if the word starts with a stop or a hiss,
 * the first clear break in the sound is where it begins. null when there is none to see.
 */
function hesitationEnd(filler: TranscriptWord, next: TranscriptWord, db: Float32Array, bright: Float32Array, step: number, threshold: number): number | null {
  const first = Math.max(Math.round((filler.start + 0.08) / step), Math.round((next.start - 0.1) / step));
  const last = Math.min(db.length - 1, Math.round(Math.min(next.start + 0.3, Math.max(next.end, next.start + 0.1) + 0.05) / step));
  const sounding = Array.from(db.subarray(Math.round(filler.start / step), first)).filter((v) => v >= threshold);
  if (!sounding.length) return null;
  const usual = sounding.sort((a, b) => a - b)[sounding.length >> 1];
  for (let i = first; i <= last; i++) {
    if (db[i] < threshold || db[i] < usual - 12) {
      let low = i;
      for (let j = i + 1; j <= Math.min(db.length - 1, i + 4); j++) if (db[j] < db[low]) low = j;
      return low * step;
    }
    if (bright[i] > 0.08) return i * step;
  }
  return null;
}

/**
 * The model only says roughly when a word is spoken; the sound says exactly. Every word
 * gets the boundaries a cut can be placed at: a silence between two words where there is
 * one, else the quietest moment near the model's time. All sound next to a word belongs
 * to it, so that no part of it is left outside and lost with a neighbouring word.
 * `words` are in file time and in order; `db` is the level of every `step` seconds.
 */
export function snapToSound(
  words: TranscriptWord[],
  db: Float32Array,
  step: number,
  threshold: number | null,
  bright: Float32Array = new Float32Array(db.length),
): TranscriptWord[] {
  const n = words.length;
  if (!n || !db.length || threshold === null) return words.map((w) => ({ ...w }));
  const quiet = quietStretches(db, step, threshold);
  const level = (t: number) => db[Math.max(0, Math.min(db.length - 1, Math.floor(t / step)))];

  /** silences that reach into [a, b], rated by how far they are from t; long ones are likelier */
  const silences = (t: number, a: number, b: number): Edge[] => {
    let lo = 0, hi = quiet.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (quiet[mid].end < a) lo = mid + 1;
      else hi = mid;
    }
    const out: Edge[] = [];
    for (let i = lo; i < quiet.length && quiet[i].start <= b; i++) {
      const q = quiet[i];
      const away = Math.max(0, q.start - t, t - q.end);
      out.push({ from: q.start, to: q.end, cost: away - Math.min(0.3, q.end - q.start) });
    }
    return out;
  };
  /** the quietest moments around t, for words that run into each other */
  const dips = (t: number): Edge[] => {
    const at: { t: number; cost: number }[] = [];
    for (let p = t - 0.1; p <= t + 0.1001; p += step) {
      at.push({ t: p, cost: Math.abs(p - t) + 0.04 + Math.max(0, level(p) - threshold) * 0.008 });
    }
    return at.sort((x, y) => x.cost - y.cost).slice(0, 6).map((d) => ({ from: d.t, to: d.t, cost: d.cost }));
  };
  const hiss = (i: number) => i >= 0 && i < db.length && bright[i] > HISS && db[i] >= threshold;
  /**
   * Where a hiss sets in (`starts`) or dies away near t. When only one of two words that
   * run into each other has one at that side, this is the plainest boundary there is.
   */
  const hisses = (t: number, starts: boolean): Edge[] => {
    const out: Edge[] = [];
    for (let i = Math.round((t - 0.12) / step); i <= Math.round((t + 0.18) / step); i++) {
      // at least 40 ms of hiss on one side, at least 20 ms without on the other
      const sign = starts ? 1 : -1;
      const first = starts ? i : i - 1;
      if ([0, 1, 2, 3].every((j) => hiss(first + sign * j)) && !hiss(first - sign) && !hiss(first - 2 * sign)) {
        out.push({ from: i * step, to: i * step, cost: -0.2 + 0.2 * Math.abs(i * step - t) });
      }
    }
    return out;
  };

  const edges: Edge[][] = [];
  /** how early the model was after a hesitation; the words that follow are early too, less and less */
  let early = { at: -1, by: 0 };
  for (let k = 0; k <= n; k++) {
    if (k === 0) {
      const t = words[0].start;
      edges.push([...silences(t, t - 0.6, t + 0.25), { from: t, to: t, cost: 0.1 }]);
    } else if (k === n) {
      const w = words[n - 1];
      const t = Math.max(w.end, w.start + 0.05);
      edges.push([...silences(t, w.start + 0.05, t + 0.8), { from: t, to: t, cost: 0.1 }]);
    } else {
      const t = words[k].start + early.by * Math.max(0, 1 - (words[k].start - early.at));
      const found = [...silences(t, t - 0.35, t + 0.25), ...dips(t + LEAD)];
      const hissBefore = HISS_END.test(normal(words[k - 1].text));
      const hissAfter = HISS_START.test(normal(words[k].text));
      if (hissBefore !== hissAfter) found.push(...hisses(t + LEAD, hissAfter));
      if (HESITATION.test(normal(words[k - 1].text)) && SHARP_START.test(normal(words[k].text))) {
        const end = hesitationEnd(words[k - 1], words[k], db, bright, step, threshold);
        if (end !== null && !quiet.some((q) => q.end >= words[k].start - 0.1 && q.start <= end + 0.02)) {
          found.push({ from: end, to: end, cost: -0.25 });
          early = { at: words[k].start, by: Math.max(0, end - words[k].start) };
        }
      }
      edges.push(found);
    }
  }

  // the cheapest way to give every word its own stretch, one edge after the other
  const best: number[][] = [edges[0].map((e) => e.cost)];
  const from: number[][] = [edges[0].map(() => 0)];
  for (let k = 1; k <= n; k++) {
    // how long saying the word takes at the least
    const need = Math.min(0.3, 0.045 * [...words[k - 1].text.replace(/[^\p{L}\p{N}]/gu, '')].length);
    best.push([]);
    from.push([]);
    for (const e of edges[k]) {
      let low = Infinity, arg = 0;
      for (let j = 0; j < edges[k - 1].length; j++) {
        const length = e.from - edges[k - 1][j].to;
        const cost = best[k - 1][j] + (length >= 0.03 ? Math.max(0, need - length) * 2 : 10 + (0.03 - length));
        if (cost < low) (low = cost), (arg = j);
      }
      best[k].push(low + e.cost);
      from[k].push(arg);
    }
  }
  const chosen: Edge[] = new Array(n + 1);
  let at = best[n].indexOf(Math.min(...best[n]));
  for (let k = n; k >= 0; k--) {
    chosen[k] = edges[k][at];
    at = from[k][at];
  }
  const out = words.map((w, i) => ({ text: w.text, start: chosen[i].to, end: Math.max(chosen[i].to + 0.02, chosen[i + 1].from) }));

  // nobody pauses for long in the middle of a word: keep the side the model pointed at
  for (let i = 0; i < n; i++) {
    const w = out[i];
    for (const q of quiet) {
      if (q.end - q.start < 0.2 || q.start <= w.start || q.end >= w.end) continue;
      if (words[i].start >= q.start) w.start = q.end;
      else w.end = q.start;
    }
  }
  return absorbSound(out, quiet);
}

/** sound that no word covers is given to the word next to it */
function absorbSound(words: TranscriptWord[], quiet: Region[]): TranscriptWord[] {
  const hesitation = words.map((w) => HESITATION.test(normal(w.text)));
  let next = 0;
  for (let q = 1; q < quiet.length; q++) {
    const sound = { start: quiet[q - 1].end, end: quiet[q].start };
    if (sound.end - sound.start < CLICK) continue;
    // the parts of this stretch of sound that lie between words
    let at = sound.start;
    while (next < words.length && words[next].end <= at + 1e-6) next++;
    for (let i = next; at < sound.end - 1e-6; i++) {
      const word = words[i];
      const end = Math.min(sound.end, word ? word.start : sound.end);
      if (end - at >= 0.01) {
        const before = i > 0 ? at - words[i - 1].end : Infinity;
        const after = word ? word.start - end : Infinity;
        // continuous with a hesitation: that is its tail; else a real word comes first
        const rank = (gap: number, filler: boolean) => (gap > REACH ? Infinity : filler ? (gap <= 0.04 ? gap - 1 : gap + 1) : gap);
        const left = rank(before, i > 0 && hesitation[i - 1]);
        const right = rank(after, !!word && hesitation[i]);
        if (left <= right && left < Infinity) words[i - 1].end = end;
        else if (right < Infinity) word.start = at;
      }
      if (!word || word.end >= sound.end) break;
      at = Math.max(at, word.end);
    }
  }
  return words;
}

/** keep words in order, without overlaps, inside the file, rounded to milliseconds */
export function tidy(words: TranscriptWord[], duration: number): TranscriptWord[] {
  const out: TranscriptWord[] = [];
  let previous = 0;
  for (const w of words) {
    const start = Math.min(Math.max(w.start, previous), Math.max(0, duration - 0.02));
    const end = Math.min(Math.max(w.end, start + 0.02), duration);
    const last = out[out.length - 1];
    if (last && last.end > start) last.end = Math.max(last.start + 0.01, start);
    out.push({ text: w.text, start, end });
    previous = start + 0.01;
  }
  const round = (v: number) => Math.round(v * 1000) / 1000;
  return out.map((w) => ({ text: w.text, start: round(w.start), end: round(Math.max(w.end, w.start + 0.01)) }));
}

const CJK = /^[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}ー、。！？]+$/u;

/** Chinese, Japanese and Thai come out one character at a time: group them into short phrases */
export function groupCharacters(words: TranscriptWord[], most = 4): TranscriptWord[] {
  const out: TranscriptWord[] = [];
  for (const w of words) {
    const last = out[out.length - 1];
    if (
      last && CJK.test(w.text) && CJK.test(last.text) && w.start - last.end < 0.2 &&
      [...last.text].length + [...w.text].length <= most && !/[、。！？]$/.test(last.text)
    ) {
      last.text += w.text;
      last.end = w.end;
    } else out.push({ ...w });
  }
  return out;
}
