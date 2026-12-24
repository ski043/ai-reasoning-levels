import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import path from 'node:path';
import { test } from 'node:test';
import CanvasKitInit from 'canvaskit-wasm';
import type { Adjustment, Clip, MediaItem, Project, Shape, Thing, Title } from '../../shared/model/types.ts';
import { Finder } from '../../shared/render/follow.ts';
import { clipBox } from '../../shared/render/geometry.ts';
import { TextEngine } from '../../shared/text/engine.ts';
import { FONTS } from '../../shared/text/fonts.ts';
import { roughText } from '../../shared/text/rough.ts';
import { compileProject } from '../../shared/timeline/compile.ts';
import { alongWithClips, COVERED, designScale, refit } from '../../web/src/edit/format.ts';

/** Another shape of the picture, and how everything that lies on it is fitted. */

const media: MediaItem[] = [
  { id: 'v', name: 'v.mp4', type: 'video', duration: 20, width: 1920, height: 1080, hasAudio: true, details: { size: 1, createdAt: 0, fpsNum: 30, fpsDen: 1, frames: 600 } },
  { id: 'i', name: 'logo.png', type: 'image', duration: null, width: 500, height: 500, hasAudio: false },
];
const find = (id: string) => media.find((m) => m.id === id);
const clip = (id: string, mediaId: string, more: Partial<Clip> = {}): Clip => ({ id, mediaId, start: 0, in: 0, out: 4, volume: 1, fadeIn: 0, fadeOut: 0, ...more });
const title = (id: string, more: Partial<Title> = {}): Title => ({ id, text: id, start: 0, end: 4, x: 0.5, y: 0.5, size: 0.1, color: '#ffffff', lane: 1, ...more });
const bar = (id: string, more: Partial<Shape> = {}): Shape => ({ id, kind: 'rect', start: 0, end: 4, x: 0.5, y: 0.5, w: 0.4, h: 0.1, fill: '#ff0000', lane: 2, ...more });
const project = (more: Partial<Project> = {}): Project => ({ id: 'p', version: 1, name: 'P', width: 1920, height: 1080, fps: 30, clips: [], audio: [], titles: [], ...more });
const near = (a: number | undefined, b: number, by = 1e-3, what = '') => assert.ok(a !== undefined && Math.abs(a - b) <= by, `${what} expected ${b}, got ${a}`);
const TALL = { width: 1080, height: 1920 };
const K = designScale(TALL);

/** About where a title is, in parts of the picture. */
function box(p: Project, t: Title): { left: number; right: number; top: number; bottom: number } {
  const wide = p.width / p.height;
  const { w, h } = roughText(t.text, t, t.size, t.boxWidth && t.boxWidth * wide);
  const left = t.anchor === 'left' ? t.x : t.anchor === 'right' ? t.x - w / wide : t.x - w / 2 / wide;
  return { left, right: left + w / wide, top: t.y - h / 2, bottom: t.y + h / 2 };
}

test('titles and shapes fit into an upright picture, and back again', () => {
  const p = project({ titles: [title('Hello', { size: 0.12, x: 0.3, y: 0.4 })], shapes: [bar('s', { x: 0.8, y: 0.2, stroke: { color: '#ffffff', width: 0.01 } })] });
  const q = refit(p, TALL, find);
  assert.deepEqual([q.width, q.height], [1080, 1920]);
  near(q.titles[0].size, 0.12 * K);
  near(q.titles[0].x, 0.3, 0.04);
  near(q.titles[0].y, 0.4, 0.02);
  near(q.shapes![0].w, 0.4 * K);
  near(q.shapes![0].stroke!.width, 0.01 * K);
  const back = refit(q, p, find);
  near(back.titles[0].size, 0.12, 1e-4);
  near(back.titles[0].x, 0.3);
  near(back.shapes![0].h, 0.1, 1e-4);
  near(back.shapes![0].x, 0.8);
  // Only another resolution changes nothing else.
  assert.deepEqual(refit(p, { width: 3840, height: 2160 }, find), { ...p, width: 3840, height: 2160 });
});

test('what reaches from edge to edge still does so', () => {
  const p = project({ shapes: [bar('all', { w: 16 / 9, h: 1 }), bar('top', { w: 1.8, h: 0.12, y: 0.06 })], overlays: [clip('full', 'v', { lane: 3 })] });
  const q = refit(p, TALL, find);
  const [all, top] = q.shapes!;
  near(all.w, 1080 / 1920);
  assert.equal(all.h, 1);
  assert.ok(top.w >= 1080 / 1920, 'the bar still covers the whole width');
  assert.ok(top.h < 0.12);
  near(top.y - top.h / 2, 0, 1e-3, 'it stays at the edge');
  assert.deepEqual(q.overlays, p.overlays);
});

/** Distances and sizes in pixels, compared to the first title. */
function measure(p: Project): number[] {
  const [name, job] = p.titles;
  const unit = name.size * p.height;
  const logo = clipBox(p.overlays![0], find('i')!, p.width, p.height, 0);
  return [((job.y - name.y) * p.height) / unit, (logo.cx - name.x * p.width) / unit, (logo.cy - name.y * p.height) / unit, logo.h / unit, job.size / name.size];
}

test('a group keeps its arrangement, and so does what only lies side by side', () => {
  for (const group of ['g', undefined]) {
    const p = project({
      titles: [title('Kerf Studio', { x: 0.102, y: 0.8, size: 0.066, group, anchor: 'left' }), title('Woodworking', { x: 0.102, y: 0.86, size: 0.038, group, anchor: 'left', lane: 2 }), title('On its own', { x: 0.5, y: 0.2, lane: 5 }), title('Much later', { x: 0.1, y: 0.8, start: 8, end: 10 })],
      overlays: [clip('logo', 'i', { x: 0.05, y: 0.83, scale: 0.12, group, lane: 4 })],
    });
    const q = refit(p, TALL, find);
    const [a, b] = [measure(p), measure(q)];
    a.forEach((v, i) => near(b[i], v, 0.01));
    assert.ok(Math.abs(q.overlays![0].x! - 0.05) < 0.05, 'what lies on the left stays there');
    assert.ok(box(q, q.titles[1]).bottom <= 1 - COVERED.bottom + 1e-3, 'apps do not cover it');
    near(q.titles[2].size, 0.1 * K);
    near(q.titles[2].x, 0.5);
  }
});

test('long lines break, but words stay whole', () => {
  const p = project({ titles: [title('Every week I show you how to make something new', { size: 0.075 }), title('Unbelievable!', { size: 0.2, y: 0.2, lane: 2 }), title('Short', { boxWidth: 0.8, y: 0.8, lane: 3 })] });
  const q = refit(p, TALL, find);
  near(q.titles[0].size, 0.075 * K);
  assert.equal(q.titles[0].boxWidth, 0.94);
  assert.equal(q.titles[1].boxWidth, undefined);
  assert.ok(q.titles[1].size < 0.2 * K, 'one long word becomes smaller instead');
  assert.ok(q.titles[2].boxWidth! <= 0.94);
  for (const t of q.titles) { const b = box(q, t); assert.ok(b.left >= 0 && b.right <= 1, `${t.text}: ${b.left} to ${b.right}`); }
});

test('nothing leaves the picture, whatever the format', () => {
  let seed = 7;
  const random = (lo = 0, hi = 1) => { seed = (seed * 16807) % 2147483647; return lo + ((seed - 1) / 2147483646) * (hi - lo); };
  const sizes = [[1920, 1080], [1080, 1920], [1080, 1080], [1080, 1350], [1440, 1080], [2520, 1080]].map(([width, height]) => ({ width, height }));
  let checked = 0;
  for (let round = 0; round < 400; round++) {
    const p = project({
      ...sizes[round % sizes.length],
      titles: Array.from({ length: 5 }, (_, i) => title(['Hello', 'A longer line of text', 'Alex\nMorgan', 'What a day this was', 'Yes'][i], {
        x: random(0.02, 0.98), y: random(0.05, 0.95), size: random(0.03, 0.12), lane: i + 1, start: random(0, 3), anchor: random() < 0.3 ? 'left' : undefined, group: random() < 0.3 ? 'g' : undefined,
      })),
    });
    const inside = (q: Project, t: Title): boolean => { const b = box(q, t); return b.left > -1e-3 && b.right < 1.001 && b.top > -1e-3 && b.bottom < 1.001; };
    if (!p.titles.every((t) => inside(p, t))) continue;
    checked++;
    for (const size of sizes) {
      const q = refit(p, size, find);
      for (const t of q.titles) assert.ok(inside(q, t), `round ${round}, ${p.width} × ${p.height} to ${size.width} × ${size.height}: “${t.text}” ${JSON.stringify(box(q, t))}`);
    }
  }
  assert.ok(checked > 40, `only ${checked}`);
});

test('what comes from outside still starts there', () => {
  const keys = { x: [{ t: 0, v: -0.3 }, { t: 1, v: 0.2 }, { t: 4, v: 0.2 }] };
  const p = project({ titles: [title('From the left', { x: 0.2, keys })] });
  const q = refit(p, TALL, find);
  const [from, to] = q.titles[0].keys!.x;
  near(to.v, q.titles[0].x);
  assert.ok(box(q, { ...q.titles[0], x: from.v }).right < 0.01, `it starts at ${from.v}`);
});

test('a small picture in a corner stays there and does not become tiny', () => {
  const p = project({ clips: [clip('c', 'v')], overlays: [clip('cam', 'v', { x: 0.84, y: 0.84, scale: 0.26 })] });
  const q = refit(p, TALL, find);
  const b = clipBox(q.overlays![0], find('v')!, 1080, 1920, 0);
  assert.ok(b.w > 0.35 * 1080 && b.w < 0.6 * 1080, `${b.w}`);
  assert.ok(b.cx + b.w / 2 < 1080 && b.cx + b.w / 2 > 1080 * 0.9);
  assert.ok(b.cy + b.h / 2 < 1920 && b.cy + b.h / 2 > 1920 * 0.9);
  assert.deepEqual(q.clips, p.clips);
});

// ---- things in the picture ---------------------------------------------------------------------------------

const thing: Thing = { id: 'face', mediaId: 'v', path: [0, 0.4, 0.5, 0.2, 0, 600, 0.6, 0.5, 0.2, 0], marks: [0] };
const finder = (p: Project) => new Finder(compileProject(p, find), p.width, p.height, () => null);

test('what goes along with a thing keeps its distance to it', () => {
  const p = project({ clips: [clip('c', 'v')], things: [thing] });
  const seat = finder(p).seat('face', 0)!;
  const at: [number, number, number, number] = [seat.x, seat.y, seat.size, 0];
  const tied = { ...p, titles: [title('name', { x: seat.x + 0.05, y: seat.y - 0.2, follow: { thing: 'face', at } }), title('grows', { x: seat.x + 0.05, y: seat.y - 0.2, lane: 2, follow: { thing: 'face', at, grow: true } })] };
  /** Distance to the thing in pixels, compared to its size. */
  const distance = (q: Project, i: number, time: number): number[] => {
    const f = finder(q);
    const s = f.seat('face', time)!;
    const { pose } = f.pose(q.titles[i], time, time);
    const unit = s.size * q.height;
    return [((pose.x - s.x) * q.width) / unit, ((pose.y - s.y) * q.height) / unit, (q.titles[i].size * pose.scale * q.height) / unit];
  };
  const tall = refit(tied, TALL, find);
  const filled = alongWithClips(tall, { ...tall, clips: tall.clips.map((c) => ({ ...c, fit: 'fill' as const })) }, find);
  for (const q of [tall, filled]) {
    for (const time of [0, 2, 3.9]) {
      for (const i of [0, 1]) {
        const [a, b] = [distance(tied, i, time), distance(q, i, time)];
        near(b[0], a[0], 0.02, `across, title ${i} at ${time}`);
        near(b[1], a[1], 0.02, `up, title ${i} at ${time}`);
        if (i === 1) near(b[2], a[2], 0.02, 'size');
      }
    }
    near(q.titles[0].size, 0.1 * K, 1e-4);
  }
});

test('a region that hides something stays on it', () => {
  const region = { shape: 'rect' as const, x: 0.4, y: 0.3, w: 0.2, h: 0.1 };
  const p = project({ clips: [clip('c', 'v')], adjustments: [{ id: 'a', start: 1, end: 3, lane: 1, region, keys: { 'mask:x': [{ t: 0, v: 0.4 }, { t: 2, v: 0.5 }] }, effects: [{ id: 'f', type: 'pixelate', p: {} }] }] });
  /** The place in the picture of the clip, and its size compared to that. */
  const inClip = (q: Project, x: number, a: Adjustment): number[] => {
    const b = clipBox(q.clips[0], find('v')!, q.width, q.height, 0);
    return [(x * q.width - b.cx) / b.w, (a.region!.y * q.height - b.cy) / b.h, (a.region!.w * q.height) / b.h, (a.region!.h * q.height) / b.h];
  };
  const tall = refit(p, TALL, find);
  const filled = alongWithClips(tall, { ...tall, clips: tall.clips.map((c) => ({ ...c, fit: 'fill' as const })) }, find);
  for (const q of [tall, filled]) {
    const [a, b] = [p.adjustments![0], q.adjustments![0]];
    inClip(p, a.region!.x, a).forEach((v, i) => near(inClip(q, b.region!.x, b)[i], v, 2e-3));
    inClip(p, a.keys!['mask:x'][1].v, a).forEach((v, i) => near(inClip(q, b.keys!['mask:x'][1].v, b)[i], v, 2e-3));
  }
});

test('a zoom stays on what it shows', () => {
  const zoom = (id: string, start: number, x: number, more: Partial<Adjustment> = {}): Adjustment => ({ id, start, end: start + 1.5, lane: 1, fadeIn: 0, fadeOut: 0, zoom: { x, y: 0.3, by: 5 }, ...more });
  const base = project({ clips: [clip('c', 'v')], things: [thing] });
  const seat = finder(base).seat('face', 2)!;
  const p = {
    ...base,
    adjustments: [
      zoom('free', 0, 0.42, { keys: { 'zoom:x': [{ t: 0, v: 0.42 }, { t: 1, v: 0.57 }] } }),
      zoom('tied', 2, seat.x + 0.05, { zoom: { x: seat.x + 0.05, y: seat.y - 0.1, by: 5, calm: 0 }, follow: { thing: 'face', at: [seat.x, seat.y, seat.size, 0] } }),
    ],
  };
  /** The place in the picture of the clip that the middle of the finished picture shows. */
  const seen = (q: Project, id: string, time: number): [number, number] => {
    const { x, y } = finder(q).frame(id, time)!;
    const b = clipBox(q.clips[0], find('v')!, q.width, q.height, 0);
    return [(x * q.width - b.cx) / b.w, (y * q.height - b.cy) / b.h];
  };
  const tall = refit(p, TALL, find);
  const filled = alongWithClips(tall, { ...tall, clips: tall.clips.map((c) => ({ ...c, fit: 'fill' as const })) }, find);
  for (const q of [tall, filled]) {
    for (const [id, time] of [['free', 0], ['free', 0.5], ['free', 1.4], ['tied', 2.2], ['tied', 3.4]] as const) {
      const [a, b] = [seen(p, id, time), seen(q, id, time)];
      near(b[0], a[0], 4e-3, `across, ${id} at ${time}`);
      near(b[1], a[1], 4e-3, `up, ${id} at ${time}`);
    }
    q.adjustments!.forEach((a) => assert.equal(a.zoom!.by, 5));
  }
  const back = refit(tall, base, find).adjustments!;
  p.adjustments.forEach((a, i) => { near(back[i].zoom!.x, a.zoom!.x, 1e-4); near(back[i].zoom!.y, a.zoom!.y, 1e-4); });
});

test('captions change their size and place', () => {
  const p = project({ captions: { cues: [], style: { x: 0.5, y: 0.86, size: 0.055, color: '#ffffff' } } });
  const q = refit(p, TALL, find);
  near(q.captions!.style.size, 0.055 * K);
  assert.equal(q.captions!.style.y, 0.72);
  assert.equal(refit(q, p, find).captions!.style.y, 0.86);
  assert.equal(refit({ ...p, captions: { cues: [], style: { ...p.captions!.style, y: 0.2 } } }, TALL, find).captions!.style.y, 0.2, 'a place that somebody chose stays');
});

// ---- estimates ---------------------------------------------------------------------------------------------------

test('the size of a text is estimated well in every font', async () => {
  const wasm = path.dirname(createRequire(import.meta.url).resolve('canvaskit-wasm/bin/canvaskit.js'));
  const engine = new TextEngine(await CanvasKitInit({ locateFile: (f: string) => path.join(wasm, f) }), (file) => readFile(path.join('assets/fonts', file)));
  const texts: { text: string; wrap?: number; more?: Partial<Title> }[] = [
    { text: 'Three things nobody tells you' }, { text: 'Alex Morgan\nFilmmaker' }, { text: 'Now on sale', more: { upper: true, tracking: 0.1 } }, { text: 'Every week I show you how to make something new', wrap: 9 },
  ];
  for (const font of FONTS) {
    for (const { text, wrap, more } of texts) {
      const style = { font: font.name, weight: 700, ...more };
      await engine.ensure(font.name, text);
      const image = engine.draw({ text, style, size: 100, wrap: wrap ? wrap * 100 : null, color: '#ffffff', by: 'block' }, 0.05)!;
      const guess = roughText(text, style, 100, wrap && wrap * 100);
      if (wrap) near(guess.h / image.blockHeight, 1, 0.34, `${font.name}, lines of “${text}”`);
      else near(guess.w / image.blockWidth, 1, 0.16, `${font.name}, “${text}”`);
      if (!wrap) near(guess.h, image.blockHeight, 0.01, font.name);
    }
  }
});
