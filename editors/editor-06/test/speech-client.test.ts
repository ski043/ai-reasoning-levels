// What the editor makes of recognised words: where they are heard, captions with exact times, a script placed by its
// words, and cuts by text. Pure functions only.
import { createCanvas } from '@napi-rs/canvas';
import { describe, expect, it, vi } from 'vitest';
import type { SpokenWord } from '@shared/speech';
import type { Clip, Project, Title } from '@shared/types';
import { wordsOf } from '@shared/words';
import * as ops from '../src/client/edit/ops';
import { retimed, timesOf } from '../src/client/edit/word-times';
import { setTimes } from '../src/client/library/captions/edit';
import { fitCaptions } from '../src/client/library/captions/fit';
import { alignWords, placeScript } from '../src/client/speech/align';
import { captionCues } from '../src/client/speech/compose';
import { cutsFor, pauseCuts, pausesIn, unbroken, type CutPlace } from '../src/client/speech/cut';
import { fillersIn } from '../src/client/speech/fillers';
import { heardWords, type HeardWord } from '../src/client/speech/heard';
import { firstTries } from '../src/client/speech/takes';

vi.stubGlobal('document', { createElement: () => createCanvas(4, 4) });
const FPS = 25;
const media = (id: string) => ({ id, name: `${id}.mp4`, type: id === 'song' ? 'audio' as const : 'video' as const, duration: 100, hasAudio: true, fps: 25, derived: { audio: 'ready' as const, video: 'ready' as const, progress: 1 } });
const lookup = (id: string) => media(id) as never;
const ctx: ops.Ctx = { media: lookup, magnet: true };
const clip = (id: string, start: number, from: number, to: number, more: Partial<Clip> = {}): Clip => ({ id, mediaId: 'talk', start, in: from, out: to, volume: 1, fadeIn: 0, fadeOut: 0, ...more });
const project = (p: Partial<Project>): Project => ({ id: 'p', version: 1, name: 'x', width: 1920, height: 1080, fps: FPS, clips: [], audio: [], titles: [], ...p });

/** "one two | three": a word every half second, 0.4 long; a bar is a second of silence. */
function say(text: string, from = 0): SpokenWord[] {
  let t = from;
  return text.split(' ').flatMap((w) => { if (w === '|') { t += 1; return []; } const word = { text: w, start: t, end: t + 0.4 }; t += 0.5; return [word]; });
}
const heard = (text: string, from = 0): HeardWord[] => say(text, from).map((w) => ({ ...w, item: 'c1', track: 'main', mediaId: 'talk' }));
const list = (words: readonly HeardWord[]) => words.map((w) => `${w.text}@${+w.start.toFixed(3)}`).join(' ');
const near = (t: number) => +t.toFixed(3);

describe('words on the timeline', () => {
  const words = say('a b c d e f g h');
  const on = (clips: Clip[]) => list(heardWords(project({ clips }), ['main'], lookup, () => words));
  it('are only those of the used part, moved with the clip', () => {
    expect(on([clip('c1', 10, 1, 2)])).toBe('c@10 d@10.5');
    expect(on([clip('c1', 0, 2, 3), clip('c2', 1, 0, 1)])).toBe('e@0 f@0.5 a@1 b@1.5');
  });
  it('belong to the side of a cut that has their middle', () => {
    expect(on([clip('c1', 0, 0, 0.6), clip('c2', 0.6, 0.6, 1)])).toBe('a@0 b@0.6');
    expect(on([clip('c1', 0, 0, 0.84), clip('c2', 0.84, 0.84, 1.3)])).toBe('a@0 b@0.5 c@1');
  });
  it('come sooner at double speed and in the other order backwards', () => {
    expect(on([clip('c1', 4, 1, 3, { speed: 2 })])).toBe('c@4 d@4.25 e@4.5 f@4.75');
    expect(on([clip('c1', 0, 0, 1.5, { reverse: true })])).toBe('c@0.1 b@0.6 a@1.1');
    const [first] = heardWords(project({ clips: [clip('c1', 0, 0, 2, { reverse: true, speed: 0.5 })] }), ['main'], lookup, () => words);
    expect([first.text, near(first.start), near(first.end)]).toEqual(['d', 0.2, 1]);
  });
  it('leave out what is muted, and hear one recording on two tracks once', () => {
    const p = project({ clips: [clip('c1', 0, 0, 2), clip('c2', 2, 0, 2, { muted: true })], audio: [{ id: 'a', mediaId: 'talk', start: 0, in: 0, out: 2, volume: 1, fadeIn: 0, fadeOut: 0, track: 1 }] });
    expect(list(heardWords(p, ['main'], lookup, () => words))).toBe('a@0 b@0.5 c@1 d@1.5');
    expect(heardWords(p, ['main', 'a1'], lookup, () => words)).toHaveLength(4);
  });
});

describe('captions from words', () => {
  const wide = { maxChars: 30, maxLines: 1 };
  it('end with sentences and at pauses, with the times of the words', () => {
    const cues = captionCues(heard('Hello and welcome back. Today I want to show you | how a caption is made.'), wide);
    expect(cues.map((c) => c.text)).toEqual(['Hello and welcome back.', 'Today I want to show you', 'how a caption is made.']);
    expect(cues.map((c) => near(c.start))).toEqual([0, 2, 6]);
    expect(cues[1].said!.map(near)).toEqual([2, 2.5, 3, 3.5, 4, 4.5]);
  });
  it('never overlap, close small holes and stay long enough to be read', () => {
    const cues = captionCues(heard('Yes. | | No. This is a much longer sentence than the one before it was. Ok.'), wide, 20);
    cues.forEach((c, i) => { if (i) expect(c.start).toBeGreaterThanOrEqual(cues[i - 1].end - 1e-9); });
    expect(near(cues[0].end)).toBe(0.8);
    for (let i = 2; i < cues.length; i++) expect(cues[i].start).toBeCloseTo(cues[i - 1].end);
  });
  it('have as many times as words, in every script', () => {
    const jp = '今日は いい 天気 ですね。'.split(' ').map((text, i) => ({ text, start: i, end: i + 0.9 }));
    for (const words of [heard('Two lines are fine for a tall video, too.'), jp]) for (const c of captionCues(words, { maxChars: 12, maxLines: 2 })) {
      expect(c.said).toHaveLength(wordsOf(c.text).length);
      expect([...c.said!].sort((a, b) => a - b)).toEqual(c.said);
    }
  });
  it('go on the timeline with times that count from their start', () => {
    const { project: p } = ops.addCaptions(project({ clips: [clip('c1', 0, 0, 20)] }), ctx, captionCues(heard('One two three.', 1.01), wide));
    expect(p.titles[0].start).toBe(1);
    expect(p.titles[0].wordTimes!.map(near)).toEqual([0.01, 0.51, 1.01]);
  });
});

describe('a script placed by its words', () => {
  it('finds each word, also misheard ones', () => {
    expect([...alignWords('my name is rushes and i edit'.split(' '), 'well my name is russia and i edit it'.split(' '))]).toEqual([1, 2, 3, 4, 5, 6, 7]);
    expect([...alignWords(['a', 'b', 'c'], ['a', 'x', 'y', 'c'])]).toEqual([0, -1, 3]);
  });
  it('takes the spelling from the script and the times from the voice', () => {
    const { cues, found, missing } = placeScript('My name is Jörg Müller. I edit videos.', heard('my name is york miller | i edit videos'), { maxChars: 40, maxLines: 1 });
    expect(cues.map((c) => [c.text, near(c.start)])).toEqual([['My name is Jörg Müller.', 0], ['I edit videos.', 3.5]]);
    expect(found).toBeGreaterThan(0.7);
    expect(missing).toBe(0);
  });
  it('leaves out what nobody says', () => {
    const { cues, missing } = placeScript('Hello there everyone.\nThis line was cut from the video.\nLet us begin right now.', heard('hello there everyone let us begin right now'), { maxChars: 40, maxLines: 1 });
    expect(cues.map((c) => c.text)).toEqual(['Hello there everyone.', 'Let us begin right now.']);
    expect(missing).toBe(1);
  });
  it('takes a few misheard words for what they are, and lone finds in a missing sentence for chance', () => {
    const shape = { maxChars: 80, maxLines: 1 };
    const misheard = placeScript('Today Jörg Müller visits Schloss Neuschwanstein with me.', heard('today york miller visit schlosse noi schwanstein with me.'), shape);
    expect([misheard.cues.map((c) => c.text), misheard.missing]).toEqual([['Today Jörg Müller visits Schloss Neuschwanstein with me.'], 0]);
    const extra = placeScript('This is good.\nThe rain in Spain never falls on us.\nWe go home now.', heard('this is good. the second time I tried it we go home now.'), shape);
    expect([extra.cues.map((c) => c.text), extra.missing]).toEqual([['This is good.', 'We go home now.'], 1]);
  });
  it('keeps captions that are there and stays quick with two hours of speech', () => {
    const { cues } = placeScript(['One. Two.', 'three four'], heard('one two three four'), { maxChars: 5, maxLines: 1 });
    expect(cues.map((c) => c.text)).toEqual(['One. Two.', 'three four']);
    const parts = 'the a of and video light frame sound cut camera we you see make then'.split(' ');
    let seed = 7;
    const pick = () => parts[(seed = (seed * 48271) % 2147483647) % parts.length];
    const long = Array.from({ length: 18_000 }, pick).join(' '), t = performance.now();
    expect(placeScript(long, heard(long), { maxChars: 40, maxLines: 1 }).found).toBeGreaterThan(0.99);
    expect(performance.now() - t).toBeLessThan(5000);
  });
});

describe('cutting by text', () => {
  const place = (words: HeardWord[], more: Partial<CutPlace> = {}): CutPlace => ({ words, fps: FPS, end: 20, edges: [0, 20], ...more });
  const cut = (p: CutPlace, from: number, to = from) => cutsFor(p, [{ from, to }]).map((s) => `${near(s.start)}-${near(s.end)}`).join(' ');
  it('lies in the pauses, on frames, and keeps the longer pause', () => {
    // Words: 0-.4, .5-.9, 1-1.4 | 2.5-2.9, 3-3.4
    expect(cut(place(heard('a b c | d e')), 1)).toBe('0.44-0.96');
    expect(cut(place(heard('a b c | d e')), 3)).toBe('2.4-2.96');
    expect(cut(place(heard('a b c | d e')), 2)).toBe('0.96-1.52');
    for (const s of cutsFor(place(heard('a b c | d e')), [{ from: 0, to: 0 }, { from: 2, to: 3 }])) expect((s.start * FPS) % 1).toBeCloseTo(0);
  });
  it('takes scraps at the edges of clips along', () => {
    expect(cut(place(heard('a b c | d e'), { edges: [0, 2.3, 20] }), 3)).toBe('2.28-2.96');
    expect(cut(place(heard('a b'), { end: 1.12 }), 1)).toBe('0.44-1.12');
  });
  it('joins neighbours and calls the quietest place', () => {
    expect(cutsFor(place(heard('a b c d')), [{ from: 2, to: 2 }, { from: 1, to: 1 }])).toHaveLength(1);
    expect(cut(place(heard('a b c'), { quietest: (from) => from }), 1)).toBe('0.36-0.84');
  });
  it('takes most of a word along that is shorter than its surroundings are loud', () => {
    const words = heard('to my channel').map((w, i) => ({ ...w, start: [0, 0.4, 0.5][i], end: [0.4, 0.5, 0.9][i] })), late = (_: number, to: number) => to;
    const [s] = cutsFor(place(words, { quietest: late, fps: 30 }), [{ from: 1, to: 1 }]);
    expect(s.start).toBeLessThan(0.45);
    expect(s.end).toBeGreaterThan(0.45);
  });
  it('cuts sounds that are no words like words', () => {
    // a 0-.4, b .5-.9, then a sound in the second of silence.
    expect(cutsFor(place(heard('a b | c')), [], [{ start: 1.2, end: 1.5 }]).map((s) => [near(s.start), near(s.end)])).toEqual([[1, 1.6]]);
    expect(cutsFor(place(heard('a b | c')), [{ from: 0, to: 0 }, { from: 2, to: 2 }], [{ start: 1.2, end: 1.5 }])).toHaveLength(2);
  });
  it('shortens long pauses in one go of speech only', () => {
    const words = heard('a b | | c d | | e');
    const pauses = pausesIn(words, unbroken([{ start: 0, end: 2 }, { start: 2, end: 4 }, { start: 4.5, end: 9 }]));
    expect(pauses.map((x) => [x.at, near(x.length)])).toEqual([[2, 2.1]]);
    expect(pauseCuts(place(words), pauses, 0.5).map((s) => [near(s.start), near(s.end)])).toEqual([[1.16, 2.76]]);
  });
  it('closes the gap on all tracks but that of the music, and cuts the voice even where nothing else is cut', () => {
    const voice = { id: 'v', mediaId: 'talk', start: 0, in: 0, out: 20, volume: 1, fadeIn: 0, fadeOut: 0, track: 1 }, music = { ...voice, id: 'm', mediaId: 'song', track: 2, pinned: true };
    const logo: Title = { id: 'l', text: 'Logo', start: 1, end: 19, x: 0.5, y: 0.5, size: 0.1, color: '#ffffff', track: 1 };
    const p = project({ clips: [clip('c1', 0, 0, 20, { muted: true })], audio: [voice, music], titles: [logo] });
    const q = ops.deleteRanges(p, ctx, [{ start: 4, end: 5 }, { start: 8, end: 10 }], { tracks: ['a1'], whole: true });
    const show = (track: string) => ops.itemsOn(q, track).map((x) => `${near(x.start)}-${near(x.end)}`).join(' ');
    expect([show('main'), show('a1'), show('a2'), show('v1')]).toEqual(['0-4 4-7 7-17', '0-4 4-7 7-17', '0-20', '1-16']);
  });
});

describe('fillers and first tries', () => {
  it('finds sounds and phrases of the language that is spoken', () => {
    const found = (text: string, language: string | null) => fillersIn(heard(text), () => language).map((f) => `${f.name}${f.sound ? '!' : ''}`);
    expect(found('Um, so I was, you know, uh, editing.', 'en')).toEqual(['um!', 'you know', 'uh!']);
    expect(found('Das ist ähm halt so.', 'de')).toEqual(['ähm!', 'halt']);
    expect(found('Er kommt, um zu helfen.', 'de')).toEqual([]);
  });
  it('finds a sentence that begins again, but no figure of speech', () => {
    expect(firstTries(heard('Hello. Today I want to show Today I want to show you a trick.'))).toEqual([{ from: 1, to: 5, sure: true }]);
    expect(firstTries(heard('This is the best camera. This is the best camera. This is the best camera. Really.'))).toEqual([{ from: 0, to: 4, sure: true }, { from: 5, to: 9, sure: true }]);
    expect(firstTries(heard('We fight on the beaches. We fight on the hills. It goes on and on and on and on and on. No no no no no no no no.'))).toEqual([]);
  });
  it('offers a sentence that was said again with another ending, but is not sure of it', () => {
    /** The sentences one after the other, with so much silence between them. */
    const after = (pause: number, ...parts: string[]) => { let at = 0; return parts.flatMap((x) => { const words = heard(x, at); at = words.at(-1)!.end + pause; return words; }); };
    const first = 'Boiling water is too hot for a light roast.', second = 'Boiling water is too hot for most coffee.';
    expect(firstTries(after(2, 'Hello there.', first, second, 'Bye.'))).toEqual([{ from: 2, to: 10, sure: false }]);
    expect(firstTries(after(2, 'The whole thing should take about three minutes.', 'The whole thing should take between three and four minutes.'))).toEqual([{ from: 0, to: 7, sure: false }]);
    // Broken off, and only then said to the end.
    expect(firstTries(after(1.2, 'Boiling water is too hot for a very', second))).toEqual([{ from: 0, to: 7, sure: false }]);
    // Without a breath it is how people talk, and what comes later is another thought.
    expect(firstTries(after(0.3, first, second))).toEqual([]);
    expect(firstTries(after(2, first, 'So we wait.', second))).toEqual([]);
    expect(firstTries(after(2, 'We fight on the beaches.', 'We fight on the hills.'))).toEqual([]);
  });
});

describe('word times of captions', () => {
  const words = 'one two three four five', cues = captionCues(heard(words), { maxChars: 40, maxLines: 1 });
  const made = ops.addCaptions(project({ clips: [clip('c1', 0, 0, 20)] }), ctx, cues), [id] = made.select;
  const caption = (p: Project, at = 0) => ops.captionsOf(p)[at];
  const said = (p: Project) => ops.captionsOf(p).map((c) => c.text.replace(/\s+/g, ' ').split(' ').map((w, i) => `${w}@${timesOf(c) ? near(c.start + c.wordTimes![i]) : '?'}`).join(' '));
  const all = 'one@0 two@0.5 three@1 four@1.5 five@2';
  it('stay where the voice is when a caption is split, joined, trimmed or broken anew', () => {
    const split = ops.splitCaptionText(made.project, ctx, id, 7);
    expect(said(split.project)).toEqual(['one@0 two@0.5', 'three@1 four@1.5 five@2']);
    expect(near(caption(split.project, 1).start)).toBe(1);
    expect(said(ops.mergeCaptions(split.project, ctx, [id, ...split.select]).project)).toEqual([all]);
    expect(said(ops.splitAt(made.project, ctx, 1.4, [id]).project)).toEqual(['one@0 two@0.5 three@1', 'four@1.5 five@2']);
    expect(said(fitCaptions(made.project, made.project, { wish: { maxChars: 9, maxLines: 1 } }))).toEqual(['one@0 two@0.5', 'three@1', 'four@1.5 five@2']);
    expect(said(setTimes(made.project, id, 0.2, 2.4))).toEqual([all]);
    expect(said(ops.trim(made.project, ctx, id, 'start', 0.6))).toEqual([all]);
  });
  it('follow a clip that changes its speed', () => {
    expect(said(ops.setSpeed(made.project, ctx, ['c1'], 2))).toEqual(['one@0 two@0.25 three@0.5 four@0.75 five@1']);
  });
  it('lose the words that are cut out of the video, in one caption', () => {
    const [range] = cutsFor({ words: heard(words), fps: FPS, end: 20, edges: [0, 20] }, [{ from: 1, to: 2 }]);
    expect(said(ops.deleteRanges(made.project, ctx, [range]))).toEqual(['one@0 four@0.5 five@1']);
    expect(ops.captionsOf(ops.deleteRanges(made.project, ctx, [{ start: 0, end: 2.4 }]))).toEqual([]);
    // The last word is not longer than its caption.
    expect(said(ops.deleteRanges(made.project, ctx, [{ start: 1.96, end: 2.4 }]))).toEqual(['one@0 two@0.5 three@1 four@1.5']);
    // Silence that is cut away takes no words along, even if a word was heard a little too early.
    expect(said(ops.removeSilences(made.project, ctx, 'c1', [{ start: 0.9, end: 1.04 }]).project)[0]).toMatch(/^one@\S+ two@\S+ three@\S+ four@\S+ five@\S+$/);
  });
  it('survive a new spelling and are dropped with a new text', () => {
    const type = (text: string) => said(ops.setProps(made.project, [id], { text }))[0];
    expect(type('One two, 3 four five')).toBe('One@0 two,@0.5 3@1 four@1.5 five@2');
    expect(type('one two and three four five')).toBe('one@0 two@0.5 and@0.75 three@1 four@1.5 five@2');
    expect(type('one four five')).toBe('one@0 four@1.5 five@2');
    expect(type('something else')).toBe('something@? else@?');
    expect(retimed(caption(made.project), '', 3)).toBeNull();
  });
});
