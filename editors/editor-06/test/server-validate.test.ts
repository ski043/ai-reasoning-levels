// What counts as a valid project. The same function runs behind POST and PUT.
import { describe, expect, it } from 'vitest';
import type { MediaItem, Project } from '@shared/types';
import { BLEND_MODES, MASKS, SHAPES, TITLE_PRESETS } from '@shared/render';
import { checkExportOptions, checkProject } from '@shared/validate';
import { project } from './helpers/api';

const media: Record<string, Pick<MediaItem, 'name' | 'type' | 'duration' | 'hasAudio'>> = {
  v: { name: 'holiday.mp4', type: 'video', duration: 12.48, hasAudio: true },
  silent: { name: 'silent.mp4', type: 'video', duration: 5, hasAudio: false },
  s: { name: 'song.mp3', type: 'audio', duration: 60, hasAudio: true },
  i: { name: 'photo.jpg', type: 'image', duration: null, hasAudio: false },
};
const problem = (p: unknown) => checkProject(p, (id) => media[id])?.message ?? null;
const clip = (x: object) => problem(project({ clips: [{ mediaId: 'v', out: 2, ...x }] }));
const title = (x: object) => problem(project({ titles: [x] }));
const sound = (x: object) => problem(project({ audio: [{ mediaId: 's', out: 2, ...x }] }));
const overlay = (x: object) => problem({ ...project(), overlays: [{ id: 'o1', kind: 'media', track: 1, start: 0, in: 0, out: 1, volume: 1, fadeIn: 0, fadeOut: 0, mediaId: 'v', ...x }] });
const without = (o: object, key: string) => Object.fromEntries(Object.entries(o).filter(([k]) => k !== key));

describe('base fields', () => {
  it('accepts what SPEC.md shows', () => {
    expect(problem(project())).toBeNull();
    expect(problem({
      name: 'My video', width: 1920, height: 1080, fps: 29.97,
      clips: [{ id: 'c1', mediaId: 'v', start: 0, in: 2.5, out: 6, volume: 1, fadeIn: 0, fadeOut: 0.5 }, { id: 'c2', mediaId: 'i', start: 3.5, in: 0, out: 4, volume: 1, fadeIn: 0, fadeOut: 0 }],
      audio: [{ id: 'a1', mediaId: 's', start: 0, in: 0, out: 6, volume: 0.3, fadeIn: 0, fadeOut: 1 }, { id: 'a2', mediaId: 'v', start: 1, in: 0, out: 6, volume: 2, fadeIn: 0, fadeOut: 1 }],
      titles: [{ id: 't1', text: 'Hello', start: 0.5, end: 3, x: 0.5, y: 0.8, size: 0.1, color: '#ffffff' }],
    })).toBeNull();
  });
  it('needs all of them, with the right type', () => {
    for (const p of [null, undefined, 5, 'x', [], [project()]]) expect(problem(p)).toBe('A project must be a JSON object');
    for (const key of ['name', 'width', 'height', 'fps', 'clips', 'audio', 'titles']) {
      expect(problem(without(project(), key)), key).toContain(key);
      for (const v of [null, {}, true, key === 'name' ? 5 : 'x']) expect(problem({ ...project(), [key]: v }), `${key} ${v}`).toContain(key);
    }
    const item = project({ clips: [{ mediaId: 'v', out: 2 }] }).clips[0], text = project({ titles: [{}] }).titles[0];
    for (const key of Object.keys(item)) for (const list of ['clips', 'audio']) expect(problem({ ...project(), [list]: [without(item, key)] }), `${list} ${key}`).toContain(key);
    for (const key of Object.keys(text)) expect(problem({ ...project(), titles: [without(text, key)] }), key).toContain(key);
    for (const list of ['clips', 'audio', 'titles']) for (const v of [null, 5, 'x', []]) expect(problem({ ...project(), [list]: [v] }), `${list} ${v}`).toBeTruthy();
  });
  it('checks size and frame rate', () => {
    for (const [w, ok] of [[16, true], [1080, true], [7680, true], [15, false], [14, false], [1081, false], [7682, false], [100.5, false], [-2, false], [0, false]] as const) {
      expect(problem(project({ width: w })) === null, `${w}`).toBe(ok);
      expect(problem(project({ height: w })) === null, `${w}`).toBe(ok);
    }
    for (const [fps, ok] of [[1, true], [23.976, true], [120, true], [0, false], [0.5, false], [121, false], [Infinity, false], [NaN, false]] as const) expect(problem(project({ fps })) === null, `${fps}`).toBe(ok);
  });
  it('names the item and the file', () => {
    expect(problem(project({ clips: [{ mediaId: 'v', out: 2 }, { mediaId: 'v', start: 2, in: 10, out: 13 }] }))).toBe('Clip 2 uses a part after the end of holiday.mp4, which is 12.48 seconds long');
    expect(clip({ mediaId: 'gone' })).toBe('Clip 1 uses media that does not exist (gone)');
    expect(clip({ mediaId: 's' })).toBe('Clip 1 needs a video or an image, but song.mp3 is a sound');
    expect(sound({ mediaId: 'silent' })).toBe('Sound 1 needs a file with sound, but silent.mp4 has none');
    expect(sound({ mediaId: 'i' })).toContain('photo.jpg has none');
    expect(title({ text: 'Hello  world', end: 0 })).toBe('Title 1 ("Hello world") must end after it starts');
    expect(checkProject(project({ clips: [{ id: 'abc', mediaId: 'v', out: -1 }] }), (id) => media[id])?.itemId).toBe('abc');
  });
  it('checks parts, volumes and fades', () => {
    expect(clip({ out: 12.48 })).toBeNull();
    expect(clip({ out: 12.4899 })).toBeNull();
    expect(clip({ out: 12.5 })).toContain('after the end');
    expect(clip({ in: 2, out: 2 })).toContain('must end after it starts');
    expect(clip({ in: 3, out: 2 })).toContain('must end after it starts');
    expect(clip({ in: -1 })).toContain('in');
    expect(clip({ start: -0.5 })).toContain('start');
    expect(clip({ mediaId: 'i', out: 500 })).toBeNull();
    expect(clip({ mediaId: 'i', in: 1, out: 5 })).toContain('"in" must be 0');
    for (const [volume, ok] of [[0, true], [2, true], [2.01, false], [-0.1, false], ['1', false]] as const) expect(clip({ volume }) === null, `${volume}`).toBe(ok);
    for (const [fadeIn, ok] of [[0, true], [50, true], [-1, false], [null, false]] as const) { expect(clip({ fadeIn }) === null).toBe(ok); expect(sound({ fadeOut: fadeIn }) === null).toBe(ok); }
    expect(clip({ id: '' })).toContain('id');
    expect(clip({ id: 7 })).toContain('id');
    expect(clip({ mediaId: 'i', out: 1e9 })).toBeTruthy();
  });
  it('checks titles', () => {
    for (const color of ['#fff', '#ffcc00', '#FFCC0080']) expect(title({ color }), color).toBeNull();
    for (const color of ['white', '#ff', '#fffff', 'rgb(0,0,0)', '', 5, null]) expect(title({ color }), String(color)).toContain('color');
    for (const [size, ok] of [[0.1, true], [2, true], [0, false], [-1, false], [2.1, false]] as const) expect(title({ size }) === null, `${size}`).toBe(ok);
    for (const [x, ok] of [[-2, true], [3, true], [3.1, false], [NaN, false]] as const) { expect(title({ x }) === null).toBe(ok); expect(title({ y: x }) === null).toBe(ok); }
    expect(title({ text: 'Ein\nzwei 🎬' })).toBeNull();
    expect(title({ text: 5 })).toBe('Title 1: text must be a string');
    expect(title({ start: 2, end: 1 })).toContain('must end after');
  });
  it('does not let clips overlap, in any order, but sounds and titles may', () => {
    const three = (b: number, extra = {}) => problem(project({ clips: [{ mediaId: 'v', start: 5, out: 2 }, { mediaId: 'v', start: b, out: 2, ...extra }] }));
    expect(three(3)).toBeNull();
    expect(three(7)).toBeNull();
    expect(three(3.0009)).toBeNull();
    expect(three(3.01)).toBe('Clip 2 and clip 1 overlap');
    expect(three(6.9)).toBe('Clip 1 and clip 2 overlap');
    expect(three(4, { speed: 2 })).toBeNull();
    expect(three(4.1, { speed: 2 })).toContain('overlap');
    expect(problem(project({ audio: [{ mediaId: 's', out: 5 }, { mediaId: 's', out: 5 }], titles: [{}, {}] }))).toBeNull();
  });
  it('needs different ids in one list', () => {
    expect(problem(project({ clips: [{ id: 'a', mediaId: 'v', out: 1 }, { id: 'a', mediaId: 'v', start: 1, out: 2 }] }))).toContain('same id');
    expect(problem(project({ clips: [{ id: 'a', mediaId: 'v', out: 1 }], audio: [{ id: 'a', mediaId: 's', out: 1 }], titles: [{ id: 'a' }] }))).toBeNull();
  });
});

describe('extension fields', () => {
  it('accepts a project that uses all of them', () => {
    const full: Omit<Project, 'id' | 'version'> = {
      ...project(),
      clips: [{
        id: 'c1', mediaId: 'v', start: 0, in: 0, out: 4, volume: 1, fadeIn: 0, fadeOut: 0, speed: 2, reverse: true, keepPitch: false, muted: false, pan: -0.5,
        x: 0.4, y: 0.6, scale: 1.2, rotation: -45, flipX: true, opacity: 0.5, fit: 'cover', crop: { l: 0.1, t: 0, r: 0.1, b: 0 }, radius: 0.1, border: { width: 0.01, color: '#fff' },
        shadow: { blur: 0.1, x: 0, y: 0.02, color: '#000000', opacity: 0.4 }, blend: 'multiply', mask: { type: 'heart', x: 0.5, y: 0.5, w: 1, h: 1, rotation: 0, feather: 0.2, invert: true },
        color: { exposure: 20, hue: -180, lift: [0, 0.1, -0.1] }, look: { id: 'film', amount: 0.8 }, lut: { id: 'l1', amount: 1 },
        effects: [{ id: 'e1', type: 'glow', enabled: true, params: { amount: 0.4, mode: 'soft' } }], chroma: { color: '#00ff00', similarity: 0.4, smoothness: 0.1, spill: 0.2, edge: 0.3 },
        animIn: { type: 'pop', duration: 0.4 }, animLoop: { type: 'float', duration: 2 }, keyframes: { x: [{ t: 0, v: 0.5, ease: 'easeOut' }, { t: 1, v: 0.7 }], volume: [] },
        transition: { type: 'fade', duration: 0.5, params: { softness: 1 } }, backdrop: { type: 'blur', amount: 0.5 }, name: 'Intro', group: 'g', disabled: false,
        audioFx: { voice: 1, bass: -3, pitch: 2, preset: 'radio' }, beats: [0.5, 1, 1.5], duck: { amount: 12, attack: 0.2, release: 0.6 },
      }],
      overlays: [
        { id: 'o1', kind: 'media', track: 1, mediaId: 'i', start: 0, in: 0, out: 3, volume: 1, fadeIn: 0, fadeOut: 0 },
        { id: 'o2', kind: 'shape', track: 2, start: 0, in: 0, out: 3, volume: 1, fadeIn: 0, fadeOut: 0, shape: { type: 'arrow', w: 0.3, h: 0.1, fill: '#ff0000' } },
        { id: 'o3', kind: 'blur', track: 1, start: 4, in: 0, out: 3, volume: 1, fadeIn: 0, fadeOut: 0, blur: { style: 'pixelate', amount: 0.5, shape: 'rect', w: 0.2, h: 0.2 } },
        { id: 'o4', kind: 'adjust', track: 3, start: 4, in: 0, out: 3, volume: 1, fadeIn: 0, fadeOut: 0 },
      ],
      titles: [{
        id: 't1', text: 'Hi', start: 0, end: 1, x: 0.5, y: 0.5, size: 0.1, color: '#fff', font: 'inter', weight: 800, align: 'left', gradient: { from: '#fff', to: '#000', angle: 90 },
        stroke: { color: '#000', width: 0.1 }, box: { color: '#000', opacity: 0.5, padX: 0.2, padY: 0.1, radius: 0.2, mode: 'line' }, highlight: { mode: 'pop', color: '#ff0' }, caption: true, track: 4,
      }],
      markers: [{ id: 'm1', t: 3, name: 'Drop', chapter: true, color: '#0f0' }],
      tracks: { main: { muted: true }, v1: { hidden: false, volume: 0.5 } }, background: '#101010', master: { volume: 0.9 },
      luts: { l1: { name: 'Teal', size: 2, data: Buffer.alloc(24).toString('base64') } },
    };
    expect(problem(full)).toBeNull();
    // Unknown fields are left alone, even inside known ones.
    expect(problem({ ...full, future: { a: [1] }, clips: [{ ...full.clips[0], sparkle: 9, color: { ...full.clips[0].color, dehaze: 'x' } }] })).toBeNull();
  });
  it('refuses wrong types and ranges', () => {
    const bad: object[] = [
      { speed: 0 }, { speed: '2' }, { speed: -1 }, { reverse: 'yes' }, { opacity: 2 }, { x: null }, { fit: 'zoom' }, { fit: 5 }, { crop: { l: 0.1 } }, { crop: [0, 0, 0, 0] }, { blend: 'nope' }, { blend: 'toString' },
      { mask: { type: 'ellipse' } }, { mask: 'ellipse' }, { color: { exposure: '10' } }, { color: { lift: [1, 2] } }, { color: '#fff' }, { look: 'film' }, { effects: {} }, { effects: [{ id: 'e' }] },
      { effects: [{ id: 'e', type: 'x', params: { a: {} } }] }, { chroma: { color: 'green', similarity: 1, smoothness: 1, spill: 1 } }, { animIn: { type: 'pop' } }, { keyframes: { x: 5 } },
      { keyframes: { x: [{ t: 0 }] } }, { keyframes: { x: [{ t: 0, v: 1, ease: 'wobble' }] } }, { keyframes: [] }, { transition: 'fade' }, { transition: { type: 'fade', duration: -1 } },
      { backdrop: { type: 'blur' } }, { backdrop: { type: 'image' } }, { audioFx: { bass: 40 } }, { beats: [-1] }, { beats: 120 }, { duck: true }, { duck: { amount: 5 } }, { pan: 3 }, { disabled: 1 }, { shadow: {} }, { name: 5 },
    ];
    for (const x of bad) expect(clip(x), JSON.stringify(x)).toMatch(/^Clip 1: /);
    for (const x of [{ kind: 'x' }, { track: 0 }, { track: 1.5 }, { mediaId: 'gone' }, { mediaId: undefined }, { mediaId: 's' }, { out: 99 }, { kind: 'shape', mediaId: undefined }, { kind: 'blur', mediaId: undefined }]) expect(overlay(x), JSON.stringify(x)).toMatch(/^Overlay 1/);
    for (const x of [{ font: 5 }, { align: 'middle' }, { box: true }, { highlight: { mode: 'x', color: '#fff' } }, { track: -1 }]) expect(title(x), JSON.stringify(x)).toMatch(/^Title 1/);
    for (const x of [{ background: 'black' }, { master: 1 }, { master: { volume: 5 } }, { tracks: { main: 1 } }, { tracks: [] }, { markers: [{ id: 'm', t: -1, name: 'x' }] }, { markers: {} }, { overlays: null }, { luts: { a: { name: 'x', size: 2, data: 'AAA' } } }]) expect(problem({ ...project(), ...x }), JSON.stringify(x)).toBeTruthy();
    expect(problem({ ...project({ clips: [{ id: 'same', mediaId: 'v', out: 1 }] }), overlays: [{ id: 'same', kind: 'adjust', track: 1, start: 0, in: 0, out: 1, volume: 1, fadeIn: 0, fadeOut: 0 }] })).toContain('same id as a clip');
  });
});

it('everything the catalogues offer can be saved', () => {
  for (const p of TITLE_PRESETS) expect(title(p.style), p.id).toBeNull();
  for (const s of SHAPES) expect(overlay({ kind: 'shape', mediaId: undefined, shape: s.shape }), s.id).toBeNull();
  for (const m of MASKS) expect(clip({ mask: m.mask }), m.id).toBeNull();
  for (const b of BLEND_MODES) expect(clip({ blend: b.id }), b.id).toBeNull();
});

it('export options', () => {
  for (const ok of [{}, { quality: 'high' }, { height: 720 }, { range: { start: 1, end: 2 } }, { other: 1 }]) expect(checkExportOptions(ok)).toBeNull();
  for (const bad of [null, [], 'x', { quality: 'best' }, { height: '720' }, { height: 5 }, { range: { start: 2, end: 1 } }, { range: {} }, { range: [0, 1] }]) expect(checkExportOptions(bad), JSON.stringify(bad)).toBeTruthy();
});
