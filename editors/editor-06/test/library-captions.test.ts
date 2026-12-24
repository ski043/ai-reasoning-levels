// Captions fit their look: broken anew from the words and their times, joined as well as divided, always at their place.
import { resolve } from 'node:path';
import { createCanvas } from '@napi-rs/canvas';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { layoutTitle, TITLE_PRESETS } from '@shared/render';
import type { Clip, Project, Title } from '@shared/types';
import { wordsOf } from '@shared/words';
import { registerFonts } from '../src/server/export/canvas-env';
import * as ops from '../src/client/edit/ops';
import { timesOf } from '../src/client/edit/word-times';
import { fitCaptions, holdCaptions, placeOf, PLACES, putCaptions, refitCaptions, settleNewCaptions, shapeHere, shapeOf } from '../src/client/library/captions/fit';
import { measure, styleFor } from '../src/client/library/catalogue/title-styles';
import { captionCues, type CaptionShape } from '../src/client/speech/compose';

beforeAll(() => {
  registerFonts(resolve('assets/fonts'));
  vi.stubGlobal('document', { createElement: () => createCanvas(4, 4) });
});

const ctx: ops.Ctx = { media: () => ({ id: 'talk', name: 'talk.mp4', type: 'video', duration: 100, hasAudio: true, fps: 25 }) as never, magnet: true };
const video: Clip = { id: 'c1', mediaId: 'talk', start: 0, in: 0, out: 60, volume: 1, fadeIn: 0, fadeOut: 0 };
const empty = (p: Partial<Project> = {}): Project => ({ id: 'p', version: 1, name: 'x', width: 1920, height: 1080, fps: 25, clips: [video], audio: [], titles: [], ...p });
const WIDE: CaptionShape = { maxChars: 42, maxLines: 1 };
const TALK = 'Hello and welcome back to my channel. My garden has seven old apple trees. | How three small changes made my coffee at home taste better than in the shop around the corner. | Thank you for watching this video.';

/** A word every 0.4 seconds; a bar is a second of silence. */
function say(text: string, from = 0) {
  let t = from;
  return text.split(' ').flatMap((w) => { if (w === '|') { t += 1; return []; } const word = { text: w, start: t, end: t + 0.35 }; t += 0.4; return [word]; });
}
/** What "Write captions from speech" does. */
function written(p: Project, text = TALK, wish = WIDE): Project {
  const words = say(text), r = ops.addCaptions(p, ctx, captionCues(words, shapeHere(p, wish, words.map((w) => w.text)), 60));
  return settleNewCaptions(r.project, p, r.select, wish);
}
const list = ops.captionsOf, texts = (p: Project) => list(p).map((c) => c.text);
/** Every word with the moment it is said. */
const said = (p: Project) => list(p).flatMap((c) => wordsOf(c.text).map((w, i) => `${w}@${timesOf(c) ? (c.start + c.wordTimes![i]).toFixed(2) : '?'}`)).join(' ');
const box = (p: Project, t: Title) => { const { box: b, lines } = layoutTitle(t, p, measure()), h = b.h / p.height; return { top: t.y - h / 2, bottom: t.y + h / 2, w: b.w / p.width, lines: lines.length }; };
const restyled = (p: Project, id: string) => { const preset = TITLE_PRESETS.find((x) => x.id === id)!, { x: _x, y: _y, ...look } = styleFor(preset, p); return fitCaptions(ops.styleCaptions(p, look), p); };
const broken = (p: Project, wish = shapeOf(list(p))) => fitCaptions(p, p, { wish });
/** Titles without ids, for comparing. */
const looks = (p: Project) => list(p).map(({ id: _, y, ...t }) => ({ ...t, y: Math.round(y * 500) }));

describe('breaking caption lines again', () => {
  it('changes nothing when nothing was changed', () => {
    const p = written(empty());
    expect(texts(p)[0]).toBe('Hello and welcome back to my channel.');
    expect(shapeOf(list(p))).toEqual(WIDE);
    expect(broken(p)).toBe(p);
    // Captions from elsewhere start from how they look.
    const plain = ops.addCaptions(empty(), ctx, [{ start: 0, end: 2, text: 'A line of a file' }, { start: 2, end: 4, text: 'and a longer one after it' }]).project;
    expect(shapeOf(list(plain))).toEqual({ maxChars: 25, maxLines: 1 });
    expect(broken(plain)).toBe(plain);
  });
  it('divides and joins by the words, with their times, and comes back to where it began', () => {
    const p = written(empty()), short = broken(p, { maxChars: 20, maxLines: 1 }), long = broken(short, { maxChars: 60, maxLines: 1 });
    expect(texts(short).every((t) => t.length <= 20)).toBe(true);
    expect(list(short).length).toBeGreaterThan(list(p).length + 3);
    expect(list(long).length).toBeLessThan(list(p).length);
    for (const q of [short, long]) expect(said(q)).toBe(said(p));
    expect(looks(broken(short, WIDE))).toEqual(looks(p));
    for (const q of [short, long]) list(q).forEach((c, i, all) => { expect(c.end).toBeGreaterThan(c.start); if (i) expect(c.start).toBeGreaterThanOrEqual(all[i - 1].end - 1e-6); });
    // Nobody reads on through a pause of the speaker.
    expect(texts(long).some((t) => /trees\. How|corner\. Thank/.test(t))).toBe(false);
  });
  it('leaves no single word alone that is no sentence', () => {
    const p = written(empty());
    for (let maxChars = 18; maxChars <= 45; maxChars++) for (const maxLines of [1, 2]) for (const t of texts(broken(p, { maxChars, maxLines }))) expect(wordsOf(t).length, `${maxChars}/${maxLines}: ${t}`).toBeGreaterThan(1);
    expect(texts(broken(written(empty(), 'Yes. | This is a different sentence.'), { maxChars: 20, maxLines: 1 }))[0]).toBe('Yes.');
  });
  it('keeps what was corrected by hand', () => {
    const p = written(empty()), first = list(p)[1], fixed = ops.setProps(p, [first.id], { text: 'My GARDEN has 7 old apple trees.' });
    expect(texts(broken(fixed, { maxChars: 16, maxLines: 1 })).join(' ')).toContain('My GARDEN has 7 old apple trees.');
    expect(texts(broken(broken(fixed, { maxChars: 16, maxLines: 1 }), WIDE))[1]).toBe('My GARDEN has 7 old apple trees.');
  });
  it('works without word times, keeps tracks apart and leaves locked ones alone', () => {
    const cues = [{ start: 0, end: 3, text: 'We left before sunrise and the fog was' }, { start: 3, end: 5, text: 'already here to stay.' }, { start: 8, end: 9, text: 'Fogbound again' }];
    const one = ops.addCaptions(empty(), ctx, cues), both = ops.addCaptions(one.project, ctx, cues.map((c) => ({ ...c, text: c.text.toUpperCase() }))).project;
    const p = broken(both, { maxChars: 24, maxLines: 1 }), lower = list(p).filter((c) => /[a-z]/.test(c.text)), upper = list(p).filter((c) => !/[a-z]/.test(c.text));
    expect(lower.map((c) => c.text).join(' ')).toBe(cues.map((c) => c.text).join(' '));
    expect(upper.map((c) => c.text)).toEqual(lower.map((c) => c.text.toUpperCase()));
    expect([lower[0].start, lower.at(-1)!.start, lower.at(-1)!.end, lower.every((c) => !c.wordTimes)]).toEqual([0, 8, 9, true]);
    const locked = { ...both, tracks: { [`v${lower[0].track}`]: { locked: true } } }, q = broken(locked, { maxChars: 24, maxLines: 1 });
    expect(list(q).filter((c) => c.track === lower[0].track)).toEqual(list(both).filter((c) => c.track === lower[0].track));
    expect(list(q).length).toBeGreaterThan(list(both).length);
  });
});

describe('a caption style', () => {
  it.each([[1920, 1080], [1080, 1920], [1080, 1080]])('fits the captions of a picture of %i x %i, and another one goes back to the lines before', (width, height) => {
    const shape = height > width ? { maxChars: 18, maxLines: 2 } : WIDE, p = written(empty({ width, height }), TALK, shape), edge = box(p, list(p)[0]).bottom;
    for (const c of list(p)) expect(box(p, c).bottom).toBeCloseTo(edge, 2);
    for (const preset of TITLE_PRESETS.filter((x) => x.category === 'Captions')) {
      const q = restyled(p, preset.id);
      expect(said(q), preset.id).toBe(said(p));
      for (const c of list(q)) {
        const b = box(q, c);
        expect(b.lines, `${preset.id}: ${c.text}`).toBeLessThanOrEqual(shape.maxLines);
        expect(b.top, preset.id).toBeGreaterThan(0.015);
        expect(b.bottom, `${preset.id}: ${c.text}`).toBeLessThan(0.985);
        expect(Math.abs(b.bottom - edge), `${preset.id}: ${c.text}`).toBeLessThan(0.02);
      }
      const { x: _x, y: _y, ...look } = ops.defaultCaptionStyle(p), none = Object.fromEntries(Object.keys(ops.captionStyle(list(q)[0])).filter((k) => k !== 'x' && k !== 'y').map((k) => [k, undefined]));
      const back = ops.styleCaptions(q, { ...none, ...look });
      // How long each word was is not known any more, so a break may come a word earlier or later.
      const again = fitCaptions(back, q);
      expect(Math.abs(list(again).length - list(p).length), preset.id).toBeLessThan(2);
      if (width === 1920) expect(texts(again), preset.id).toEqual(texts(p));
    }
  });
  it('with letters so large that single lines would only flash by gets two lines, and the next style goes back to one', () => {
    const TALL = { width: 1080, height: 1920 }, one = { maxChars: 18, maxLines: 1 }, p = written(empty(TALL), TALK, one);
    const choose = (q: Project, id: string) => { const { x: _x, y: _y, ...look } = styleFor(TITLE_PRESETS.find((x) => x.id === id)!, q); return refitCaptions(ops.styleCaptions(q, look), q, new Set(), true); };
    const short = (q: Project) => list(q).filter((c) => c.end - c.start < 0.7).length;
    // Other changes of the look do not ask for it.
    expect(short(restyled(p, 'caption-yellow'))).toBeGreaterThan(8);
    const yellow = choose(p, 'caption-yellow');
    expect([short(yellow), shapeOf(list(yellow)), said(yellow)]).toEqual([0, { maxChars: 18, maxLines: 2 }, said(p)]);
    expect(Math.max(...list(yellow).map((c) => box(yellow, c).lines))).toBe(2);
    // The size changed by hand keeps the two lines.
    expect(shapeOf(list(refitCaptions(ops.styleCaptions(yellow, { size: list(yellow)[0].size * 0.9 }), yellow, new Set()))).maxLines).toBe(2);
    const clean = choose(yellow, 'caption-clean');
    expect([shapeOf(list(clean)), texts(clean)]).toEqual([one, texts(choose(p, 'caption-clean'))]);
    // Who has wished for one line in this look since then keeps it.
    expect(shapeOf(list(broken(yellow, one)))).toEqual(one);
    // In a wide picture a line of the same style has room for enough words.
    expect(shapeOf(list(choose(written(empty()), 'caption-yellow')))).toEqual(WIDE);
  });
  it('that still fits changes no words', () => {
    const p = written(empty()), q = fitCaptions(ops.styleCaptions(p, { size: 0.05, color: '#ff0000' }), p);
    expect(list(q).map((c) => [c.id, c.text, c.start, c.end])).toEqual(list(p).map((c) => [c.id, c.text, c.start, c.end]));
  });
});

describe('a change that was made elsewhere', () => {
  const p = () => written(empty()), none = new Set<string>();
  it('gives captions new lines where their letters ask for it, and nothing else', () => {
    const was = p(), big = refitCaptions(ops.styleCaptions(was, { size: 0.12 }), was, none), edge = box(was, list(was)[0]).bottom;
    expect(list(big).length).toBeGreaterThan(list(was).length);
    for (const c of list(big)) { const b = box(big, c); expect([b.lines, b.w <= 1, Math.abs(b.bottom - edge) < 0.02], c.text).toEqual([1, true, true]); }
    for (const patch of [{ color: '#ff0000' }, { y: 0.2 }, { opacity: 0.5 }]) { const next = ops.styleCaptions(was, patch); expect(refitCaptions(next, was, none)).toBe(next); }
    // More words in one of them only move that one, so its lower edge stays.
    const [first] = list(was), typed = refitCaptions(ops.setProps(was, [first.id], { text: `${first.text}\nmore` }), was, none);
    expect([box(typed, list(typed)[0]).bottom, list(typed).length]).toEqual([expect.closeTo(edge, 2), list(was).length]);
  });
  it('keeps the selected caption, also when it is joined with the one before', () => {
    const was = broken(p(), { maxChars: 12, maxLines: 1 }), wish = { maxChars: 42, maxLines: 1 }, lost = list(was).filter((c) => !list(broken(was, wish)).some((x) => x.id === c.id));
    expect(lost.length).toBeGreaterThan(3);
    for (const c of lost) {
      const q = fitCaptions(was, was, { wish, keep: new Set([c.id]) }), now = list(q).find((x) => x.id === c.id)!;
      expect([now.start <= c.start && now.end >= c.start, wordsOf(now.text).includes(wordsOf(c.text)[0])]).toEqual([true, true]);
      expect(new Set(list(q).map((x) => x.id)).size).toBe(list(q).length);
      expect(texts(q)).toEqual(texts(broken(was, wish)));
    }
  });
});

describe('the place of captions', () => {
  it('means the edge of the block, whatever its number of lines', () => {
    const p = written(empty(), `Yes. | ${TALK}`, { maxChars: 24, maxLines: 2 }), lines = list(p).map((c) => box(p, c).lines);
    expect(new Set(lines)).toEqual(new Set([1, 2]));
    expect(placeOf(p, list(p))).toBe('bottom');
    for (const { value, side, at } of PLACES) {
      const q = putCaptions(p, value);
      expect(placeOf(q, list(q))).toBe(value);
      for (const c of list(q)) { const b = box(q, c); expect(side > 0 ? b.bottom : side < 0 ? b.top : c.y).toBeCloseTo(at, 2); }
    }
    expect(putCaptions(putCaptions(p, 'top'), 'top')).toEqual(putCaptions(p, 'top'));
  });
  it('stays when the text gets more lines, and where people have put a caption', () => {
    const p = written(empty()), [first] = list(p), edge = box(p, first).bottom;
    const long = holdCaptions(ops.setProps(p, [first.id], { text: `${first.text}\nAnd a second line` }), p);
    expect(box(long, list(long)[0]).bottom).toBeCloseTo(edge, 2);
    expect(list(long)[1]).toBe(list(p)[1]);
    const back = holdCaptions(ops.setProps(long, [first.id], { text: first.text }), long);
    expect(list(back)[0].y).toBeCloseTo(first.y, 3);
    const moved = ops.setProps(p, [first.id], { y: 0.97 }), typed = holdCaptions(ops.setProps(moved, [first.id], { text: 'Hi' }), moved);
    expect(list(typed)[0].y).toBe(0.97);
  });
});
