import { isSpaceless } from '../../shared/text/languages.ts';

/** Makes words with exact times out of the pieces of text that the speech model writes. */

export interface Token {
  text: string;
  p: number;
  /** Milliseconds at which the model listened most when it wrote this. */
  tDtw: number;
}
/** Times are seconds. `p` says how sure the model was, from 0 to 1. */
export interface SpokenWord { w: string; s: number; e: number; p: number }

const HOP = 0.01;

/** Volume in decibels, 100 times per second. */
export function envelope(sound: Int16Array, rate = 16000): Float32Array {
  const size = Math.round(rate * HOP);
  const raw = Float32Array.from({ length: Math.floor(sound.length / size) }, (_, i) => {
    let sum = 0;
    for (let k = i * size; k < (i + 1) * size; k++) sum += sound[k] * sound[k];
    return sum / size / 32768 ** 2;
  });
  return raw.map((v, i) => 10 * Math.log10(((raw[i - 1] ?? v) + v * 2 + (raw[i + 1] ?? v)) / 4 + 1e-9));
}

interface Draft { w: string; p: number; from: number; to: number }

function draftsOf(tokens: readonly Token[]): Draft[] {
  const drafts: Draft[] = [];
  for (const t of tokens) {
    const text = t.text.trim();
    if (!text) continue;
    const letters = /[\p{L}\p{N}]/u.test(text);
    const last = drafts[drafts.length - 1];
    // Single dashes and music notes are no words.
    if (!letters && (/^\s/.test(t.text) || !last)) continue;
    if (last && !/^\s/.test(t.text) && !(letters && isSpaceless(text) && isSpaceless(last.w))) {
      last.w += text;
      if (letters) { last.to = Math.max(last.to, t.tDtw / 1000); last.p = Math.min(last.p, t.p); }
    } else drafts.push({ w: text, p: t.p, from: t.tDtw / 1000, to: t.tDtw / 1000 });
  }
  return drafts;
}

/** A silence of this length (in seconds) is always a pause. Shorter ones can also be a “p” or “t” inside a word. */
const PAUSE = 0.16;

export function wordsFrom(tokens: readonly Token[], volume: Float32Array): SpokenWord[] {
  const drafts = draftsOf(tokens);
  if (drafts.length === 0) return [];
  const sorted = Float32Array.from(volume).sort();
  const floor = sorted[Math.floor(sorted.length * 0.08)] ?? -90;
  const loud = sorted[Math.floor(sorted.length * 0.95)] ?? -20;
  const limit = Math.min(loud - 12, Math.max(floor + 7, loud - 38));
  const at = (t: number): number => Math.max(0, Math.min(volume.length - 1, Math.round(t / HOP)));

  /**
   * The model listens most to the last part of a word, so the next word begins
   * soon after that moment, a little later if the word was long. The volume
   * decides between the places near there.
   */
  const border = (a: Draft, b: Draft): { from: number; to: number } => {
    const letters = a.w.replace(/[^\p{L}\p{N}]/gu, '').length;
    const likely = a.to + Math.max(0, letters - 1) * 0.018;
    const first = at(a.to - 0.03);
    const last = Math.max(first + 1, at(Math.max(a.to + 0.02, b.from) - 0.02));
    let [low, high] = [Infinity, -Infinity];
    for (let i = first; i <= last; i++) { low = Math.min(low, volume[i]); high = Math.max(high, volume[i]); }
    let best = { from: likely, to: likely, cost: Infinity };
    for (let i = first; i <= last; i++) {
      let end = i;
      while (end < last && volume[end] < limit) end++;
      const silence = (end - i) * HOP;
      const [from, to] = silence >= 0.05 ? [i * HOP, end * HOP] : [i * HOP, i * HOP];
      const off = Math.max(0, from - likely, likely - to) / 0.07;
      const loudness = silence >= 0.05 ? 0 : (volume[i] - low) / Math.max(6, high - low);
      const cost = off * off + loudness * 0.5 - (silence >= PAUSE ? 1000 + silence * 100 : silence >= 0.05 ? 0.3 : 0);
      if (cost < best.cost) best = { from, to, cost };
      if (silence >= 0.05) i = end;
    }
    return best;
  };

  const words: SpokenWord[] = drafts.map((d) => ({ w: d.w, p: Math.round(d.p * 100) / 100, s: d.from, e: d.to }));
  const isQuiet = (i: number): boolean => volume[Math.max(0, Math.min(volume.length - 1, i))] < limit;
  const [head, tail] = [drafts[0], drafts[drafts.length - 1]];
  let start = at(head.from);
  while (start > at(head.from - 0.8) && !(isQuiet(start) && isQuiet(start - 3) && isQuiet(start - 6))) start--;
  words[0].s = start * HOP;
  for (let i = 1; i < drafts.length; i++) {
    const { from, to } = border(drafts[i - 1], drafts[i]);
    words[i - 1].e = from;
    words[i].s = to;
  }
  let end = at(tail.to + 0.04);
  while (end < at(tail.to + 0.7) && !(isQuiet(end) && isQuiet(end + 4))) end++;
  words[words.length - 1].e = end * HOP;

  let before = 0;
  for (const [i, word] of words.entries()) {
    // Nobody stretches a word over seconds. What is left is a pause that was too loud to be noticed.
    word.s = Math.max(before, word.s, drafts[i].from - 0.9);
    word.e = Math.max(word.s + 0.03, Math.min(word.e, drafts[i].to + 0.9));
    before = word.e;
    word.s = Math.round(word.s * 1000) / 1000;
    word.e = Math.round(word.e * 1000) / 1000;
  }
  return words;
}
