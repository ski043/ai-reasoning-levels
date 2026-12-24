// The text of the video: words laid onto the sound they belong to, paragraphs and lines, finding.
import { describe, expect, it } from 'vitest';
import type { SpokenWord } from '../src/shared/speech';
import type { MediaItem } from '../src/shared/types';
import type { Pause } from '../src/client/speech/cut';
import type { HeardWord } from '../src/client/speech/heard';
import { findText, layText, paragraphs, rowOf, textOf, wordBeside, wordNow, type TextRow } from '../src/client/speech/lines';
import { around, whereSaid } from '../src/client/speech/said';
import { settleWords, soundsIn } from '../src/client/speech/settle';

/** Waveform with sound between these times, 100 pairs of peak and average per second. */
function sound(seconds: number, ...parts: [number, number, number?][]): Uint8Array {
  const out = new Uint8Array(seconds * 200).fill(1);
  for (const [from, to, level = 90] of parts) for (let i = Math.round(from * 100); i < Math.round(to * 100); i++) { out[2 * i] = Math.min(255, level * 2); out[2 * i + 1] = level; }
  return out;
}
const words = (...list: [string, number, number][]): SpokenWord[] => list.map(([text, start, end]) => ({ text, start, end }));
const show = (list: readonly SpokenWord[]) => list.map((w) => `${w.text} ${w.start.toFixed(2)}-${w.end.toFixed(2)}`);

describe('words and the sound they belong to', () => {
  it('finds sound between pauses, without clicks and without the holes in words', () => {
    expect(soundsIn(sound(4, [0.5, 1], [1.1, 1.5], [2, 2.03], [3, 3.5])).map((s) => [s.start, s.end])).toEqual([[0.5, 1.5], [3, 3.5]]);
  });
  it('puts a word back that slipped over a pause, so that "um" is the sound that goes', () => {
    // Said: "The first thing is, | um, | light."
    const peaks = sound(4, [0.6, 1.5], [1.8, 2.1], [2.3, 2.6]);
    const { words: now, others } = settleWords(words(['The', 0.6, 0.75], ['first', 0.8, 1], ['thing', 1.1, 1.48], ['is,', 1.7, 2.08], ['um,', 2.2, 2.57], ['light.', 2.57, 2.65]), peaks);
    expect(show(now).slice(0, 2)).toEqual(['The 0.60-0.75', 'first 0.80-1.00']);
    expect(now[3].end).toBeCloseTo(1.5, 2);
    expect(show(now).slice(4)).toEqual(['um, 1.80-2.10', 'light. 2.30-2.60']);
    expect(others).toEqual([]);
  });
  it('leaves words alone that are right, and everything where it is never quiet', () => {
    const right = words(['One', 0.5, 0.8], ['two.', 0.85, 1.2], ['Three', 2, 2.4]);
    expect(settleWords(right, sound(3, [0.5, 1.2], [2, 2.4])).words).toEqual(right);
    expect(settleWords(right, sound(3, [0, 3])).words).toEqual(right);
  });
  it('tells of sounds that nobody could write down, but not of breath', () => {
    const { others } = settleWords(words(['If', 0.5, 0.7], ['you', 0.7, 0.9], ['film', 0.9, 1.3], ['weddings,', 2.7, 3.4]), sound(4, [0.5, 1.3], [1.7, 1.95], [2.2, 2.4, 14], [2.7, 3.4]));
    expect(others.map((s) => [s.start, s.end])).toEqual([[1.7, 1.95]]);
  });
  it('divides two words that were written as one', () => {
    expect(settleWords(words(['cat...no...', 1, 2]), sound(3, [0.8, 1.2], [1.7, 2])).words.map((w) => w.text)).toEqual(['cat...', 'no...']);
  });
});

/** "one two | three": a word every half second; a bar is a second of silence. */
function heard(text: string): HeardWord[] {
  let t = 0;
  return text.split(' ').flatMap((w) => { if (w === '|') { t += 1; return []; } const word = { text: w, start: t, end: t + 0.4, item: 'c', track: 'main', mediaId: 'm' }; t += 0.5; return [word]; });
}
const measure = { width: 100, mark: 10, text: (s: string) => s.length * 10 };
const shown = (rows: TextRow[], list: HeardWord[]) => rows.map((r) => (r.kind === 'time' ? `[${r.at}]` : list.slice(r.from, r.to).map((w) => w.text).join(' ')));

describe('the text', () => {
  it('begins a paragraph after a pause at the end of a sentence', () => {
    expect(paragraphs(heard('a b. | c d | e. f | | | g'))).toEqual([0, 2, 6]);
  });
  it('is laid out in lines, with room for the pauses in it', () => {
    const list = heard('aaa bbb cc dddd ee. | ff'), pause: Pause = { at: 5, start: 2.4, end: 3.5, length: 1.1 };
    const rows = layText(list, new Map([[5, pause]]), measure);
    expect(shown(rows, list)).toEqual(['[0]', 'aaa bbb cc', 'dddd ee.', '[5]', 'ff']);
    expect((rows[4] as { x: number[] }).x).toEqual([60]);
    expect(rowOf(rows, 3)).toBe(2);
    expect([wordBeside(rows, 1, 1), wordBeside(rows, 4, -1), wordBeside(rows, 5, -1), wordBeside(rows, 0, -1), wordBeside(rows, 5, 1)]).toEqual([3, 1, 4, 0, 5]);
  });
  it('knows the word of a moment, finds text across words and copies paragraphs', () => {
    const list = heard('Hello there. | Hello again, there.');
    expect([wordNow(list, -1), wordNow(list, 0.45), wordNow(list, 2.1)]).toEqual([-1, 0, 2]);
    expect(findText(list, ' hello  AGAIN')).toEqual([{ from: 2, to: 3 }]);
    expect(findText(list, 'there')).toEqual([{ from: 1, to: 1 }, { from: 4, to: 4 }]);
    expect(findText(list, ' ')).toEqual([]);
    expect(textOf(list, 1, 3)).toBe('there.\n\nHello again,');
  });
  it('finds words whatever their commas, capitals and accents', () => {
    const list = heard('Well, Hello there. | Über das Café');
    expect(findText(list, 'well hello')).toEqual([{ from: 0, to: 1 }]);
    expect(findText(list, '"There," uber')).toEqual([{ from: 2, to: 3 }]);
    expect(findText(list, 'cafe')).toEqual(findText(list, 'CAFÉ'));
    expect(findText(list, '?!')).toEqual([]);
  });
  it('finds what is said in the files, in the order of the files, with a few words around it', () => {
    const file = (id: string) => ({ id, name: `${id}.mp4` }) as MediaItem, list = heard('one two three four five six');
    const all = { a: list, b: heard('six five'), hidden: list };
    const found = whereSaid([file('b'), file('silent'), file('a')], 'five', all);
    expect(found.map((x) => [x.media.id, x.from, x.to])).toEqual([['b', 1, 1], ['a', 4, 4]]);
    expect(around(found[1])).toEqual({ before: 'two three four', found: 'five', after: 'six' });
    expect(around(found[0])).toEqual({ before: 'six', found: 'five', after: '' });
    expect(whereSaid([file('a')], 'f', all)).toEqual([]);
  });
});
