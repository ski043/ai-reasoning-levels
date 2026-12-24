// Captions from words that were heard.
import { groupWords } from '@shared/audio';
import type { Project } from '@shared/types';
import { wordStarts } from '@shared/words';
import type { Cue } from '../edit/ops';
import type { HeardWord } from './heard';

export interface CaptionShape { /** Characters per line. */ maxChars: number; /** Lines per caption. */ maxLines: number }

/** Lines that fill the caption area of the picture without breaking again. */
export const shapeFor = (p: Pick<Project, 'width' | 'height'>): CaptionShape => (p.height > p.width ? { maxChars: 18, maxLines: 2 } : { maxChars: 42, maxLines: 1 });

type Timed = Pick<HeardWord, 'text' | 'start' | 'end'>;

/** Seconds a caption stays at least, and characters per second that people can read, if there is room. */
const SHORTEST = 0.8, READABLE = 20;
/** A shorter hole between two captions looks like a mistake. */
const BLINK = 0.4;
/** Somebody else begins before this word is over. */
const TALKED_OVER = 10;

/** Divides words into captions that last exactly as long as they are said. */
export function divideWords(words: readonly Timed[], shape: CaptionShape): Cue[] {
  const pause = (i: number) => (!i ? 0 : words[i].start < words[i - 1].start ? TALKED_OVER : Math.max(0, words[i].start - words[i - 1].end));
  return groupWords(words.map((w, i) => ({ text: w.text, pause: pause(i) })), shape).map(({ from, to, text }) => cueOf(text, words.slice(from, to)));
}
export const cueOf = (text: string, words: readonly Timed[]): Cue => ({ text, start: words[0].start, end: words.at(-1)!.end, said: saidTimes(text, words) });

/** Lets captions stay long enough to be read and closes small holes; none overlaps the next. `end`: end of the video. */
export function settleEnds(cues: readonly Cue[], end = Infinity): Cue[] {
  return cues.map((c, i) => {
    const next = cues[i + 1], room = Math.max(c.start, next?.start ?? Math.max(end, c.end));
    const until = Math.min(room, Math.max(c.end, c.start + Math.max(SHORTEST, c.text.length / READABLE)));
    return { ...c, end: next && room - until < BLINK ? room : until };
  }).filter((c) => c.end > c.start);
}

export const captionCues = (words: readonly Timed[], shape: CaptionShape, end?: number): Cue[] => settleEnds(divideWords(words, shape), end);

/** When each word of a text is said. The text has the same letters as `words`, but may count its words another way. */
function saidTimes(text: string, words: readonly Timed[]): number[] {
  const starts = wordStarts(text);
  if (starts.length === words.length) return words.map((w) => w.start);
  let at = 0, seen = 0;
  return starts.map((from) => {
    const letters = text.slice(0, from).replace(/\s/g, '').length;
    while (at < words.length - 1 && seen + words[at].text.length <= letters) seen += words[at++].text.length;
    const w = words[at];
    return w.start + ((w.end - w.start) * (letters - seen)) / Math.max(1, w.text.length);
  });
}
