import assert from 'node:assert/strict';
import { test } from 'node:test';
import { checkProject, cleanProject } from '../../shared/model/schema.ts';
import type { Clip, CubeLut, MediaItem, Project, Saved, Thing, Title } from '../../shared/model/types.ts';
import { Finder } from '../../shared/render/follow.ts';
import { compileProject } from '../../shared/timeline/compile.ts';
import { designScale } from '../../web/src/edit/format.ts';
import { captionsFrom, captionStyle, designFrom, hasLook, lookFrom, placeDesign, withLook } from '../../web/src/edit/saved.ts';

/** What people keep for all of their projects. */

const media: MediaItem[] = [
  { id: 'v', name: 'v.mp4', type: 'video', duration: 20, width: 1920, height: 1080, hasAudio: true, details: { size: 1, createdAt: 0, fpsNum: 30, fpsDen: 1, frames: 600 } },
  { id: 's', name: 's.mp3', type: 'audio', duration: 60, width: null, height: null, hasAudio: true },
  { id: 'i', name: 'logo.png', type: 'image', duration: null, width: 500, height: 500, hasAudio: false },
];
const find = (id: string) => media.find((m) => m.id === id);
const MAGNET = { magnet: true, link: true };
const clip = (id: string, mediaId: string, start: number, to: number, more: Partial<Clip> = {}): Clip => ({ id, mediaId, start, in: 0, out: to, volume: 1, fadeIn: 0, fadeOut: 0, ...more });
const title = (id: string, start: number, end: number, more: Partial<Title> = {}): Title => ({ id, text: id, start, end, x: 0.5, y: 0.5, size: 0.1, color: '#ffffff', lane: 1, ...more });
const project = (more: Partial<Project> = {}): Project => ({ id: 'p', version: 1, name: 'P', width: 1920, height: 1080, fps: 30, clips: [], audio: [], titles: [], ...more });
const finder = (p: Project) => new Finder(compileProject(p, find), p.width, p.height, () => null);
const near = (a: number | undefined, b: number, by = 1e-3) => assert.ok(a !== undefined && Math.abs(a - b) <= by, `expected ${b}, got ${a}`);
const TALL = { width: 1080, height: 1920 };
const kept = (p: ReturnType<typeof designFrom>, kind: Saved['kind'] = 'design'): Saved => ({ id: 'k1', kind, name: 'Mine', createdAt: 0, project: p! });

// ---- designs ---------------------------------------------------------------------------------------

test('a design is a small project that can be saved', () => {
  const p = project({ clips: [clip('c', 'v', 0, 10)], titles: [title('t', 3, 6, { lane: 2 }), title('u', 3.5, 6, { lane: 3 }), title('other', 0, 2)], overlays: [clip('logo', 'i', 3, 3, { lane: 5 })], audio: [clip('ding', 's', 3.2, 1, { lane: 2 })] });
  const d = designFrom(p, finder(p), new Set(['t', 'u', 'logo', 'ding']), 4)!;
  assert.equal(checkProject(d, find), null);
  assert.deepEqual(cleanProject(d), d);
  assert.deepEqual([d.titles[0].start, d.titles[0].end, d.titles[1].start, d.overlays![0].start, d.audio[0].start], [0, 3, 0.5, 0, 0.2]);
  assert.deepEqual([d.titles[0].lane, d.titles[1].lane, d.overlays![0].lane, d.audio[0].lane], [1, 2, 3, 1]);
  assert.equal(d.clips.length, 0);
  assert.ok(d.titles[0].group && d.titles[0].group === d.overlays![0].group, 'its pictures stay together');
  assert.equal(p.titles[0].group, undefined);
  assert.equal(designFrom(p, finder(p), new Set(), 0), null);
});

test('it lands in another project, as often as wanted', () => {
  const p = project({ titles: [title('t', 3, 6), title('u', 3.5, 6, { lane: 2 })] });
  const d = designFrom(p, finder(p), new Set(['t', 'u']), 4)!;
  const other = project({ width: 1080, height: 1920, fps: 25, clips: [clip('c', 'v', 0, 10)] });
  const first = placeDesign(other, d, find, { time: 2 }, MAGNET);
  const second = placeDesign(first.project, d, find, { time: 6 }, MAGNET);
  const q = second.project;
  assert.equal(q.titles.length, 4);
  assert.equal(new Set(q.titles.map((t) => t.id)).size, 4);
  assert.equal(new Set(q.titles.map((t) => t.group)).size, 2, 'every copy is a group of its own');
  near(q.titles[0].size, 0.1 * designScale(TALL));
  for (const t of q.titles) for (const time of [t.start, t.end]) near(time * 25, Math.round(time * 25), 1e-3);
  assert.equal(checkProject(q, find), null);
  // Onto a certain track, and with its middle at a certain place.
  const placed = placeDesign(other, d, find, { time: 0, lane: 1, at: { x: 0.25, y: 0.1 } }, MAGNET).project;
  for (const t of placed.titles) near((t.x + t.y) / 2, (0.25 + 0.1) / 2, 0.02);
});

test('a whole opener goes into the main track', () => {
  const p = project({ clips: [clip('a', 'v', 0, 2), clip('b', 'v', 2, 3), clip('c', 'v', 5, 5)], titles: [title('t', 1, 4)], audio: [clip('m', 's', 0, 5, { lane: 1, audio: { role: 'music' } })] });
  const d = designFrom(p, finder(p), new Set(['a', 'b', 't', 'm']), 0)!;
  assert.equal(d.titles[0].group, undefined);
  const other = project({ clips: [clip('x', 'v', 0, 6)], titles: [title('later', 3, 5)] });
  const { project: q, ids } = placeDesign(other, d, find, { time: 0 }, MAGNET);
  assert.deepEqual(q.clips.map((c) => [c.mediaId, c.start]), [['v', 0], ['v', 2], ['v', 5]]);
  assert.equal(q.titles.find((t) => t.id === 'later')!.start, 8, 'what was there makes room');
  assert.equal(ids.length, 4);
  assert.equal(q.titles.find((t) => t.text === 't')!.start, 1);
});

const face: Thing = { id: 'face', mediaId: 'v', path: [0, 0.3, 0.4, 0.2, 0, 300, 0.7, 0.4, 0.2, 0], marks: [0], ratio: 1 };

test('what followed something keeps the place it had', () => {
  const p = project({ clips: [clip('c', 'v', 0, 10)], things: [face], titles: [title('t', 0, 8, { x: 0.3, y: 0.2, follow: { thing: 'face', at: [0.3, 0.4, 0.2, 0] } })] });
  const d = designFrom(p, finder(p), new Set(['t']), 5)!;
  assert.equal(d.titles[0].follow, undefined);
  assert.equal(d.things, undefined);
  near(d.titles[0].x, 0.5, 0.01);
  // Together with its clip it goes on following.
  const both = designFrom(p, finder(p), new Set(['t', 'c']), 5)!;
  assert.equal(both.titles[0].follow!.thing, 'face');
  assert.equal(both.things!.length, 1);
  const placed = placeDesign(project(), both, find, { time: 0 }, MAGNET).project;
  assert.equal(placed.things![0].id, 'face');
});

// ---- looks and captions ------------------------------------------------------------------------------------

const lut: CubeLut = { id: 'l1', name: 'Mine', size: 2, data: Buffer.alloc(24).toString('base64') };

test('a look has the colours of a moment, and its table', () => {
  const p = project({
    luts: [lut, { ...lut, id: 'l2' }],
    clips: [clip('c', 'v', 0, 10, {
      color: { contrast: 0.2 }, look: { id: 'l1', amount: 0.8 }, keys: { 'color:exposure': [{ t: 0, v: 0 }, { t: 10, v: 1 }], x: [{ t: 0, v: 0.5 }] },
      effects: [{ id: 'grain', type: 'grain', p: { amount: 0.4 } }, { id: 'hide', type: 'pixelate', p: { size: 0.1 }, area: { shape: 'ellipse', x: 0.5, y: 0.5, w: 0.1, h: 0.1 }, follow: { thing: 'face', at: [0.5, 0.5, 0.1, 0] } }],
    })],
  });
  const body = lookFrom(p, p.clips[0], 5)!;
  assert.equal(checkProject(body, find), null);
  const made = body.adjustments![0];
  assert.deepEqual(made.color, { contrast: 0.2, exposure: 0.5 });
  assert.deepEqual(made.effects!.map((f) => f.type), ['grain'], 'a hidden face does not belong to the look');
  assert.deepEqual(body.luts!.map((l) => l.id), ['l1']);
  const still = { ...p.clips[0], color: made.color, keys: undefined };
  assert.ok(hasLook(still, kept(body, 'look')), 'the clip it comes from has this look');
  assert.equal(lookFrom(p, clip('x', 'v', 0, 1), 0), null);
});

test('looks can be changed and taken away without losing other effects', () => {
  const look = (id: string, type: string): Saved => ({ id, kind: 'look', name: id, createdAt: 0, project: { ...project(), luts: [lut], adjustments: [{ id: 'look', lane: 1, start: 0, end: 4, color: { exposure: 0.1 }, look: { id: 'l1', amount: 1 }, effects: [{ id: 'e', type, p: { amount: 0.5 } }] }] } });
  const [one, two] = [look('one', 'grain'), look('two', 'vignette')];
  const p = project({ clips: [clip('c', 'v', 0, 10, { effects: [{ id: 'own', type: 'pixelate', p: {} }], keys: { 'color:hue': [{ t: 0, v: 1 }], x: [{ t: 0, v: 0.4 }] } })] });
  const a = withLook(p, one, new Set(['c']));
  assert.deepEqual(a.clips[0].effects!.map((f) => f.type), ['pixelate', 'grain']);
  assert.deepEqual(Object.keys(a.clips[0].keys!), ['x']);
  assert.ok(hasLook(a.clips[0], one) && !hasLook(a.clips[0], two));
  assert.deepEqual(a.luts!.map((l) => l.id), ['l1']);
  const b = withLook(a, two, new Set(['c']));
  assert.deepEqual(b.clips[0].effects!.map((f) => f.type), ['pixelate', 'vignette']);
  assert.equal(b.luts!.length, 1);
  const none = withLook(b, null, new Set(['c'])).clips[0];
  assert.deepEqual([none.color, none.look, none.effects!.map((f) => f.type)], [undefined, undefined, ['pixelate']]);
});

test('a style for captions fits the format of the project', () => {
  const p = project({ captions: { cues: [{ id: 'q', start: 0, end: 1, text: 'Hi' }], style: { x: 0.5, y: 0.86, size: 0.06, color: '#ffe14d', font: 'Bangers' } } });
  const body = captionsFrom(p)!;
  assert.equal(checkProject(body, find), null);
  assert.deepEqual(body.captions!.cues, []);
  const style = captionStyle(project(TALL), kept(body, 'caption').project, find);
  near(style.size, 0.06 * designScale(TALL));
  assert.deepEqual([style.y, style.font, style.color], [0.72, 'Bangers', '#ffe14d']);
  assert.equal(captionsFrom(project()), null);
});
