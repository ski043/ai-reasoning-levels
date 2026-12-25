// The transcript as a row of words and long pauses, and what cutting some of them removes.
import type { Range } from '../cut.ts';
import type { Caption, CaptionWord } from '../../../../shared/types.ts';

/** a silence between words at least this long is shown, seconds */
export const LONG_PAUSE = 0.8;
/** a breath that stays on either side of a cut pause */
const KEEP = 0.1;
/** how much of the pause before and after cut words goes with them, at most */
const TAKE_BEFORE = 0.06;
const TAKE_AFTER = 0.14;
/** silence that stays between a cut and the word next to it, where there is that much */
const BREATH = 0.04;

export interface Token {
  start: number;
  end: number;
  text: string;
  /** index of the word; a pause has none */
  word?: number;
}

/** words in order, with the long silences before, between and after them */
export function speechTokens(words: CaptionWord[], videoEnd: number): Token[] {
  const out: Token[] = [];
  const pause = (start: number, end: number) => {
    if (end - start >= LONG_PAUSE - 1e-6) out.push({ start, end, text: '' });
  };
  let heard = 0;
  words.forEach((w, i) => {
    pause(heard, w.start);
    out.push({ start: w.start, end: w.end, text: w.text, word: i });
    heard = Math.max(heard, w.end);
  });
  if (words.length) pause(heard, videoEnd);
  return out;
}

/**
 * The frame boundary (with `fps`) closest to `want` that keeps off the neighbouring word and
 * takes all of the cut one: `neighbour` is where the neighbour's sound stops or starts,
 * `own` where that of the cut word does. Where no frame does both, keeping the neighbour
 * whole counts four times as much.
 */
function onFrame(want: number, neighbour: number, own: number, side: 'start' | 'end', fps: number | undefined): number {
  if (!fps) return want;
  const dir = side === 'start' ? 1 : -1;
  let best = want, score = Infinity;
  for (let n = Math.floor(want * fps) - 1; n <= Math.ceil(want * fps) + 1; n++) {
    const t = n / fps;
    if (t < 0) continue;
    const harm = Math.max(0, (neighbour - t) * dir - 1e-6);
    const left = Math.max(0, (t - own) * dir - 1e-6);
    const s = 1000 * (4 * harm + left) + Math.abs(t - want);
    if (s < score) (score = s), (best = t);
  }
  return Math.round(best * 1e6) / 1e6;
}

/**
 * What to remove for the words from `i` to `j`: the words and a little of the pause around
 * them. Word times lie on the sound itself (see the server's snapToSound), so a cut that
 * stays between the neighbours' end and start takes nothing of theirs.
 */
export function cutSpan(words: CaptionWord[], i: number, j: number, fps?: number): Range {
  const first = words[i], last = words[j];
  const prev = i > 0 ? words[i - 1] : null;
  const next = j < words.length - 1 ? words[j + 1] : null;
  const share = (gap: number, most: number) => Math.min(most, Math.max(gap - BREATH, gap / 2));
  // a word that overlaps the cut one (two sounds at once) sets no limit
  const from = prev ? Math.min(prev.end, first.start) : 0;
  const to = next ? Math.max(next.start, last.end) : Infinity;
  const before = prev ? share(first.start - from, TAKE_BEFORE) : Math.min(TAKE_BEFORE, first.start);
  const after = next ? share(to - last.end, TAKE_AFTER) : 0.1;
  return {
    start: onFrame(first.start - before, from, first.start, 'start', fps),
    end: onFrame(last.end + after, to, last.end, 'end', fps),
  };
}

/** what to remove for every run of chosen words */
export function runRanges(words: CaptionWord[], chosen: Set<number>, fps?: number): Range[] {
  const out: Range[] = [];
  for (let i = 0; i < words.length; i++) {
    if (!chosen.has(i)) continue;
    let j = i;
    while (chosen.has(j + 1)) j++;
    out.push(cutSpan(words, i, j, fps));
    i = j;
  }
  return out;
}

/** what has to go for the chosen tokens: words with a little of the silence around them */
export function tokenRanges(tokens: Token[], words: CaptionWord[], chosen: Set<number>, fps?: number): Range[] {
  const out: Range[] = [];
  for (let i = 0; i < tokens.length; i++) {
    if (!chosen.has(i)) continue;
    let j = i;
    while (chosen.has(j + 1) && j + 1 < tokens.length) j++;
    const first = tokens[i], last = tokens[j];
    // the words in the run, if any: a run of one pause has none
    const said = tokens.slice(i, j + 1).flatMap((t) => (t.word === undefined ? [] : [t.word]));
    const span = said.length ? cutSpan(words, said[0], said[said.length - 1], fps) : null;
    let start: number, end: number;
    if (first.word === undefined) start = i === 0 ? first.start : first.start + KEEP;
    else start = span!.start;
    if (last.word === undefined) end = j === tokens.length - 1 ? last.end : last.end - KEEP;
    else end = span!.end;
    if (end - start > 0.04) out.push({ start: Math.max(0, start), end });
    i = j;
  }
  return out;
}

const bare = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}']/gu, '');

/** every place the searched words are said, as [first token, last token]; punctuation and case do not matter */
export function findPhrase(tokens: Token[], query: string): [number, number][] {
  const needle = query.split(/\s+/).map(bare).filter(Boolean).join(' ');
  if (!needle) return [];
  let text = '';
  const owner: number[] = [];
  tokens.forEach((t, i) => {
    const word = t.word === undefined ? '' : bare(t.text);
    if (!word) return;
    const add = text ? ` ${word}` : word;
    for (let k = 0; k < add.length; k++) owner.push(i);
    text += add;
  });
  const out: [number, number][] = [];
  for (let k = text.indexOf(needle); k >= 0; k = text.indexOf(needle, k + needle.length)) out.push([owner[k], owner[k + needle.length - 1]]);
  return out;
}

// ---------------------------------------------------------------- filler words

export const FILLERS = [
  { id: 'um', label: 'um, uh, erm', words: ['um', 'uh', 'uhm', 'erm', 'er', 'hmm', 'mm', 'mhm', 'ah', 'eh'], on: true },
  { id: 'aeh', label: 'äh, ähm', words: ['äh', 'ähm', 'ähh', 'ehm', 'öh', 'öhm'], on: true },
  { id: 'like', label: 'like', words: ['like'], on: false },
  { id: 'youknow', label: 'you know', words: ['you know'], on: false },
  { id: 'imean', label: 'I mean', words: ['i mean'], on: false },
  { id: 'basically', label: 'basically, actually, literally', words: ['basically', 'actually', 'literally'], on: false },
  { id: 'halt', label: 'halt, quasi, sozusagen', words: ['halt', 'quasi', 'sozusagen'], on: false },
];

const plain = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}' ]/gu, '');

/** a hesitation however long it was drawn out: "ummm", "uhh", "errr", "ähmm" */
const HESITATIONS: Record<string, RegExp> = {
  um: /^((u+h*m+)+|u+h+|e+r+m*|h+m+|m+h*m+|a+h+|e+h+)$/,
  aeh: /^(ä+h*m*|ö+h*m*|e+h+m+)$/,
};

/**
 * In some languages a hesitation of another is an ordinary word: "er" is German for "he"
 * and Norwegian for "is", "um" is Portuguese for "a". Those are left alone there.
 */
function ordinaryWords(words: { text: string }[]): Set<string> {
  const said = words.map((w) => plain(w.text));
  const often = (list: string[]) => said.filter((w) => list.includes(w)).length >= Math.max(2, said.length * 0.04);
  const out = new Set<string>();
  if (often(['und', 'der', 'die', 'das', 'ist', 'nicht', 'ich', 'wir', 'auch', 'ein', 'eine', 'aber', 'het', 'een', 'niet', 'och', 'ikke', 'og'])) {
    out.add('er').add('eh');
  }
  if (often(['não', 'uma', 'você', 'é', 'então', 'também', 'para'])) out.add('um');
  return out;
}

/** indexes of the words that are filler */
export function findFillers(words: { text: string }[], enabled: Set<string>): Set<number> {
  const groups = FILLERS.filter((f) => enabled.has(f.id));
  const list = groups.flatMap((f) => f.words);
  const single = new Set(list.filter((w) => !w.includes(' ')));
  const pairs = new Set(list.filter((w) => w.includes(' ')));
  const patterns = groups.flatMap((f) => HESITATIONS[f.id] ?? []);
  const kept = ordinaryWords(words);
  const out = new Set<number>();
  words.forEach((w, i) => {
    const said = plain(w.text);
    if (!kept.has(said) && (single.has(said) || patterns.some((p) => p.test(said)))) out.add(i);
    else if (i + 1 < words.length && pairs.has(`${said} ${plain(words[i + 1].text)}`)) out.add(i).add(i + 1);
  });
  return out;
}

// ---------------------------------------------------------------- retyping a caption

const roundMs = (v: number) => Math.round(v * 1000) / 1000;

/** pairs of positions that hold the same word in both lists (longest common run of words) */
function sameWords(a: string[], b: string[]): [number, number][] {
  const length = Array.from({ length: a.length + 1 }, () => new Array<number>(b.length + 1).fill(0));
  for (let i = a.length - 1; i >= 0; i--) {
    for (let j = b.length - 1; j >= 0; j--) length[i][j] = a[i] === b[j] ? length[i + 1][j + 1] + 1 : Math.max(length[i + 1][j], length[i][j + 1]);
  }
  const out: [number, number][] = [];
  for (let i = 0, j = 0; i < a.length && j < b.length; ) {
    if (a[i] === b[j]) out.push([i++, j++]);
    else if (length[i + 1][j] >= length[i][j + 1]) i++;
    else j++;
  }
  return out;
}

/** `parts` spread over [from, to] by their length */
function spread(parts: string[], from: number, to: number): CaptionWord[] {
  const total = parts.reduce((n, w) => n + w.length + 1, 0) || 1;
  let at = from;
  return parts.map((w) => {
    const start = at;
    at += ((w.length + 1) / total) * (to - from);
    return { text: w, start: roundMs(start), end: roundMs(at) };
  });
}

/**
 * New text for a caption. The words that stay keep their times, so that cutting by text
 * still cuts where they are heard; corrected or added words share the time of what they
 * replace.
 */
export function retype(c: Caption, text: string): void {
  c.text = text;
  const old = c.words;
  if (!old?.length) return;
  const parts = text.split(/\s+/).filter(Boolean);
  if (parts.length === old.length) {
    c.words = old.map((w, i) => ({ ...w, text: parts[i] }));
    return;
  }
  const same = sameWords(old.map((w) => bare(w.text)), parts.map(bare));
  const out: CaptionWord[] = [];
  let i = 0, j = 0;
  for (const [a, b] of [...same, [old.length, parts.length] as [number, number]]) {
    let added = parts.slice(j, b);
    if (added.length) {
      if (a > i) out.push(...spread(added, old[i].start, old[a - 1].end));
      else {
        // words put in between two others take part of the time of a neighbour
        const before = out.pop();
        if (before) out.push(...spread([before.text, ...added], before.start, before.end));
        else if (a < old.length) {
          out.push(...spread([...added, parts[b]], old[a].start, old[a].end));
          i = a + 1;
          j = b + 1;
          continue;
        }
      }
    }
    if (a < old.length) out.push({ ...old[a], text: parts[b] });
    i = a + 1;
    j = b + 1;
  }
  c.words = out;
}
