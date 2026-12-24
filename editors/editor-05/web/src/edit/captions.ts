import type { Captions, Cue, CueWord, Project } from '../../../shared/model/types.ts';
import { joinWords } from '../../../shared/text/languages.ts';
import { roundTime } from '../../../shared/timeline/time.ts';
import { newId } from '../lib/id.ts';
import { frame, onGrid } from './model.ts';

/** Reading, writing, splitting and joining captions. */

const TIME = /(?:(\d+):)?(\d{1,2}):(\d{1,2})[.,](\d{1,3})/;
const seconds = (m: RegExpMatchArray | null): number => (m ? Number(m[1] ?? 0) * 3600 + Number(m[2]) * 60 + Number(m[3]) + Number(m[4].padEnd(3, '0')) / 1000 : Number.NaN);

/** Understands SRT and WebVTT, also slightly broken ones. */
export function parseSubtitles(raw: string): { start: number; end: number; text: string }[] {
  const lines = raw.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').split('\n');
  const cues: { start: number; end: number; text: string }[] = [];
  for (let i = 0; i < lines.length; i++) {
    const [a, b] = lines[i].split(/-->/);
    if (b === undefined) continue;
    const start = seconds(TIME.exec(a));
    const end = seconds(TIME.exec(b));
    const text: string[] = [];
    while (i + 1 < lines.length && lines[i + 1].trim() !== '' && !lines[i + 1].includes('-->')) text.push(lines[++i]);
    // The number of the next caption may follow without an empty line.
    if (lines[i + 1]?.includes('-->') && /^\d+$/.test(text.at(-1)?.trim() ?? '')) text.pop();
    const plain = text.join('\n').replace(/<[^>]*>/g, '').replace(/\{\\[^}]*\}/g, '').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&nbsp;/g, ' ').trim();
    if (plain && Number.isFinite(start) && Number.isFinite(end) && end > start) cues.push({ start, end, text: plain });
  }
  return cues.sort((x, y) => x.start - y.start);
}

const stamp = (t: number, comma: boolean): string => {
  const ms = Math.round(t * 1000);
  const two = (n: number) => String(Math.floor(n)).padStart(2, '0');
  return `${two(ms / 3600000)}:${two((ms / 60000) % 60)}:${two((ms / 1000) % 60)}${comma ? ',' : '.'}${String(ms % 1000).padStart(3, '0')}`;
};
export const toSrt = (cues: readonly Cue[]): string => `${cues.map((c, i) => `${i + 1}\n${stamp(c.start, true)} --> ${stamp(c.end, true)}\n${c.text}\n`).join('\n')}`;
export const toVtt = (cues: readonly Cue[]): string => `WEBVTT\n\n${cues.map((c) => `${stamp(c.start, false)} --> ${stamp(c.end, false)}\n${c.text}\n`).join('\n')}`;
export const toPlain = (cues: readonly Cue[]): string => cues.map((c) => c.text.replace(/\s+/g, ' ')).join(' ').replace(/([.!?…]) /g, '$1\n');

/** Captions never overlap. A later one cuts off the one before, and those that begin together become one. */
export function tidyCues(p: Pick<Project, 'fps'>, cues: readonly Cue[]): Cue[] {
  const tidied: Cue[] = [];
  for (const c of [...cues].sort((a, b) => a.start - b.start)) {
    const start = onGrid(p, c.start);
    const end = Math.max(roundTime(start + frame(p)), onGrid(p, c.end));
    const before = tidied.at(-1);
    if (before && before.start >= start) tidied[tidied.length - 1] = { ...before, end: Math.max(before.end, end), text: before.text === c.text ? c.text : `${before.text}\n${c.text}`, words: undefined };
    else {
      if (before && before.end > start) tidied[tidied.length - 1] = { ...before, end: start };
      tidied.push({ ...c, start, end });
    }
  }
  return tidied;
}

/** For edits that move captions together with their clips. */
export function separateCues(p: Project): Project {
  const cues = p.captions?.cues;
  if (!cues || cues.every((c, i) => i === 0 || (cues[i - 1].start < c.start && cues[i - 1].end <= c.start + 1e-4))) return p;
  return { ...p, captions: { ...p.captions!, cues: tidyCues(p, cues) } };
}

export const withCues = (p: Project, style: Captions['style'], change: (cues: Cue[]) => Cue[]): Project => {
  const captions = p.captions ?? { cues: [], style };
  return { ...p, captions: { ...captions, cues: tidyCues(p, change(captions.cues)) } };
};

/** Splits a caption at a position in its text. The time is shared by length, or taken from the words. */
export function splitCue(cue: Cue, at: number): [Cue, Cue] | null {
  const left = cue.text.slice(0, at).trim();
  const right = cue.text.slice(at).trim();
  if (!left || !right) return null;
  const count = left.split(/\s+/).length;
  const known = cue.words && cue.words.length === cue.text.split(/\s+/).filter(Boolean).length ? cue.words : undefined;
  const middle = known ? (known[count - 1].e + known[count].s) / 2 : cue.start + ((cue.end - cue.start) * (left.length + 1)) / (left.length + right.length + 2);
  return [
    { ...cue, text: left, end: roundTime(middle), words: known?.slice(0, count) },
    { id: newId('q'), start: roundTime(middle), end: cue.end, text: right, ...(known ? { words: known.slice(count) } : {}) },
  ];
}

export function joinCues(a: Cue, b: Cue): Cue {
  const words = a.words && b.words ? [...a.words, ...b.words] : undefined;
  return { ...a, end: b.end, text: `${a.text.trimEnd()} ${b.text.trimStart()}`, words };
}

/** Keeps the times of the words when only the spelling was corrected. */
export function retext(cue: Cue, text: string): Cue {
  if (!cue.words) return { ...cue, text };
  const now = text.split(/\s+/).filter(Boolean);
  const { words: _words, ...rest } = cue;
  return now.length === cue.words.length ? { ...cue, text, words: cue.words.map((w, i) => ({ ...w, w: now[i] })) } : { ...rest, text };
}

/** Longest time one caption stays, in seconds. */
const LONGEST = 6;

/** Divides a sentence into parts of about the same length, if possible at commas and pauses. */
function divide(words: readonly CueWord[], most: number): CueWord[][] {
  const pause = /[,;:.!?…、。]$/;
  const lengths = words.map((w) => w.w.length + 1);
  const total = lengths.reduce((a, b) => a + b, -1);
  const wanted = total / Math.max(1, Math.ceil(total / most), Math.ceil((words[words.length - 1].e - words[0].s) / LONGEST));
  const cost = [0, ...words.map(() => Infinity)];
  const from = [0, ...words.map(() => 0)];
  for (let end = 1; end <= words.length; end++) {
    const last = words[end - 1];
    const next = words[end];
    // A line should not end with a small word such as “the”, or between a number and what it counts.
    const loose = next && !pause.test(last.w) ? 0.25 - Math.min(0.25, (next.s - last.e) * 0.7) + (last.w.length < 4 || /\d$/.test(last.w) ? 0.3 : 0) : 0;
    let length = -1;
    let inside = 0;
    for (let start = end - 1; start >= 0; start--) {
      length += lengths[start];
      if (start < end - 1 && pause.test(words[start].w)) inside += 0.13;
      if (start < end - 1 && (length > most || last.e - words[start].s > LONGEST)) break;
      const sum = cost[start] + (length / wanted - 1) ** 2 + loose + inside;
      if (sum < cost[end]) { cost[end] = sum; from[end] = start; }
    }
  }
  const parts: CueWord[][] = [];
  for (let end = words.length; end > 0; end = from[end]) parts.unshift(words.slice(from[end], end));
  return parts;
}

/** Cuts a stream of spoken words into captions that are comfortable to read. */
export function cuesFromWords(words: readonly CueWord[], most: number): Cue[] {
  const cues: Cue[] = [];
  let line: CueWord[] = [];
  const flush = () => {
    if (line.length > 0) for (const part of divide(line, most)) cues.push({ id: newId('q'), start: part[0].s, end: Math.max(part[part.length - 1].e, part[0].s + 0.3), text: joinWords(part.map((w) => w.w)), words: part });
    line = [];
  };
  for (const w of words) {
    const last = line[line.length - 1];
    const length = line.reduce((n, x) => n + x.w.length + 1, 0);
    // Very short sentences share a caption with the next one.
    if (last && (w.s - last.e > 0.7 || (/[.!?…。！？]$/.test(last.w) && length > most * 0.3))) flush();
    line.push(w);
  }
  flush();
  // Short pauses are bridged, so captions do not flicker.
  return cues.map((c, i) => ({ ...c, end: cues[i + 1] && cues[i + 1].start - c.end < 0.5 ? cues[i + 1].start : c.end + 0.25 }));
}
