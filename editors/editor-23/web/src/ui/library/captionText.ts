// From word times in files to caption lines on the timeline. No browser, no store: tested on its own.
import { uid } from '../../state/ops.ts';
import type { MediaById } from '../../state/ops.ts';
import { clipEnd, speedOf } from '../../../../shared/timeline.ts';
import type { Caption, CaptionWord, Clip, TimedSound } from '../../../../shared/types.ts';

export type Transcripts = Record<string, { text: string; start: number; end: number }[]>;

/** the file an item's sound comes from: a separately recorded microphone, or the item's own */
export const soundIdOf = (c: TimedSound): string => c.soundFrom?.mediaId ?? c.mediaId;

/**
 * How far the sound's file runs ahead of the item's own source time. An item that already
 * points at the microphone file itself carries its trim in that file's time.
 */
const offsetOf = (c: TimedSound): number => (c.soundFrom && c.soundFrom.mediaId !== c.mediaId ? c.soundFrom.offset : 0);

/**
 * What of these clips is listened to: a clip's own sound and every further sound track somebody
 * speaks on (a guest with a microphone of their own). Its own sound is left out only where it
 * carries no speech (a game, say) and another track does.
 */
export function spokenClips(clips: Clip[], media: MediaById): TimedSound[] {
  return clips.flatMap((c) => {
    if (c.muted) return [];
    const has = (id: string) => !!media[id]?.hasAudio;
    const voices = (c.extraSound ?? []).filter((x) => x.voice && x.volume > 0 && has(x.mediaId));
    const own = soundIdOf(c);
    const first = c.volume > 0 && has(own) && (media[own]?.speech || !voices.length) ? [c] : [];
    return [...first, ...voices.map((x) => ({ ...c, id: `${c.id}+${x.mediaId}`, mediaId: x.mediaId, volume: x.volume, soundFrom: null, extraSound: undefined }))];
  });
}

/** down to the millisecond, so that a rounded end never lies past the end of its clip */
const floorMs = (t: number) => Math.floor(t * 1000 + 1e-6) / 1000;
const roundMs = (t: number) => Math.round(t * 1000) / 1000;

/**
 * Word times lie on the sound: a word that only starts at or after the end of an item is not
 * heard in it. So much of it has to be inside to count as said there, seconds.
 */
const AUDIBLE = 0.04;

const bare = (text: string) => text.toLowerCase().replace(/[^\p{L}\p{N}']/gu, '');

/** the same moment of speech heard on two tracks of a clip (a mix and the microphone alone, say) */
function sameMoment(a: CaptionWord, b: CaptionWord): boolean {
  const shared = Math.min(a.end, b.end) - Math.max(a.start, b.start);
  const shorter = Math.min(a.end - a.start, b.end - b.start);
  const apart = Math.abs(a.start + a.end - b.start - b.end) / 2;
  // said over each other, not merely touching: where one speaker takes over from the other,
  // the short first word of the answer overlaps the long last word of the question
  return (shared >= shorter / 2 && apart <= shorter) || (bare(a.text) === bare(b.text) && apart < 0.6);
}

/** word times of a file mapped onto the timeline through trim, speed and position; never past the item */
export function mapWords(sources: TimedSound[], transcripts: Transcripts): CaptionWord[] {
  return mapSpeech(sources, transcripts).words;
}

/**
 * The words of the sources on the timeline, each moment once: of a clip with several tracks
 * the earlier one's word counts. `over` is where a later track says something else at the same
 * time, two people at once, which a cut made for one of them would take from the other.
 */
export function mapSpeech(sources: TimedSound[], transcripts: Transcripts): { words: CaptionWord[]; over: { start: number; end: number }[] } {
  const out: CaptionWord[] = [];
  const over: { start: number; end: number }[] = [];
  /** the words already taken from the tracks of each clip */
  const taken = new Map<string, CaptionWord[]>();
  const plays = (id: string, at: number) => sources.some((c) => soundIdOf(c) === id && at >= c.in + offsetOf(c) && at < c.out + offsetOf(c));
  for (const c of sources) {
    const speed = speedOf(c);
    const offset = offsetOf(c);
    const limit = floorMs(clipEnd(c));
    let previous = false;
    // a further track of a clip is named "clip+file" (spokenClips)
    const clip = c.id.split('+')[0];
    const earlier = taken.get(clip) ?? [];
    const mine: CaptionWord[] = [];
    for (const w of transcripts[soundIdOf(c)] ?? []) {
      // in the item's own source time
      const from = w.start - offset, to = w.end - offset;
      const mid = (from + to) / 2;
      const text = w.text.trim();
      if (!text) continue;
      let heard = mid >= c.in && mid < c.out;
      // a short last word that begins before the cut is heard, though most of it is past it
      if (!heard && previous && from >= c.in && from <= c.out - AUDIBLE && to - from < 0.3 && !plays(soundIdOf(c), (w.start + w.end) / 2)) heard = true;
      previous = heard;
      if (!heard) continue;
      const start = Math.min(roundMs(c.start + (Math.max(from, c.in) - c.in) / speed), limit - 0.001);
      const end = c.start + (Math.min(to, c.out) - c.in) / speed;
      const word = { text, start, end: Math.min(limit, roundMs(Math.max(end, start + 0.02))) };
      const clash = earlier.find((e) => sameMoment(e, word));
      if (!clash) mine.push(word);
      else if (bare(clash.text) !== bare(text)) over.push({ start: word.start, end: word.end });
    }
    out.push(...mine);
    taken.set(clip, [...earlier, ...mine]);
  }
  out.sort((a, b) => a.start - b.start);
  for (let i = 0; i < out.length - 1; i++) {
    if (out[i].end > out[i + 1].start) out[i].end = Math.min(out[i].end, Math.max(out[i].start + 0.02, out[i + 1].start));
  }
  return { words: out, over };
}

/** the words of each file without those whose caption lines were deleted by hand */
export function withoutDismissed(transcripts: Transcripts, dismissed: Record<string, [number, number][]> | undefined): Transcripts {
  if (!dismissed) return transcripts;
  return Object.fromEntries(Object.entries(transcripts).map(([id, words]) => {
    const spans = Array.isArray(dismissed[id]) ? dismissed[id] : [];
    return [id, words.filter((w) => !spans.some(([from, to]) => (w.start + w.end) / 2 >= from - 0.05 && (w.start + w.end) / 2 <= to + 0.05))];
  }));
}

/** the stretches of the timeline the sources play; pieces that simply carry on count as one */
function spans(sources: TimedSound[]): [number, number][] {
  const sorted = [...sources].sort((a, b) => a.start - b.start);
  const out: { id: string; speed: number; start: number; end: number; out: number }[] = [];
  for (const c of sorted) {
    const id = soundIdOf(c), speed = speedOf(c), offset = offsetOf(c);
    const prev = out.find((p) => p.id === id && p.speed === speed && Math.abs(p.end - c.start) < 0.002 && Math.abs(p.out - (c.in + offset)) < 0.002 * speed);
    if (prev) {
      prev.end = clipEnd(c);
      prev.out = c.out + offset;
    } else out.push({ id, speed, start: c.start, end: clipEnd(c), out: c.out + offset });
  }
  return out.map((s) => [s.start, s.end]);
}

const SENTENCE_END = /[.!?…]["”')\]]?$/;

/**
 * Cuts one phrase into as few lines as the limits allow, of even length, preferably
 * after a comma, so that no word is left alone on the last line.
 */
function balance(phrase: CaptionWord[], maxChars: number, maxWords: number): CaptionWord[][] {
  const n = phrase.length;
  const chars = (i: number, j: number) => phrase.slice(i, j).reduce((sum, w) => sum + w.text.length + 1, -1);
  const fits = (i: number, j: number) => j - i === 1 || (chars(i, j) <= maxChars && j - i <= maxWords && phrase[j - 1].end - phrase[i].start <= 3.8);
  // fewest lines that can hold the phrase
  const fewest: number[] = [0];
  for (let j = 1; j <= n; j++) {
    fewest[j] = Infinity;
    for (let i = j - 1; i >= 0 && fits(i, j); i--) fewest[j] = Math.min(fewest[j], fewest[i] + 1);
  }
  const count = fewest[n];
  const target = chars(0, n) / count;
  const cost: number[][] = Array.from({ length: count + 1 }, () => new Array<number>(n + 1).fill(Infinity));
  const from: number[][] = Array.from({ length: count + 1 }, () => new Array<number>(n + 1).fill(0));
  cost[0][0] = 0;
  for (let line = 1; line <= count; line++) {
    for (let j = 1; j <= n; j++) {
      for (let i = j - 1; i >= 0 && fits(i, j); i--) {
        const comma = j < n && /[,;:]$/.test(phrase[j - 1].text);
        const c = cost[line - 1][i] + (chars(i, j) - target) ** 2 - (comma ? 60 : 0);
        if (c < cost[line][j]) {
          cost[line][j] = c;
          from[line][j] = i;
        }
      }
    }
  }
  const lines: CaptionWord[][] = [];
  for (let line = count, j = n; line > 0; line--) {
    const i = from[line][j];
    lines.unshift(phrase.slice(i, j));
    j = i;
  }
  return lines;
}

/**
 * Short lines that can be read at a glance. `sources` are the items the words were heard
 * in: a line stays on screen a moment after its last word, but never past the end of the
 * clip or sound that word comes from.
 */
export function groupWords(words: CaptionWord[], aspect: number, sources: TimedSound[] = []): Caption[] {
  const maxChars = aspect >= 1.5 ? 36 : aspect >= 0.9 ? 24 : 17;
  const maxWords = aspect >= 1.5 ? 7 : aspect >= 0.9 ? 5 : 3;
  // phrases end with a sentence or a breath
  const phrases: CaptionWord[][] = [];
  for (const w of words) {
    const last = phrases.at(-1)?.at(-1);
    if (!last || w.start - last.end > 0.6 || SENTENCE_END.test(last.text)) phrases.push([w]);
    else phrases.at(-1)!.push(w);
  }
  const lines = phrases.flatMap((p) => balance(p, maxChars, maxWords));
  const heard = spans(sources);
  return lines.map((ws, i) => {
    const next = lines[i + 1]?.[0].start ?? Infinity;
    const last = ws[ws.length - 1];
    // bridge tiny gaps so that captions do not flicker
    let end = next - last.end < 0.35 ? next : last.end + 0.2;
    const mid = (last.start + last.end) / 2;
    const limit = heard.reduce((m, [a, b]) => (mid >= a - 1e-4 && mid < b + 1e-4 ? Math.max(m, b) : m), 0);
    if (limit > 0) end = Math.min(end, floorMs(limit));
    return { id: uid('s'), start: ws[0].start, end: roundMs(Math.max(end, last.end)), text: ws.map((w) => w.text).join(' '), words: ws };
  });
}

/**
 * Captions for the words that have none: what was captioned before stays as it is, with its
 * corrections, and the new lines fit in between.
 */
export function captionsForNew(existing: Caption[], words: CaptionWord[], aspect: number, sources: TimedSound[]): Caption[] {
  const covered = (w: CaptionWord) => {
    const mid = (w.start + w.end) / 2;
    return existing.some((c) => mid > c.start - 0.2 && mid < c.end + 0.2);
  };
  const out: Caption[] = [];
  let run: CaptionWord[] = [];
  const flush = () => {
    for (const c of run.length ? groupWords(run, aspect, sources) : []) {
      for (const other of existing) {
        if (other.end <= c.start || other.start >= c.end) continue;
        if (other.start > c.start) c.end = other.start;
        else c.start = Math.min(other.end, c.end);
      }
      if (c.end - c.start < 0.05) continue;
      c.words = c.words?.map((w) => ({ ...w, start: Math.max(c.start, Math.min(w.start, c.end)), end: Math.min(c.end, Math.max(w.end, c.start)) }));
      out.push(c);
    }
    run = [];
  };
  // a line never reaches across words that are captioned already
  for (const w of words) {
    if (covered(w)) flush();
    else run.push(w);
  }
  flush();
  return out;
}
