// The parts of the inspector that decide something, without a page.
import { describe, expect, it, vi } from 'vitest';
import { colorTable, sampleTable } from '@shared/render';
import { itemEnd } from '@shared/timing';
import type { AudioItem, Clip, MediaItem, Overlay, Project, Title } from '@shared/types';

import type { Point } from '../src/client/inspector/model/tone-curve';

// Tiles and the player need a browser; nothing here draws.
vi.mock('../src/client/engine', () => ({ drawStill: async () => {} }));
vi.mock('../src/client/engine/player', () => ({ player: { state: { frame: 0, playing: false }, subscribe: () => () => {}, seek() {}, pause() {} } }));

const { problemsOf } = await import('../src/client/edit/check');
const { findItem } = await import('../src/client/edit/ops');
const { autoFrom } = await import('../src/client/inspector/model/auto-color');
const { factsOf } = await import('../src/client/inspector/model/facts');
const { dominantScreen } = await import('../src/client/inspector/model/screen-color');
const { applyLens, field, inside, MIXED, prop, sharedValue } = await import('../src/client/inspector/model/shared');
const { matchColor } = await import('../src/client/inspector/model/match-color');
const { otherShots } = await import('../src/client/inspector/model/shots');
const { colourPlace, histogram, vectorscope, waveform } = await import('../src/client/inspector/model/scopes');
const { addPoint, curveLens, movePoint, removePoint, STRAIGHT } = await import('../src/client/inspector/model/tone-curve');
const { neutralise } = await import('../src/client/inspector/model/white-balance');
const { tabsFor } = await import('../src/client/inspector/sections');
const { lightOf, tintOf, wheelValue } = await import('../src/client/inspector/sections/Wheel');
const { presetOf, SOUND_PRESETS } = await import('../src/client/inspector/sound/presets');
const { applyDuck, DUCK, isStale, removeDuck, scaleVolume, sourcesOf } = await import('../src/client/inspector/sound/speech');
const { endWithVideo, videoEnd } = await import('../src/client/inspector/sound/video-end');

const base = { size: 1, createdAt: '', loudness: null, peak: null, codec: 'h264', hdr: false, alpha: false, derived: { audio: 'ready', video: 'ready', progress: 1 } } as const;
const media: Record<string, MediaItem> = Object.fromEntries(([
  { ...base, id: 'A', name: 'talk.mp4', type: 'video', duration: 40, width: 1920, height: 1080, hasAudio: true, fps: 30, previewFps: 30 },
  { ...base, id: 'P', name: 'p.jpg', type: 'image', duration: null, width: 800, height: 600, hasAudio: false, fps: null, previewFps: null },
  { ...base, id: 'M', name: 'music.mp3', type: 'audio', duration: 10, width: null, height: null, hasAudio: true, fps: null, previewFps: null },
] as MediaItem[]).map((m) => [m.id, m]));
const ctx = { media: (id: string) => media[id], magnet: true };
const clip = (id: string, start: number, len: number, o: Partial<Clip> = {}): Clip => ({ id, mediaId: 'A', start, in: 2, out: 2 + len, volume: 1, fadeIn: 0, fadeOut: 0, ...o });
const sound = (id: string, start: number, len: number, o: Partial<AudioItem> = {}): AudioItem => ({ id, mediaId: 'M', start, in: 0, out: len, volume: 1, fadeIn: 0, fadeOut: 0, track: 1, ...o });
const project = (o: Partial<Project> = {}): Project => ({ id: 'p', version: 1, name: 'n', width: 1920, height: 1080, fps: 30, clips: [clip('c', 0, 25)], audio: [], titles: [], ...o });
const get = <T = AudioItem>(p: Project, id: string) => findItem(p, id)!.item as T;
const valid = (p: Project) => { expect(problemsOf(p, ctx.media)).toEqual([]); return p; };

describe('one value of several items', () => {
  const p = project({ clips: [clip('a', 0, 5, { radius: 0.1, color: { exposure: 10 } }), clip('b', 5, 5)] }), radius = prop('radius', 0), exposure = field('color', 'exposure', 0);
  it('is mixed when they differ, and a change makes it the same for all', () => {
    expect(sharedValue(p, ['a', 'b'], radius.get)).toBe(MIXED);
    expect(sharedValue(p, ['a'], radius.get)).toBe(0.1);
    expect(sharedValue(applyLens(p, ['a', 'b'], radius, 0.3), ['a', 'b'], radius.get)).toBe(0.3);
  });
  it('leaves nothing behind when it goes back to the default', () => {
    const q = applyLens(applyLens(p, ['a', 'b'], radius, 0), ['a', 'b'], exposure, 0);
    expect(q.clips.map((c) => [c.radius, c.color])).toEqual([[undefined, undefined], [undefined, undefined]]);
  });
  it('fills in the rest of a value that has to be complete', () => {
    const width = inside('border', { width: 0.01, color: '#ffffff' }, 'width');
    expect(applyLens(p, ['b'], width, 0.05).clips[1].border).toEqual({ width: 0.05, color: '#ffffff' });
  });
});

describe('which settings belong to what', () => {
  const item = (kind: 'clip' | 'overlay' | 'title' | 'audio', it: object) => factsOf({ kind, item: it, id: 'x', track: '', start: 0, end: 1 } as never, media);
  const video = item('clip', clip('c', 0, 5)), photo = item('clip', clip('c', 0, 5, { mediaId: 'P' })), music = item('audio', sound('m', 0, 5)), title = item('title', { id: 't', text: 'x', start: 0, end: 1 } as Title);
  const layer = item('overlay', { ...clip('l', 0, 5), mediaId: undefined, kind: 'adjust', track: 1 } as Overlay);
  const hidden = item('overlay', { ...clip('h', 0, 5), mediaId: undefined, kind: 'blur', blur: { type: 'blur', shape: 'rect', w: 0.2, h: 0.2, amount: 0.5 }, track: 1 } as unknown as Overlay);
  const names = (...list: Parameters<typeof tabsFor>[0]) => tabsFor(list).map((t) => t.label);
  it('shows only what makes sense', () => {
    expect(names(video)).toEqual(['Picture', 'Colour', 'Effects', 'Motion', 'Sound']);
    expect(names(photo)).toEqual(['Picture', 'Colour', 'Effects', 'Motion']);
    expect(names(music)).toEqual(['Sound', 'Timing']);
    expect(names(title)).toEqual(['Text', 'Style', 'Place', 'Motion']);
    expect(names(layer)).toEqual(['Layer', 'Colour', 'Effects', 'Motion']);
  });
  it('offers no entrance for a hidden area, which would show what it hides', () => {
    const motion = (f: Parameters<typeof tabsFor>[0][number]) => tabsFor([f]).find((t) => t.id === 'motion')!.sections.map((x) => x.id);
    expect(motion(photo)).toContain('animation');
    expect(motion(hidden)).toEqual(['timing', 'plain-fades', 'keyframes']);
  });
  it('shows what several things have in common', () => {
    expect(names(photo, photo)).toEqual(['Picture', 'Colour', 'Effects', 'Motion']);
    expect(names(video, video)).toEqual(['Picture', 'Colour', 'Effects', 'Motion', 'Sound']);
  });
  it('offers what fits only some of them, and says how many those are', () => {
    const list = tabsFor([video, title, music]), tab = (id: string) => list.find((t) => t.id === id)!;
    expect(list.map((t) => [t.label, t.note])).toEqual([['Place', 'Changes the 2 in the picture.'], ['Motion', undefined], ['Sound', 'Changes the 2 with sound.']]);
    expect(tab('picture').sections.map((x) => [x.id, x.only])).toEqual([['place', [0, 1]]]);
    expect(tab('sound').sections.every((x) => String(x.only) === '0,2')).toBe(true);
    expect(tab('motion').sections.map((x) => x.id)).toEqual(['timing', 'plain-fades']);
  });
  it('shows a sticker without the settings that do nothing to an emoji', () => {
    const sticker = item('title', { id: 's', text: '\u{1F601}', start: 0, end: 1 } as Title), family = item('title', { id: 's', text: '\u{1F468}\u200d\u{1F469}\u200d\u{1F467}', start: 0, end: 1 } as Title);
    for (const x of [sticker, family]) expect(names(x)).toEqual(['Place', 'Motion']);
    expect(names(item('title', { id: 's', text: '\u{1F601} yes', start: 0, end: 1 } as Title))).toEqual(['Text', 'Style', 'Place', 'Motion']);
    expect(names(item('title', { id: 's', text: '3', start: 0, end: 1 } as Title))).toEqual(['Text', 'Style', 'Place', 'Motion']);
  });
});

describe('colour', () => {
  it('wheel: the puck and the slider do not disturb each other', () => {
    const c = wheelValue({ x: 0.3, y: -0.2 }, 0.1);
    expect(lightOf(c)).toBeCloseTo(0.1, 2);
    expect(tintOf(c).x).toBeCloseTo(0.3, 2);
    expect(tintOf(c).y).toBeCloseTo(-0.2, 2);
    expect(wheelValue({ x: 0, y: -1 }, 0)).toEqual([1, -0.5, -0.5]);
  });
  it.each(['#d8c8a8', '#9fb0c8', '#c0c8b4'])('white balance: %s becomes grey in the picture', (hex) => {
    const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255), table = colorTable({ color: neutralise(hex) }, {})!;
    const out = sampleTable(table, [r, g, b]);
    expect(Math.min(...out)).toBeGreaterThan(0.5);
    expect(Math.max(...out) - Math.min(...out)).toBeLessThan(0.02);
  });
  it('automatic colour lifts a dark, flat picture and leaves a good one nearly alone', () => {
    const picture = (value: (i: number) => number[]) => Array.from({ length: 1600 }, (_, i) => [...value(i), 255]).flat();
    const dark = autoFrom(picture((i) => { const v = 30 + (i % 40); return [v, v, v]; }));
    expect(dark.exposure).toBeGreaterThan(10);
    const good = autoFrom(picture((i) => { const v = Math.round((i / 1600) * 255); return [v, v, v]; }));
    expect(Math.abs(good.exposure ?? 0)).toBeLessThan(12);
    expect(Math.abs(good.temperature ?? 0)).toBeLessThan(3);
  });
  /** A landscape: a sky, hills in several greens, a path and something red, all with a little noise. */
  const scene = (from: number, to: number, seed = 1): [number, number, number][] => Array.from({ length: 1500 }, (_, i) => {
    const x = from + ((i % 50) / 50) * (to - from), y = Math.floor(i / 50) / 30, n = Math.sin(i * 12.9898 * seed) * 0.02;
    const [r, g, b] = y < 0.35 + 0.1 * Math.sin(x * 7) ? [0.55 + 0.3 * y, 0.68 + 0.2 * y, 0.85] : Math.abs(x - 0.45) < 0.05 ? [0.62, 0.55, 0.45] : Math.hypot(x - 0.55, y - 0.7) < 0.12 ? [0.7, 0.2, 0.16] : [0.2 + 0.25 * y, 0.32 + 0.2 * Math.abs(Math.sin(x * 9)), 0.16 + 0.1 * y];
    return [r + n, g + n, b + n];
  });
  const CAMERAS: Record<string, (c: [number, number, number]) => [number, number, number]> = {
    cold: ([r, g, b]) => [r * 0.9, g, Math.min(1, b * 1.14)], 'dark and warm': ([r, g, b]) => [r ** 1.2 * 0.8, g ** 1.25 * 0.74, b ** 1.3 * 0.6],
    'flat and pale': (c) => { const y = 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]; return c.map((v) => 0.12 + 0.75 * (y + (v - y) * 0.7)) as [number, number, number]; },
  };
  const far = (a: number[][], b: number[][]) => a.reduce((sum, c, i) => sum + Math.hypot(...c.map((v, k) => v - b[i][k])), 0) / a.length;
  it.each(Object.keys(CAMERAS))('makes a shot from a %s camera look like the other one, also when they show different parts of the place', (name) => {
    for (const [mine, theirs, most] of [[[0, 1], [0, 1], 0.25], [[0.25, 1], [0, 0.8], 0.5]] as const) {
      const truth = scene(mine[0], mine[1], 2), own = truth.map(CAMERAS[name]), set = matchColor(own, scene(theirs[0], theirs[1])), table = colorTable({ color: set }, {})!;
      expect(far(own.map((c) => sampleTable(table, c)), truth), JSON.stringify(set)).toBeLessThan(far(own, truth) * most);
    }
  });
  it('leaves a shot alone that already matches, and takes its look and its other settings into account', () => {
    const own = scene(0, 1), look = { id: 'golden-400', amount: 1 }, table = colorTable({ look }, {})!, seen = own.map((c) => sampleTable(table, c));
    expect(Object.values(matchColor(own, scene(0, 1, 2))).every((v) => v === undefined || Math.abs(v) <= 2)).toBe(true);
    expect(Object.values(matchColor(own, seen, {}, (c) => sampleTable(table, c))).every((v) => v === undefined || Math.abs(v) <= 2)).toBe(true);
    const darker = colorTable({ color: { highlights: -40 } }, {})!;
    expect(Object.values(matchColor(own, own.map((c) => sampleTable(darker, c)), { highlights: -40 })).every((v) => v === undefined || Math.abs(v) <= 2)).toBe(true);
  });
  it('offers every file once in each of its colours, the nearest first', () => {
    const cool = { temperature: -20 }, p = project({ clips: [clip('a', 0, 5), clip('b', 5, 5, { mediaId: 'P' }), clip('c', 10, 5, { color: cool }), clip('d', 15, 5, { color: cool }), clip('e', 20, 5)] });
    expect(otherShots(p, get<Clip>(p, 'b'), media).map((x) => x.id)).toEqual(['a', 'c']);
    expect(otherShots(p, get<Clip>(p, 'e'), media).map((x) => x.id)).toEqual(['d', 'b']);
  });
  it('finds the wall of a green screen at the edges, and nothing in an ordinary picture', () => {
    const found = dominantScreen((x, y) => (x > 20 && x < 40 && y > 16 ? [200, 150, 120] : [20, 175, 70]), 64);
    expect(found).toMatch(/^#1[0-9a-f]a[0-9a-f]4[0-9a-f]$/);
    expect(dominantScreen((x, y) => [120 + x, 110 + y, 100], 64)).toBeNull();
  });
});

describe('tone curves', () => {
  const rgb = curveLens('rgb'), red = curveLens('r'), p = project({ clips: [clip('c', 0, 5, { color: { exposure: 10 } })] });
  const color = (q: Project) => get<Clip>(q, 'c').color;
  it('writes down only what was changed', () => {
    const bent: Point[] = [[0, 0], [0.5, 0.7], [1, 1]], both = valid(applyLens(applyLens(p, ['c'], rgb, bent), ['c'], red, [[0, 0.1], [1, 1]]));
    expect(color(both)).toEqual({ exposure: 10, curves: { rgb: bent, r: [[0, 0.1], [1, 1]] } });
    expect(color(applyLens(applyLens(both, ['c'], rgb, STRAIGHT), ['c'], red, STRAIGHT))).toEqual({ exposure: 10 });
    expect(rgb.get(get(p, 'c'))).toEqual(STRAIGHT);
  });
  it('keeps the points in order, whatever is dragged where', () => {
    const { points, index } = addPoint(STRAIGHT, 0.5, (x) => x)!;
    expect([points, index]).toEqual([[[0, 0], [0.5, 0.5], [1, 1]], 1]);
    const right = movePoint(points, 1, 3, -2);
    expect(right[1][0]).toBeLessThan(1);
    expect(right[1][1]).toBe(0);
    valid(applyLens(p, ['c'], rgb, right));
    expect(addPoint(points, 0.505, (x) => x)).toBeNull();
    expect(removePoint(points, 1)).toEqual(STRAIGHT);
    expect(removePoint([[0.2, 0.3], [1, 0.8]], 0)).toEqual([[0, 0], [1, 0.8]]);
  });
  it('changes the picture as the line shows', () => {
    const table = colorTable({ color: { curves: { rgb: [[0, 0], [0.5, 0.7], [1, 1]] } } }, {})!;
    expect(sampleTable(table, [0.5, 0.5, 0.5])[0]).toBeCloseTo(0.7, 1);
  });
});

describe('scopes', () => {
  const pixels = (...list: number[][]) => new Uint8ClampedArray(list.flatMap((c) => [...c, 255]));
  it('histogram: counts every colour, and what is lost in black and white', () => {
    const h = histogram(pixels([0, 0, 0], [255, 255, 255], [200, 100, 50], [200, 100, 50]));
    expect([h.r[200], h.g[100], h.b[50], h.black, h.white]).toEqual([2, 2, 2, 0.25, 0.25]);
  });
  it('waveform: left stays left, bright is on top', () => {
    const { counts } = waveform(pixels([255, 0, 0], [0, 0, 255]), 2, 10), at = (x: number, y: number) => [...counts.slice(3 * (y * 2 + x), 3 * (y * 2 + x) + 3)];
    expect([at(0, 0), at(0, 9), at(1, 0), at(1, 9)]).toEqual([[1, 0, 0], [0, 1, 1], [0, 0, 1], [1, 1, 0]]);
  });
  it('vectorscope: grey is in the middle, red above, blue to the right', () => {
    expect(colourPlace(90, 90, 90).map((v) => Math.abs(v) < 1e-9)).toEqual([true, true]);
    expect(colourPlace(255, 0, 0)[1]).toBeCloseTo(1, 2);
    expect(colourPlace(0, 0, 255)[0]).toBeCloseTo(1, 2);
    const { counts, width } = vectorscope(pixels([90, 90, 90]), 11);
    expect(counts.findIndex((v) => v > 0)).toBe(3 * (5 * width + 5));
  });
});

describe('sound', () => {
  it('knows which preset the settings are', () => {
    for (const s of SOUND_PRESETS) expect(presetOf({ ...s.fx })).toBe(s.id);
    expect(presetOf(undefined)).toBe('natural');
    expect(presetOf({ voice: 0, reverb: 0.2 })).toBe('room');
    expect(presetOf({ voice: 0.61 })).toBeNull();
  });
  it('lowers music while people speak, notices when that is out of date, and takes it back', () => {
    const p = project({ audio: [sound('m', 0, 10, { volume: 0.5 })] }), speech = [{ start: 2, end: 4 }];
    const q = applyDuck(p, ['m'], speech, DUCK), m = get(q, 'm'), low = 0.5 * 10 ** (-DUCK.amount / 20);
    expect(m.duck).toEqual(DUCK);
    expect(Math.min(...m.keyframes!.volume!.map((k) => k.v))).toBeCloseTo(low, 2);
    expect(isStale(m, speech)).toBe(false);
    expect(isStale(m, [{ start: 5, end: 6 }])).toBe(true);
    const half = { ...m, ...scaleVolume(m, 0.25) } as AudioItem;
    expect(isStale(half, speech)).toBe(false);
    expect(get(removeDuck(q, ['m']), 'm')).toEqual(get(p, 'm'));
    valid(q);
  });
  it('takes the main track for speech and other sounds for music', () => {
    const p = project({ audio: [sound('m', 0, 10), sound('n', 0, 10, { track: 2 })] });
    expect(sourcesOf(p, media, ['m']).map((s) => [s.key, s.likely])).toEqual([['main', true], ['a2', false]]);
  });
});

describe('ending with the video', () => {
  const end = (p: Project) => valid(endWithVideo(p, ctx, 'm').project);
  it('cuts music that is too long and fades it', () => {
    const p = end(project({ clips: [clip('c', 0, 6)], audio: [sound('m', 0, 10)] }));
    expect(itemEnd(get(p, 'm'))).toBeCloseTo(6);
    expect(get(p, 'm').fadeOut).toBe(2);
  });
  it('repeats music that is too short', () => {
    const p = end(project({ audio: [sound('m', 0, 10, { fadeIn: 1, fadeOut: 1 })] }));
    expect(p.audio.map((a) => [a.start, itemEnd(a), a.fadeIn, a.fadeOut])).toEqual([[0, 10, 1, 0], [10, 20, 0, 0], [20, 25, 0, expect.closeTo(5 / 3)]]);
  });
  it('gets out of the way of other sounds on its track', () => {
    const p = end(project({ audio: [sound('m', 0, 10), sound('n', 14, 5)] }));
    expect(Math.max(...p.audio.filter((a) => a.id !== 'n').map(itemEnd))).toBeCloseTo(25);
    expect([get(p, 'n').start, itemEnd(get(p, 'n'))]).toEqual([14, 19]);
  });
  it('goes by the main track, and by everything else when that is empty', () => {
    expect(videoEnd(project({ titles: [{ id: 't', text: '', start: 20, end: 30 } as Title] }))).toBe(25);
    expect(videoEnd(project({ clips: [], titles: [{ id: 't', text: '', start: 20, end: 30 } as Title] }))).toBe(30);
  });
});
