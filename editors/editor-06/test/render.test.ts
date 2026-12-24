import { createCanvas } from '@napi-rs/canvas';
import { describe, expect, it, vi } from 'vitest';
import { compileProject, evalKeyframes, projectDuration, projectFrames, rateValue } from '@shared/timing';
import type { Clip, ColorAdjust, Keyframe, Overlay, Project, Title } from '@shared/types';
import {
  BLEND_MODES, chromaParams, colorTable, EFFECTS, encodeTable, FONTS, itemBox, keepEdge, layoutTitle, LOOKS, MASKS, parseCube, PICTURE_ANIMS, pictureSize, renderFrame, sampleTable, SHAPES, TEXT_ANIMS,
  TITLE_PRESETS, TRANSITIONS, wordTimes, type Ctx2D, type RenderEnv, type Surface,
} from '@shared/render/index';
import { pictureMotion } from '@shared/render/anims';
import { CpuPixels } from '@shared/render/pixels';
import { styleFor } from '../src/client/library/catalogue/title-styles';
import { createNodeEnv, loadStill, RawPicture } from '../src/server/export/canvas-env';
import { fixtures } from './fixtures.mjs';
import { compare, drawInNode, nodeEnv } from './render/node';
import { media, SCENES } from './render/scenes';
import { picture } from './render/pictures';

const clip = (mediaId: string, extra: Partial<Clip> = {}): Clip => ({ id: `c-${mediaId}`, mediaId, start: 0, in: 0, out: 4, volume: 1, fadeIn: 0, fadeOut: 0, ...extra });
const over = (extra: Partial<Overlay>): Overlay => ({ id: 'o', kind: 'media', track: 1, start: 0, in: 0, out: 4, volume: 1, fadeIn: 0, fadeOut: 0, ...extra });
const title = (text: string, extra: Partial<Title> = {}): Title => ({ id: 't', text, start: 0, end: 4, x: 0.5, y: 0.5, size: 0.1, color: '#ffffff', ...extra });
const project = (p: Partial<Project>): Project => ({ id: 'p', version: 1, name: '', width: 1280, height: 720, fps: 30, clips: [], audio: [], titles: [], ...p });
const ctx = createCanvas(1, 1).getContext('2d') as unknown as Ctx2D;

function draw(p: Partial<Project>, frame = 0, width = 1280, env: RenderEnv = nodeEnv) {
  const full = project(p), height = Math.round((width * full.height) / full.width);
  const canvas = drawInNode({ name: '', group: '', project: full, frame }, width, height, env);
  return { width, height, data: canvas.getContext('2d').getImageData(0, 0, width, height).data };
}
type Drawn = ReturnType<typeof draw>;
const at = (d: Drawn, x: number, y: number) => Array.from(d.data.slice((y * d.width + x) * 4, (y * d.width + x) * 4 + 3));
/** Around everything brighter than `min`. */
function ink(d: Drawn, min = 100) {
  let x0 = Infinity, y0 = Infinity, x1 = -1, y1 = -1;
  for (let y = 0; y < d.height; y++) for (let x = 0; x < d.width; x++) if (Math.max(...at(d, x, y)) > min) { x0 = Math.min(x0, x); x1 = Math.max(x1, x + 1); y0 = Math.min(y0, y); y1 = Math.max(y1, y + 1); }
  return { x0, y0, x1, y1, cx: (x0 + x1) / 2, cy: (y0 + y1) / 2, w: x1 - x0, h: y1 - y0 };
}

describe('the base project', () => {
  it('copies a clip of the same size exactly', () => {
    expect(Buffer.from(draw({ clips: [clip('photo')] }).data).equals(Buffer.from(picture('photo', 1280, 720)))).toBe(true);
  });
  it('centres a clip that does not fill the picture, uncropped, on black', () => {
    const d = draw({ clips: [clip('portrait')] }), box = ink(d, 8);
    expect([box.w, box.y0, box.y1]).toEqual([405, 0, 720]);
    expect(Math.abs(box.cx - 640)).toBeLessThanOrEqual(0.5);
    expect(at(d, 430, 300)).toEqual([0, 0, 0]);
  });
  it('turns clips and shapes by exactly half a turn', () => {
    const upright = draw({ clips: [clip('photo')] }), turned = draw({ clips: [clip('photo', { rotation: 180 })] });
    for (const [x, y] of [[200, 150], [900, 500], [640, 80]]) expect(at(turned, 1280 - 1 - x, 720 - 1 - y).every((v, i) => Math.abs(v - at(upright, x, y)[i]) < 12)).toBe(true);
    const box = ink(draw({ overlays: [over({ kind: 'shape', rotation: 180, shape: { type: 'rect', w: 0.5, h: 0.25, fill: '#ffffff' } })] }));
    expect([box.w, box.h]).toEqual([360, 180]);
  });
  it('is black in gaps and fades from and to black', () => {
    expect(ink(draw({ clips: [clip('photo', { start: 2 })] }, 10), 0).x1).toBe(-1);
    const full = at(draw({ clips: [clip('red')] }, 30), 600, 300), half = at(draw({ clips: [clip('red', { fadeIn: 2 })] }, 30), 600, 300), out = at(draw({ clips: [clip('red', { fadeOut: 2 })] }, 90), 600, 300);
    expect(Math.abs(half[0] - full[0] / 2)).toBeLessThan(5);
    expect(Math.abs(out[0] - full[0] / 2)).toBeLessThan(5);
  });
  it('centres the capital letters of a title on x, y', () => {
    for (const [x, y, size] of [[0.5, 0.5, 0.1], [0.3, 0.8, 0.2], [0.62, 0.21, 0.063]]) {
      const box = ink(draw({ titles: [title('HIH', { x, y, size })] }));
      expect(Math.abs(box.cx - x * 1280)).toBeLessThanOrEqual(1);
      expect(Math.abs(box.cy - y * 720)).toBeLessThanOrEqual(1);
    }
  });
});

describe('the end of the video', () => {
  const bright = (p: Partial<Project>, frame: number) => Math.max(...at(draw(p, frame, 320), 160, 90));
  const cases: [string, Partial<Project>][] = [
    ['2.01 s at 30', { clips: [clip('red', { out: 2.01 })] }], ['2.013 s at 24', { fps: 24, clips: [clip('red', { out: 2.013 })] }], ['a photo of 1.21 s', { clips: [clip('photo', { out: 1.21 })] }],
    ['a start between frames', { clips: [clip('red', { start: 0.005, out: 1 })] }], ['a whole file', { clips: [clip('red', { out: 3.04 })] }], ['12.48 s', { clips: [clip('red', { out: 12.48 })] }],
    ['12.48 s at 25', { fps: 25, clips: [clip('red', { out: 12.48 })] }], ['29.97', { fps: 29.97, clips: [clip('red', { out: 9.2915 })] }], ['less than a frame', { clips: [clip('red', { out: 0.01 })] }],
    ['a sound that is a little longer', { clips: [clip('red', { out: 2 })], audio: [{ ...clip('sound', { out: 2.03 }), track: 0 }] }],
    ['a layer that is a little longer', { clips: [clip('red', { out: 2 })], overlays: [over({ mediaId: 'logo', out: 2.03, scale: 0.1, x: 0.1 })] }],
  ];
  it('shows the last picture, never black', () => {
    for (const [name, p] of cases) {
      const frames = projectFrames(project(p));
      expect(bright(p, frames - 1), name).toBeGreaterThan(60);
      expect(Math.abs(frames - projectDuration(project(p)) * rateValue(p.fps ?? 30)), name).toBeLessThan(1);
      expect(compileProject(project(p)).frames).toBe(frames);
    }
  });
  it('lasts as long as the longest layer', () => {
    expect(projectFrames(project({ clips: [clip('red', { out: 2 })], titles: [title('later', { end: 3 })] }))).toBe(90);
    expect(projectFrames(project({}))).toBe(0);
  });
});

describe('titles', () => {
  const p = { width: 1920, height: 1080 };
  it('keeps line breaks and wraps long lines evenly', () => {
    expect(layoutTitle(title('one\ntwo\n\nthree'), p, ctx).lines.map((l) => l.text)).toEqual(['one', 'two', '', 'three']);
    const l = layoutTitle(title('Say every single word of this rather long sentence out loud', { size: 0.12 }), p, ctx), widths = l.lines.map((x) => x.w);
    expect(l.lines.length).toBeGreaterThan(1);
    expect(Math.max(...widths)).toBeLessThanOrEqual(0.92 * 1920 + 1);
    expect(Math.min(...widths)).toBeGreaterThan(0.6 * Math.max(...widths));
  });
  it('leaves room around a marked or growing word', () => {
    const wide = (mode?: 'color' | 'box' | 'pop') => {
      const l = layoutTitle(title('one two three', mode && { highlight: { mode, color: '#00ff00' } }), { width: 1280, height: 720 }, ctx);
      return (l.words[1].x - l.words[0].x - l.words[0].w) / l.em;
    };
    expect(wide('color')).toBeCloseTo(wide(), 5);
    expect(wide('box') - wide()).toBeCloseTo(0.16, 3);
    expect(wide('pop') - wide()).toBeCloseTo(0.13, 3);
  });
  it('makes the text smaller before it cuts a word, but not endlessly', () => {
    const tall = { width: 1080, height: 1920 }, room = 0.92 * 1080;
    const at = (size: number, text = 'HELLO') => layoutTitle(title(text, { size }), tall, ctx);
    const small = at(0.1), hello = at(0.2);
    expect(small.em).toBe(192);
    expect(hello.lines.map((l) => l.text)).toEqual(['HELLO']);
    expect(hello.lines[0].w).toBeCloseTo(room, 0);
    expect(at(0.22, 'Say HELLO now').lines.every((l) => /^(Say|HELLO|now|Say HELLO|HELLO now)$/.test(l.text))).toBe(true);
    // Twice as large as what fits it is cut, and the size goes on from where it was.
    const fits = hello.em / 1920, over = at(fits * 2.02);
    expect(at(fits * 1.98).lines).toHaveLength(1);
    expect(over.lines.length).toBeGreaterThan(1);
    expect(over.em).toBeCloseTo(hello.em * 1.01, 0);
  });
  it('cuts a word that is longer than the line, and only then', () => {
    expect(layoutTitle(title('W'.repeat(60)), p, ctx).lines.length).toBeGreaterThan(1);
    expect(layoutTitle(title('a Donaudampfschifffahrtsgesellschaft', { size: 0.09 }), p, ctx).lines.every((l) => l.text === 'a' || !l.text.includes('Donau') || l.text.endsWith('gesellschaft'))).toBe(true);
  });
  it('aligns lines inside the block', () => {
    const edges = (align: Title['align']) => layoutTitle(title('long line here\nshort', { align }), p, ctx).lines.map((l) => [l.x, l.x + l.w]);
    const [[l0], [l1]] = edges('left'), [[, r0], [, r1]] = edges('right'), [[a0, b0], [a1, b1]] = edges('center');
    expect(l1).toBeCloseTo(l0); expect(r1).toBeCloseTo(r0); expect(a1 + b1).toBeCloseTo(a0 + b0);
  });
  it('treats emoji and accents as one letter and finds text cursors', () => {
    const l = layoutTitle(title('a👨‍👩‍👧é b'), p, ctx);
    expect(l.lines[0].glyphs.map((g) => g.text)).toEqual(['a', '👨‍👩‍👧', 'é', ' ', 'b']);
    expect(l.words.map((w) => w.text)).toEqual(['a👨‍👩‍👧é', 'b']);
    expect(l.carets).toHaveLength(6);
    expect(l.carets.at(-1)!.x).toBeCloseTo(l.text.x + l.text.w, 0);
  });
  it('lays out right-to-left text from the right', () => {
    const l = layoutTitle(title('שלום עולם'), p, ctx);
    expect(l.lines[0].rtl).toBe(true);
    expect(l.words[0].x).toBeGreaterThan(l.words[1].x);
  });
  it('spreads the spoken words over the whole title', () => {
    const l = layoutTitle(title('One two extraordinarily, four'), p, ctx), times = wordTimes(l, 3);
    expect(times[0][0]).toBe(0);
    expect(times.at(-1)![1]).toBeCloseTo(3);
    times.slice(1).forEach(([from], i) => expect(from).toBeCloseTo(times[i][1]));
    expect(times[2][1] - times[2][0]).toBeGreaterThan(times[0][1] - times[0][0]);
  });
  it('marks the spoken word, with and without a shadow', () => {
    for (const shadow of [undefined, { color: '#000000', opacity: 1, blur: 0.1, x: 0, y: 0 }]) {
      const d = draw({ clips: [], titles: [title('one two', { highlight: { mode: 'box', color: '#ff0000' }, shadow })] }, 30);
      let red = 0;
      for (let i = 0; i < d.data.length; i += 4) if (d.data[i] > 240 && d.data[i + 1] < 20) red++;
      expect(red).toBeGreaterThan(1000);
    }
  });
  it('keeps the left edge of a left-aligned title when its text changes', () => {
    const before = title('Mia', { align: 'left', x: 0.2 }), after = { ...before, text: 'Mia Alexandra Fischer' };
    after.x = keepEdge(before, after, p, ctx);
    const left = (t: Title) => t.x * p.width + layoutTitle(t, p, ctx).box.x;
    expect(left(after)).toBeCloseTo(left(before));
  });
});

describe('the language of the browser', () => {
  it('does not change capital letters', () => {
    const { toLocaleUpperCase } = String.prototype;
    // As in a Turkish browser.
    String.prototype.toLocaleUpperCase = function (this: string) { return toLocaleUpperCase.call(this, 'tr'); };
    try {
      expect('i'.toLocaleUpperCase()).toBe('İ');
      const of = (text: string) => layoutTitle(title(text, { uppercase: true, size: 0.02 }), { width: 1280, height: 720 }, ctx).lines.map((l) => l.text).join(' ');
      expect(of('istanbul ıssız titel')).toBe('ISTANBUL ISSIZ TITEL');
      expect(of('straße, grüße, žluťoučký, ñandú, привет, ﬁn')).toBe('STRASSE, GRÜSSE, ŽLUŤOUČKÝ, ÑANDÚ, ПРИВЕТ, FIN');
    } finally { String.prototype.toLocaleUpperCase = toLocaleUpperCase; }
  });
});

describe('keyframes in any order', () => {
  it('mean the same as sorted ones', () => {
    const list: Keyframe[] = [{ t: 2, v: 1 }, { t: 0, v: 0, ease: 'easeIn' }, { t: 1, v: 0.5, ease: 'hold' }, { t: 1, v: 0.7 }], before = structuredClone(list), sorted = [list[1], list[2], list[3], list[0]];
    for (let t = -0.5; t < 2.5; t += 0.125) expect(evalKeyframes(list, t), `at ${t}`).toBe(evalKeyframes(sorted, t));
    expect([evalKeyframes(list, 1), evalKeyframes(list, 1.5)]).toEqual([0.7, 0.85]);
    expect(list).toEqual(before);
    const half = (x: Keyframe[]) => draw({ clips: [clip('red', { scale: 0.5, keyframes: { x } })] }, 45, 320);
    expect(Buffer.from(half(list).data).equals(Buffer.from(half(sorted).data))).toBe(true);
    // Centred at 0.85, and the right edge of the picture cuts it off.
    expect(ink(half(list), 20).cx / 320).toBeCloseTo(0.8, 2);
  });
});

describe('boxes for handles', () => {
  const box = (p: Partial<Project>, item: Clip | Overlay | Title, local: number) => itemBox(compileProject(project(p)), item, local, nodeEnv)!;
  it('surrounds what is drawn', () => {
    const item = clip('red', { scale: 0.4, x: 0.3, y: 0.6 }), b = box({ clips: [item] }, item, 1), seen = ink(draw({ clips: [item] }, 30));
    expect(b).toEqual({ cx: 384, cy: 432, w: 512, h: 288, rotation: 0 });
    expect(Math.abs(seen.w - b.w) + Math.abs(seen.h - b.h) + Math.abs(seen.cx - b.cx) + Math.abs(seen.cy - b.cy)).toBeLessThanOrEqual(2);
    const t = title('Hxg', { scale: 2, x: 0.4 }), tb = box({ titles: [t] }, t, 1), text = ink(draw({ titles: [t] }, 30));
    expect(text.x0).toBeGreaterThanOrEqual(tb.cx - tb.w / 2 - 1); expect(text.x1).toBeLessThanOrEqual(tb.cx + tb.w / 2 + 1);
    expect(text.y1).toBeLessThanOrEqual(tb.cy + tb.h / 2 + 1);
  });
  it('follows keyframes, but not entrances and loops', () => {
    const item = over({ mediaId: 'red', keyframes: { x: [{ t: 0, v: 0 }, { t: 2, v: 1 }], scale: [{ t: 0, v: 1 }, { t: 2, v: 0.5 }], rotation: [{ t: 0, v: 0 }, { t: 2, v: 90 }] } });
    const b = box({ overlays: [item] }, item, 1);
    expect([b.cx, b.w, b.rotation]).toEqual([640, 960, 45]);
    const calm = over({ mediaId: 'red', scale: 0.5 }), moving = { ...calm, animIn: { type: 'slide-left', duration: 2 }, animLoop: { type: 'swing', duration: 1 } };
    expect(box({ overlays: [moving] }, moving, 0.3)).toEqual(box({ overlays: [calm] }, calm, 0.3));
  });
  it('knows shapes, hidden areas and missing files', () => {
    const shape = over({ kind: 'shape', shape: { type: 'rect', w: 0.5, h: 0.25, fill: '#fff' } }), blur = over({ kind: 'blur', blur: { style: 'blur', amount: 0.5, shape: 'rect', w: 0.5, h: 0.5 } });
    expect(box({}, shape, 0)).toMatchObject({ w: 360, h: 180 });
    expect(box({}, blur, 0)).toMatchObject({ w: 640, h: 360 });
    expect(box({}, over({ mediaId: 'gone' }), 0)).toBeNull();
  });
  it('suggests sizes for decoding', () => {
    const size = { width: 1920, height: 1080 }, of = (c: Clip | Overlay) => pictureSize(compileProject(project({ width: 1920, height: 1080 })), c, size, (id) => ({ ...media('photo')!, id, width: 3840, height: 2160 }));
    expect(of(clip('a'))).toEqual({ width: 1920, height: 1080 });
    expect(of(clip('a', { scale: 0.25 }))).toEqual({ width: 480, height: 270 });
    expect(of(clip('a', { crop: { l: 0.5, t: 0.5, r: 0, b: 0 } }))).toEqual({ width: 3840, height: 2160 });
    expect(of(clip('a', { keyframes: { scale: [{ t: 0, v: 0.5 }, { t: 1, v: 1.5 }] } }))).toEqual({ width: 2880, height: 1620 });
    expect(of(clip('a', { scale: 4 }))).toEqual({ width: 3840, height: 2160 });
  });
});

describe('colour', () => {
  const cube = (size: number, f: (c: number[]) => number[]) => {
    const lines = [`TITLE "My look"`, `LUT_3D_SIZE ${size}`];
    for (let b = 0; b < size; b++) for (let g = 0; g < size; g++) for (let r = 0; r < size; r++) lines.push(f([r, g, b].map((v) => v / (size - 1))).join(' '));
    return lines.join('\r\n');
  };
  it('reads .cube files of any size and kind', () => {
    const swapped = parseCube(cube(17, ([r, g, b]) => [b, g, r]));
    expect([swapped.title, swapped.size]).toEqual(['My look', 17]);
    const [r, g, b] = sampleTable(swapped, [1, 0.5, 0]);
    expect(r).toBeCloseTo(0, 2); expect(g).toBeCloseTo(0.5, 2); expect(b).toBeCloseTo(1, 2);
    const large = parseCube(cube(48, ([x, y, z]) => [x * x, y, z]));
    expect(large.size).toBe(33);
    expect(sampleTable(large, [0.5, 0.2, 0.9])[0]).toBeCloseTo(0.25, 2);
    const curve = parseCube('# comment\nLUT_1D_SIZE 3\nDOMAIN_MIN 0 0 0\nDOMAIN_MAX 1 1 1\n0 0 0\n0.8 0.5 0.2\n1 1 1\n');
    expect(sampleTable(curve, [0.5, 0.5, 0.5]).map((v) => Math.round(v * 10) / 10)).toEqual([0.8, 0.5, 0.2]);
  });
  it('reads .cube files with a shaper in front of the table', () => {
    const round = (t: ReturnType<typeof parseCube>, c: [number, number, number]) => sampleTable(t, c).map((v) => Math.round(v * 100) / 100);
    const both = (more: string, shaper: string[], [, , ...table]: string[]) => parseCube(['LUT_1D_SIZE 3', 'LUT_3D_SIZE 2', more, ...shaper, ...table].join('\n'));
    const same = cube(2, (c) => c).split('\r\n'), swapped = cube(2, ([r, g, b]) => [b, g, r]).split('\r\n'), straight = ['0 0 0', '0.5 0.5 0.5', '1 1 1'];
    expect(round(both('', straight, same), [0.25, 0.5, 1])).toEqual([0.25, 0.5, 1]);
    expect(round(both('', ['0 0 0', '0.8 0.5 0.1', '1 1 1'], swapped), [0.5, 0.5, 0.5])).toEqual([0.1, 0.5, 0.8]);
    // Each of the two has its own range: 0.5 is the first entry of the shaper here, and what it makes of 1 is the middle of the table.
    expect(round(both('LUT_1D_INPUT_RANGE 0.5 1\nLUT_3D_INPUT_RANGE 0 2', straight, same), [0.5, 0.75, 1])).toEqual([0, 0.25, 0.5]);
    expect(round(both('DOMAIN_MIN 0.5 0 0\nDOMAIN_MAX 1 1 1', straight, same), [0.75, 0.5, 0])).toEqual([0.5, 0.5, 0]);
  });
  it('explains broken files', () => {
    expect(() => parseCube('hello')).toThrow('not a .cube');
    expect(() => parseCube('LUT_3D_SIZE 4\n0 0 0\n')).toThrow('incomplete');
    // Enough lines for one of the tables, but not for both.
    expect(() => parseCube(`LUT_1D_SIZE 4\n${cube(2, (c) => c)}`)).toThrow('incomplete');
    expect(() => parseCube(`LUT_1D_SIZE 1\n0 0 0\n${cube(2, (c) => c)}`)).toThrow('not a .cube');
  });
  it('combines the imported table, sliders and look, and finds the result again', () => {
    const luts = { a: { name: 'A', ...encodeTable(parseCube(cube(5, ([r, g, b]) => [1 - r, 1 - g, 1 - b]))) } };
    expect(colorTable({}, { luts })).toBeNull();
    expect(colorTable({ color: { exposure: 0 }, look: { id: 'noir', amount: 0 } }, { luts })).toBeNull();
    const inverted = colorTable({ lut: { id: 'a', amount: 1 } }, { luts })!, half = colorTable({ lut: { id: 'a', amount: 0.5 } }, { luts })!;
    expect(Array.from(inverted.data.slice(0, 3))).toEqual([255, 255, 255]);
    expect(half.data[0]).toBe(128);
    expect(colorTable({ lut: { id: 'a', amount: 1 } }, { luts })).toBe(inverted);
    expect(colorTable({ lut: { id: 'a', amount: 1 }, color: { exposure: 20 } }, { luts })!.key).not.toBe(inverted.key);
    expect(colorTable({ lut: { id: 'missing', amount: 1 } }, { luts })).toBeNull();
  });
  it('has a quick version for dragging that is close to the exact one', () => {
    const item = { color: { exposure: 25, saturation: 30, temperature: -20 }, look: { id: 'teal-orange', amount: 0.8 } };
    const exact = colorTable(item, {})!, quick = colorTable(item, {}, true)!;
    expect([exact.size, quick.size, exact.key === quick.key]).toEqual([33, 17, false]);
    let sum = 0, worst = 0;
    for (let i = 0; i < 1000; i++) {
      const c: [number, number, number] = [(i * 0.137) % 1, (i * 0.389) % 1, (i * 0.713) % 1], a = sampleTable(exact, c), b = sampleTable(quick, c);
      for (let k = 0; k < 3; k++) { const d = Math.abs(a[k] - b[k]); sum += d; worst = Math.max(worst, d); }
    }
    expect(sum / 3000).toBeLessThan(0.004);
    expect(worst).toBeLessThan(0.08);
  });
  it('gives looks that keep dark dark and bright bright', () => {
    for (const { id } of LOOKS) {
      const t = colorTable({ look: { id, amount: 1 } }, {})!, y = (v: number) => { const [r, g, b] = sampleTable(t, [v, v, v]); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
      expect(y(0), id).toBeLessThan(0.25);
      expect(y(1), id).toBeGreaterThan(0.7);
      for (let v = 0; v < 1; v += 1 / 16) expect(y(v + 1 / 16), `${id} at ${v}`).toBeGreaterThanOrEqual(y(v) - 0.01);
    }
  });
  it('removes a green background and keeps the person', () => {
    const chroma = { color: '#2ea84a', similarity: 0.3, smoothness: 0.12, spill: 0.6 }, cpu = new CpuPixels();
    const out = cpu.run(new Uint8Array([46, 168, 74, 255, 60, 176, 90, 255, 214, 160, 130, 255, 20, 20, 20, 255]), 4, 1, { chroma });
    expect([out[3], out[7], out[11], out[15]]).toEqual([0, 0, 255, 255]);
    expect(Math.abs(out[8] - 214) + Math.abs(out[9] - 160)).toBeLessThan(12);
    expect(chromaParams(chroma).spill).toBeCloseTo(0.6);
  });
  it('removes the whole screen when a dark corner of it was picked, and keeps greys', () => {
    const chroma = { color: '#0a3a16', similarity: 0.35, smoothness: 0.12, spill: 0.5 };
    const colours = [[10, 58, 22], [30, 178, 66], [35, 36, 42], [233, 233, 236], [232, 183, 150]];
    const out = new CpuPixels().run(new Uint8Array(colours.flatMap((c) => Array(4).fill([...c, 255]).flat())), 20, 1, { chroma });
    expect(colours.map((_, i) => out[(i * 4 + 2) * 4 + 3])).toEqual([0, 0, 255, 255, 255]);
  });
  it('trims the edge of what is left a little further with every step', () => {
    const w = 1200, h = 1080, src = new Uint8Array(w * h * 4);
    for (let i = 0; i < w * h; i++) src.set(i % w < w / 2 ? [30, 178, 66, 255] : [200, 150, 120, 255], i * 4);
    const cpu = new CpuPixels(), left = (edge: number) => {
      const row = cpu.run(src, w, h, { chroma: { color: '#1eb242', similarity: 0.3, smoothness: 0.1, spill: 0, edge } }).slice(500 * w * 4, 501 * w * 4);
      expect([row[3], row[w * 4 - 1]], `both sides at ${edge}`).toEqual([0, 255]);
      return row.reduce((sum, v, i) => (i % 4 === 3 ? sum + v / 255 : sum), 0);
    };
    const kept = [0, 0.05, 0.1, 0.2, 0.4, 0.7, 1].map(left);
    kept.slice(1).forEach((v, i) => expect(v, `step ${i + 1}`).toBeLessThan(kept[i]));
    expect(kept[0] - kept.at(-1)!).toBeGreaterThan(2);
    expect(kept[0] - kept.at(-1)!).toBeLessThan(8);
  });
  it('follows tone curves, for all colours and for one', () => {
    const at = (curves: NonNullable<ColorAdjust['curves']>, c: [number, number, number]) => sampleTable(colorTable({ color: { curves } }, {})!, c);
    const s = { rgb: [[0, 0], [0.25, 0.15], [0.75, 0.85], [1, 1]] as [number, number][] };
    expect(at(s, [0.25, 0.25, 0.25])[0]).toBeCloseTo(0.15, 1);
    expect(at(s, [0.75, 0.75, 0.75])[1]).toBeCloseTo(0.85, 1);
    const blue = at({ b: [[0, 0.2], [1, 0.8]] }, [0.5, 0, 0]);
    expect([blue[0], blue[1]].map((v) => Math.round(v * 20) / 20)).toEqual([0.5, 0]);
    expect(blue[2]).toBeCloseTo(0.2, 1);
    let last = -1;
    for (let v = 0; v <= 1; v += 1 / 32) { const y = at({ rgb: [[0, 0], [0.45, 0.1], [0.5, 0.9], [1, 1]] }, [v, v, v])[0]; expect(y).toBeGreaterThanOrEqual(last - 1e-6); last = y; }
    for (const nothing of [{}, { rgb: [] }, { r: [[0.5, 0.5]] as [number, number][] }, { g: [[0, 0], [1, 1]] as [number, number][] }]) expect(colorTable({ color: { curves: nothing } }, {})).toBeNull();
  });
  it('keeps a blue sky blue or grey, never green', () => {
    for (const { id } of LOOKS) {
      const t = colorTable({ look: { id, amount: 1 } }, {})!;
      for (const sky of [[0.35, 0.55, 0.85], [0.55, 0.7, 0.9], [0.2, 0.4, 0.75]] as [number, number, number][]) {
        const [r, g, b] = sampleTable(t, sky);
        expect(g - Math.max(r, b), `${id} at ${sky}`).toBeLessThan(0.06);
      }
    }
  });
});

describe('every feature', () => {
  const scenes = SCENES.filter((s) => /^(effect|transition|text move|move|preset|overlay|clip)\//.test(s.name));
  const size = { width: 320, height: 180 };
  it('draws the same frame again, whatever was drawn before', () => {
    const fresh = createNodeEnv(nodeEnv);
    for (const s of scenes) {
      const bytes = (env: RenderEnv) => Buffer.from(drawInNode(s, size.width, size.height, env).data());
      expect(bytes(nodeEnv).equals(bytes(fresh)), s.name).toBe(true);
    }
  });
  it('leaves nothing of an entrance behind when it is over', () => {
    const shadow = { color: '#ff0000', opacity: 1, blur: 0.2, x: 0, y: 0.05 };
    const still: Partial<Title>[] = [
      { animIn: { type: 'stomp', duration: 0.4 } }, { animOut: { type: 'zoom-out', duration: 0.4 } }, { animIn: { type: 'typewriter', duration: 0.4 } },
      { keyframes: { blur: [{ t: 0, v: 0.6 }, { t: 0.4, v: 0 }] } },
    ];
    for (const extra of still) {
      const p = { titles: [title('HOLD ME', { shadow, ...extra })] }, env = createNodeEnv(nodeEnv);
      for (const [moving, held] of [[5, 40], [11, 13], [115, 40]]) {
        draw(p, moving, 320, env);
        const alone = draw(p, held, 320, createNodeEnv(nodeEnv));
        expect(Buffer.from(draw(p, held, 320, env).data).equals(Buffer.from(alone.data)), `${JSON.stringify(extra)} ${moving}, ${held}`).toBe(true);
      }
    }
  });
  it('gives back all surfaces', () => {
    const inner = createNodeEnv(nodeEnv), out = new Set<Surface>();
    const env: RenderEnv = {
      ...inner, media: inner.media, picture: inner.picture, pixels: (a, b) => inner.pixels(a, b),
      surface(w, h) { const s = inner.surface(w, h); out.add(s); return s; },
      release(s) { expect(out.delete(s)).toBe(true); inner.release(s); },
    };
    const target = createCanvas(size.width, size.height).getContext('2d') as unknown as Ctx2D;
    for (const s of scenes) {
      const cp = compileProject(s.project), step = (n: number) => { renderFrame(target, cp, s.frame + n, env, size); return out.size; };
      step(0); step(1);
      const kept = step(2);
      expect(step(3), s.name).toBeLessThanOrEqual(kept + 1);
      expect(step(4), s.name).toBeLessThanOrEqual(kept + 1);
    }
  });
  it('starts and ends transitions without a jump', () => {
    const before = draw({ clips: [clip('photo')] }, 10, 320).data, after = draw({ clips: [clip('night')] }, 10, 320).data;
    for (const t of TRANSITIONS) {
      const p = { clips: [clip('photo', { out: 10 }), clip('night', { start: 10, out: 10, transition: { type: t.id, duration: 8 } })] };
      expect(compare(draw(p, 180, 320).data, before).mean, `${t.id} starts`).toBeLessThan(7);
      expect(compare(draw(p, 419, 320).data, after).mean, `${t.id} ends`).toBeLessThan(7);
    }
  });
  it('moves during the whole length of a transition', () => {
    const before = draw({ clips: [clip('red')] }, 10, 320).data, after = draw({ clips: [clip('blue')] }, 10, 320).data;
    for (const type of ['wipe', 'diagonal', 'clock', 'blinds', 'tiles', 'roll', 'circle', 'diamond', 'heart', 'star', 'push', 'reveal', 'doors', 'slices']) {
      const at = (part: number) => draw({ clips: [clip('red', { out: 10 }), clip('blue', { start: 10, out: 10, transition: { type, duration: 8 } })] }, 180 + Math.round(part * 240), 320).data;
      const share = (part: number) => compare(at(part), before).strong;
      expect(share(0.12), `${type} has begun`).toBeGreaterThan(0.0015);
      expect(compare(at(0.88), after).strong, `${type} has not ended`).toBeGreaterThan(0.0015);
      const steps = [0.1, 0.3, 0.5, 0.7, 0.9].map(share);
      expect(steps.every((v, i) => !i || v > steps[i - 1]), `${type}: ${steps}`).toBe(true);
    }
  });
  it('does not flicker between two clips, however long a transition is', () => {
    for (const { id } of TRANSITIONS) {
      const p = { clips: [clip('red', { out: 10 }), clip('blue', { start: 10, out: 10, transition: { type: id, duration: 3 } })] };
      const red = Array.from({ length: 90 }, (_, i) => { const [r, , b] = at(draw(p, 255 + i, 64), 32, 18); return r > b; });
      expect(red.filter((v, i) => i && v !== red[i - 1]).length, id).toBeLessThanOrEqual(3);
    }
  });
  it('keeps the edges of a clip that fills the picture outside, whatever keeps it moving', () => {
    for (const { id } of PICTURE_ANIMS.filter((a) => a.category === 'loop' && a.id !== 'spin' && a.id !== 'blink')) for (const shape of [{ width: 1280, height: 720 }, { width: 720, height: 1280 }]) {
      const p = { ...shape, clips: [clip('red', { fit: 'cover', animLoop: { type: id, duration: 0.7 } })] }, width = shape.width / 4;
      for (const frame of [4, 9, 17, 26, 53, 88]) {
        const d = draw(p, frame, width);
        for (const [x, y] of [[0, 0], [d.width - 1, 0], [0, d.height - 1], [d.width - 1, d.height - 1], [d.width >> 1, 0], [d.width >> 1, d.height - 1]]) expect(at(d, x, y)[0], `${id} ${frame} ${x},${y}`).toBeGreaterThan(200);
      }
    }
    // A small picture keeps its size.
    const small = ink(draw({ overlays: [over({ mediaId: 'red', scale: 0.4, animLoop: { type: 'float', duration: 3 } })] }, 0));
    expect(small.w).toBeLessThan(0.4 * 1280 + 8);
  });
  it('comes from black when a transition has no clip before it', () => {
    for (const t of TRANSITIONS) {
      const p = { clips: [clip('photo', { transition: { type: t.id, duration: 2 } })] };
      expect(compare(draw(p, 59, 320).data, draw({ clips: [clip('photo')] }, 59, 320).data).mean, t.id).toBeLessThan(7);
    }
  });
  it('looks the same in a small preview and in the export', () => {
    // Textures as fine as a pixel cannot look the same.
    const rough = /comic|static|scanlines|grain|old-film|posterise|vhs|stencil/;
    for (const s of SCENES.filter((x, i) => !rough.test(x.name) && (i % 6 === 0 || /^(effect|overlay)\//.test(x.name)))) {
      const small = drawInNode(s, 480, 270).getContext('2d').getImageData(0, 0, 480, 270).data, large = drawInNode(s, 1920, 1080), down = createCanvas(960, 540), quarter = createCanvas(480, 270);
      down.getContext('2d').drawImage(large, 0, 0, 960, 540);
      quarter.getContext('2d').drawImage(down, 0, 0, 480, 270);
      const d = compare(small, quarter.getContext('2d').getImageData(0, 0, 480, 270).data);
      expect(d.mean, s.name).toBeLessThan(2.5);
      expect(d.strong, s.name).toBeLessThan(0.02);
    }
  });
});

describe('effects', () => {
  const effect = (type: string, width: number, params = {}) => draw({ width: 1920, height: 1080, clips: [clip('photo', { effects: [{ id: 'e', type, params }] })] }, 20, width);
  const mean = (d: Drawn) => { let sum = 0; for (let i = 0; i < d.data.length; i += 4) sum += d.data[i] + d.data[i + 1] + d.data[i + 2]; return sum / (d.width * d.height * 3); };
  it('are as strong in a small preview as in the export', () => {
    for (const [type, params] of [['scanlines', {}], ['scanlines', { size: 3 }], ['neon-edges', {}], ['vhs', {}]] as const) {
      const large = mean(effect(type, 1920, params));
      for (const width of [640, 960, 1280]) expect(Math.abs(mean(effect(type, width, params)) - large), `${type} at ${width}`).toBeLessThan(2.5);
    }
  });
  it('leave no mark in the corner', () => {
    const [corner, beside] = [at(effect('neon-edges', 1920), 0, 0), at(effect('neon-edges', 1920), 40, 40)];
    expect(Math.max(...corner.map((v, i) => Math.abs(v - beside[i])))).toBeLessThan(12);
  });
});

describe('masks and backgrounds', () => {
  const ring = { width: 0.02, color: '#00ff00' }, isGreen = (c: number[]) => c[1] > 200 && c[0] < 60 && c[2] < 60;
  it('draws the border along the mask, whatever its edge', () => {
    for (const { id, mask } of MASKS.filter((m) => m.id !== 'linear')) for (const feather of [0, 0.1, 1]) for (const invert of [false, true]) {
      const d = draw({ clips: [clip('red', { mask: { ...mask, feather, invert }, border: ring })] });
      const row = Array.from({ length: d.width }, (_, x) => isGreen(at(d, x, 400))), edges = row.filter((g, x) => g && !row[x - 1]).length;
      expect(edges, `${id} ${feather} ${invert}`).toBe(2);
    }
    const split = draw({ clips: [clip('red', { mask: { ...MASKS.find((m) => m.id === 'linear')!.mask, feather: 0.2 }, border: ring })] });
    expect(Array.from({ length: 720 }, (_, y) => at(split, 640, y)).some(isGreen)).toBe(false);
  });
  it('makes the blurred background from what the clip shows', () => {
    // Left half white, right half black, and a red bar at the top that is cropped away.
    const w = 320, h = 180, bytes = new Uint8Array(w * h * 4).fill(255);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      if (y < 60) bytes.set([255, 0, 0], i); else if (x >= w / 2) bytes.set([0, 0, 0], i);
    }
    const env = createNodeEnv({ media: (id) => ({ ...media('photo')!, id, width: w, height: h }), picture: () => new RawPicture(w, h).set(bytes) });
    const d = draw({ clips: [clip('any', { scale: 0.5, crop: { l: 0, t: 0.34, r: 0, b: 0 }, flipX: true, backdrop: { type: 'blur', amount: 0 } })] }, 0, 1280, env);
    const [left, right] = [at(d, 30, 40), at(d, 1250, 40)];
    expect(Math.max(...left)).toBeLessThan(20);
    expect(Math.min(...right)).toBeGreaterThan(200);
  });
});

describe('see-through pictures', () => {
  it('blurs photos up to the edge, but leaves room around pictures with holes', () => {
    const solid = new RawPicture(64, 36).set(new Uint8Array(64 * 36 * 4).fill(255)), holes = new Uint8Array(64 * 36 * 4).fill(255);
    for (let y = 0; y < 36; y++) for (let x = 0; x < 64; x++) if (x < 16 || x > 47) holes[(y * 64 + x) * 4 + 3] = 0;
    const env = (p: RawPicture) => createNodeEnv({ media: (id) => ({ ...media('logo')!, id, width: 64, height: 36 }), picture: () => p });
    const blurred = { clips: [clip('any', { effects: [{ id: 'e', type: 'blur', params: { amount: 80 } }] })] };
    expect(at(draw(blurred, 0, 320, env(solid)), 0, 90)).toEqual([255, 255, 255]);
    const soft = at(draw(blurred, 0, 320, env(new RawPicture(64, 36).set(holes))), 80, 90)[0];
    expect(soft).toBeGreaterThan(60); expect(soft).toBeLessThan(200);
  });
});

describe('pictures from files', () => {
  it('are upright, and scaled down once when a size is given', async () => {
    const dir = fixtures(['photo.jpg', 'exif6.jpg']);
    const size = async (...args: Parameters<typeof loadStill>) => { const { width, height } = await loadStill(...args); return [width, height]; };
    expect(await size(`${dir}photo.jpg`)).toEqual([1600, 1000]);
    expect(await size(`${dir}exif6.jpg`)).toEqual([1000, 1600]);
    expect(await size(`${dir}photo.jpg`, { width: 320, height: 200 })).toEqual([320, 200]);
    expect(await size(`${dir}photo.jpg`, { width: 3200, height: 2000 })).toEqual([1600, 1000]);
  });
});

describe('title styles in other shapes', () => {
  it('keep words whole and stay inside the picture', () => {
    vi.stubGlobal('document', { createElement: () => createCanvas(1, 1) });
    for (const shape of [{ width: 1080, height: 1920 }, { width: 1080, height: 1080 }, { width: 2560, height: 1080 }]) for (const preset of TITLE_PRESETS) {
      const style = styleFor(preset, shape), l = layoutTitle(title(preset.text, style), shape, ctx), name = `${preset.id} in ${shape.width} x ${shape.height}`;
      expect(l.words.some((w) => w.rest), name).toBe(false);
      const a = ((style.rotation ?? 0) * Math.PI) / 180, scale = style.scale ?? 1;
      const across = (l.box.w * Math.abs(Math.cos(a)) + l.box.h * Math.abs(Math.sin(a))) * scale / 2, down = (l.box.w * Math.abs(Math.sin(a)) + l.box.h * Math.abs(Math.cos(a))) * scale / 2;
      expect(style.x! * shape.width - across, name).toBeGreaterThanOrEqual(0);
      expect(style.x! * shape.width + across, name).toBeLessThanOrEqual(shape.width);
      expect(style.y! * shape.height - down, name).toBeGreaterThanOrEqual(0);
      expect(style.y! * shape.height + down, name).toBeLessThanOrEqual(shape.height);
    }
    vi.unstubAllGlobals();
  });
});

describe('catalogues', () => {
  it('have enough entries with unique ids', () => {
    for (const [list, least] of [[TRANSITIONS, 24], [EFFECTS, 25], [LOOKS, 24], [TITLE_PRESETS, 30], [FONTS, 28], [SHAPES, 13], [MASKS, 5], [BLEND_MODES, 16]] as const) {
      expect(list.length).toBeGreaterThanOrEqual(least);
      expect(new Set(list.map((x) => x.id)).size).toBe(list.length);
    }
    for (const list of [PICTURE_ANIMS, TEXT_ANIMS]) expect(new Set(list.map((x) => `${x.category} ${x.id}`)).size).toBe(list.length);
  });
  it('say which loops take the whole length of a clip and which animations need a shape', () => {
    const at = (type: string, duration: number) => pictureMotion({ animLoop: { type, duration } }, { local: 1.3, len: 4, step: 1 / 30 }, { x: 0, y: 0, w: 0.5, h: 0.5 });
    for (const { id, category, whole } of PICTURE_ANIMS) if (category === 'loop') expect(JSON.stringify(at(id, 2)) === JSON.stringify(at(id, 3.1)), id).toBe(!!whole);
    expect(PICTURE_ANIMS.filter((a) => a.shapes).map((a) => `${a.category} ${a.id}`)).toEqual(['in draw', 'out draw']);
  });
  it('contain presets that only use what exists', () => {
    const has = (c: string, id: string | undefined) => !id || TEXT_ANIMS.some((a) => a.category === c && a.id === id);
    for (const { id, style } of TITLE_PRESETS) {
      const font = FONTS.find((f) => f.id === (style.font ?? 'inter'));
      expect(font, id).toBeTruthy();
      expect(style.weight == null || font!.weights.includes(style.weight), `${id}: weight`).toBe(true);
      expect(has('in', style.animIn?.type) && has('out', style.animOut?.type) && has('loop', style.animLoop?.type), `${id}: animation`).toBe(true);
    }
    expect(new Set(TITLE_PRESETS.map((p) => p.category)).size).toBe(6);
  });
});
