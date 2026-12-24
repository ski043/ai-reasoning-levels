// The library without its panels: what a drop does, automatic transitions, changes to captions, speech on the timeline, search.
import { createCanvas } from '@napi-rs/canvas';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { SFX, timeTranscript } from '../src/shared/audio';
import { EFFECTS, LOOKS, TITLE_PRESETS, TRANSITIONS } from '../src/shared/render';
import type { AudioItem, Clip, Project } from '../src/shared/types';
import { pattern, countMatches, readingSpeed, replaceAll, setTimes, TOO_FAST } from '../src/client/library/captions/edit';
import { speechOn, speechSources } from '../src/client/library/captions/speech';
import { search } from '../src/client/library/common/search';
import { ALL_EMOJI } from '../src/client/library/catalogue/emoji';
import { LAYERS, SHAPE_CHOICES } from '../src/client/library/catalogue/layers';
import { ownStyles, saveOwnStyle } from '../src/client/library/catalogue/title-styles';
import { applyDrop, describeDrag, type LibraryDrag } from '../src/client/library/drag';
import { transitionSeconds } from '../src/client/library/add';
import { arrange, NO_FILTER } from '../src/client/library/media/list';
import { from, pcmOf, wavOf } from '../src/client/library/record/wav';
import { isJumpCut, planTransitions, type AutoOptions } from '../src/client/library/transitions/auto';
import * as ops from '../src/client/edit/ops';
import { player } from '../src/client/engine/player';
import * as s from '../src/client/state/store';
import { emptyProject, mediaItem } from './state-fake';

vi.mock('../src/client/engine/player', () => {
  const state = { frame: 0, playing: false, rate: 1, loop: false, muted: false };
  return { player: { state, subscribe: () => () => {}, set() {}, seek: (frame: number) => { state.frame = frame; }, play() {}, pause() {} } };
});
/** 100 buckets a second of peak and mean level: speech in the first two of every three seconds. */
vi.mock('../src/client/library/common/peaks', () => ({
  peaksOf: async (id: string) => Uint8Array.from({ length: 30 * 200 }, (_, i) => { const t = (i >> 1) / 100; return id === 'silent' ? 0 : t % 3 < 2 ? 140 : 2; }),
  useBars: () => null,
}));

const clip = (id: string, mediaId: string, start: number, from: number, to: number, o: Partial<Clip> = {}): Clip => ({ id, mediaId, start, in: from, out: to, volume: 1, fadeIn: 0, fadeOut: 0, ...o });
const caption = (id: string, text: string, start: number, end: number) => ({ id, text, start, end, x: 0.5, y: 0.87, size: 0.055, color: '#ffffff', caption: true, track: 3 });
const files = [mediaItem('A'), mediaItem('B'), mediaItem('S', { type: 'audio', name: 'Song.mp3', duration: 60, fps: null, width: null, height: null }), mediaItem('P', { type: 'image', name: 'Photo.jpg', duration: null, fps: null, hasAudio: false })];
const load = (o: Partial<Project> = {}) => {
  s.resetEditor();
  s.setMedia(files);
  s.loadProject(emptyProject({ clips: [clip('a', 'A', 0, 0, 5), clip('b', 'B', 5, 0, 5), clip('c', 'A', 10, 0, 5)], ...o }));
  player.seek(0);
};
const project = () => s.getProject()!;
const steps = () => s.useEditor.getState().historyIndex;
beforeEach(() => { vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => {}, removeItem: () => {} }); load(); });

describe('drops', () => {
  const kinds: [LibraryDrag, string, (p: Project) => unknown][] = [
    [{ type: 'media', ids: ['A'], parts: { A: { in: 2, out: 4 } } }, 'clip', (p) => p.clips.at(-1)!.out - p.clips.at(-1)!.in === 2 && p.clips.length === 4],
    [{ type: 'media', ids: ['S'] }, 'sound', (p) => p.audio.length === 1],
    [{ type: 'title', preset: TITLE_PRESETS[0].id }, 'upper', (p) => p.titles.length === 1],
    [{ type: 'title', preset: `emoji:${ALL_EMOJI[0].char}` }, 'upper', (p) => p.titles[0].text === ALL_EMOJI[0].char && p.titles[0].size > 0.15],
    [{ type: 'shape', shape: 'arrow-left' }, 'upper', (p) => p.overlays![0].shape!.type === 'arrow'],
    [{ type: 'layer', id: 'adjust' }, 'upper', (p) => p.overlays![0].kind === 'adjust'],
    [{ type: 'layer', id: 'pixelate' }, 'upper', (p) => p.overlays![0].blur!.style === 'pixelate'],
    [{ type: 'effect', id: EFFECTS[0].id }, 'style', (p) => p.clips[0].effects![0].type === EFFECTS[0].id],
    [{ type: 'look', id: LOOKS[0].id }, 'style', (p) => p.clips[0].look!.id === LOOKS[0].id],
    [{ type: 'transition', id: 'dissolve' }, 'cut', (p) => p.clips.filter((c) => c.transition).length === 1],
  ];
  it('does each of them in one undo step, and says before what it is', async () => {
    for (const [drag, lane, done] of kinds) {
      load();
      expect(describeDrag(drag)!.lane, JSON.stringify(drag)).toBe(lane);
      expect(await applyDrop(drag), JSON.stringify(drag)).toBe(true);
      expect(done(project()), JSON.stringify(drag)).toBe(true);
      expect(steps()).toBe(1);
      s.undo();
      expect([project().clips.length, project().titles.length, project().overlays?.length ?? 0, project().audio.length]).toEqual([3, 0, 0, 0]);
    }
  });
  it('goes where it is told: a time and track, an item, a cut', async () => {
    await applyDrop({ type: 'title', preset: TITLE_PRESETS[1].id }, { time: 6, track: 'v4', x: 0.2, y: 0.3 });
    expect(project().titles[0]).toMatchObject({ start: 6, track: 4 });
    await applyDrop({ type: 'look', id: LOOKS[1].id }, { itemId: 'c' });
    expect(project().clips.map((c) => c.look?.id)).toEqual([undefined, undefined, LOOKS[1].id]);
    await applyDrop({ type: 'transition', id: 'wipe' }, { transitionOf: 'c' });
    expect(project().clips.map((c) => c.transition?.type)).toEqual([undefined, undefined, 'wipe']);
    // A style on a title changes how it looks, not what it says.
    s.commit('Text', (p) => ops.setProps(p, [p.titles[0].id], { text: 'My words' }));
    await applyDrop({ type: 'title', preset: TITLE_PRESETS[5].id }, { itemId: project().titles[0].id });
    expect([project().titles.length, project().titles[0].text]).toEqual([1, 'My words']);
  });
  it('knows nothing about things that do not exist', () => {
    for (const d of [{ type: 'media', ids: ['gone'] }, { type: 'title', preset: 'own:gone' }, { type: 'look', id: 'lut:gone' }, { type: 'sfx', id: 'gone' }] as LibraryDrag[]) expect(describeDrag(d)).toBeNull();
  });
  it('uses the look of a title again, also in a video of another shape', async () => {
    // Text is measured on a canvas there.
    vi.stubGlobal('document', { createElement: () => createCanvas(4, 4) });
    await applyDrop({ type: 'title', preset: TITLE_PRESETS[0].id });
    s.commit('Style', (p) => ops.setProps(p, [p.titles[0].id], { color: '#ff0000', size: 0.2, text: 'Episode one' }));
    const own = saveOwnStyle(project().titles[0], project(), 'Mine');
    expect(ownStyles.get()).toHaveLength(1);
    load({ width: 1080, height: 1920 });
    await applyDrop({ type: 'title', preset: `own:${own.id}` });
    expect(project().titles[0]).toMatchObject({ color: '#ff0000' });
    // Sizes are parts of the height; the same words have to fit into a tall picture too.
    expect(project().titles[0].size).toBeLessThan(0.2);
    ownStyles.set([]);
    vi.stubGlobal('document', undefined);
  });
});

describe('automatic transitions', () => {
  const plan = (o: Partial<AutoOptions> = {}) => planTransitions(project(), { mood: 'calm', favourites: [], keepJumpCuts: true, replace: false, ...o });
  it('leaves jump cuts alone and what is there already', () => {
    load({ clips: [clip('a', 'A', 0, 0, 5), clip('b', 'A', 5, 6, 10), clip('c', 'B', 9, 0, 5), clip('d', 'A', 14, 0, 5, { transition: { type: 'wipe', duration: 0.5 } })] });
    expect([...plan().keys()]).toEqual(['c']);
    expect([...plan({ keepJumpCuts: false }).keys()]).toEqual(['b', 'c']);
    expect([...plan({ replace: true }).keys()]).toEqual(['c', 'd']);
    expect(isJumpCut(clip('x', 'A', 0, 0, 5), clip('y', 'A', 5, 1, 4))).toBe(false);
  });
  it('stays calm: dissolves, and something stronger at every fifth cut', () => {
    load({ clips: Array.from({ length: 11 }, (_, i) => clip(`c${i}`, i % 2 ? 'A' : 'B', i * 5, 0, 5)) });
    expect([...plan().values()].map((t) => t.type)).toEqual(['dissolve', 'dissolve', 'dissolve', 'dissolve', 'luma', 'dissolve', 'dissolve', 'dissolve', 'dissolve', 'dip-black']);
    expect(new Set([...plan({ mood: 'lively' }).values()].map((t) => t.type)).size).toBeGreaterThan(3);
  });
  it('takes the favourites in turn and leaves short clips something to show', () => {
    load({ clips: [clip('a', 'A', 0, 0, 5), clip('b', 'B', 5, 0, 1), clip('c', 'A', 6, 0, 5)] });
    const got = plan({ mood: 'favourites', favourites: ['wipe', 'push'] });
    expect([...got.values()].map((t) => t.type)).toEqual(['wipe', 'push']);
    expect(Math.max(...[...got.values()].map((t) => t.duration))).toBeLessThanOrEqual(0.4);
    transitionSeconds.set(0.2);
    expect(plan().get('b')!.duration).toBe(0.2);
    transitionSeconds.set(null);
  });
});

describe('captions', () => {
  const captions = [caption('k1', 'We left before sunrise and the fog was already here', 0, 4), caption('k2', 'the fog. The fog!', 4, 6), caption('k3', 'fogbound', 8, 9)];
  const texts = (p: Project) => ops.captionsOf(p).map((c) => c.text);
  beforeEach(() => load({ titles: captions }));

  it('finds and replaces, whole words and capitals if wanted, and signs mean themselves', () => {
    const find = (text: string, o = {}) => ({ text, matchCase: false, wholeWords: false, ...o });
    expect([countMatches(captions as never, find('fog')), countMatches(captions as never, find('fog', { wholeWords: true })), countMatches(captions as never, find('The fog', { matchCase: true }))]).toEqual([4, 3, 1]);
    expect(pattern(find('fog.'))!.test('fogs')).toBe(false);
    expect(texts(replaceAll(project(), s.editCtx(), find('fog', { wholeWords: true }), '$& mist'))).toEqual(['We left before sunrise and the $& mist was already here', 'the $& mist. The $& mist!', 'fogbound']);
    expect(texts(replaceAll(project(), s.editCtx(), find('fogbound'), ''))).toHaveLength(2);
  });
  it('lets neighbours give way when a time is changed', () => {
    const times = (p: Project) => ops.captionsOf(p).map((c) => [c.start, c.end]);
    expect(times(setTimes(project(), 'k2', 3, 8.5))).toEqual([[0, 3], [3, 8.5], [8.5, 9]]);
    // Even far too much leaves the others a frame.
    const [first, , last] = times(setTimes(project(), 'k2', -5, 99));
    expect(first[1] - first[0]).toBeCloseTo(1 / 30);
    expect(last[1] - last[0]).toBeCloseTo(1 / 30);
  });
  it('warns about captions nobody can read in time', () => {
    expect(readingSpeed({ text: 'A sentence with many many words', start: 0, end: 1 })).toBeGreaterThan(TOO_FAST);
    expect(readingSpeed({ text: 'Short', start: 0, end: 1 })).toBeLessThan(TOO_FAST);
  });
});

describe('speech on the timeline', () => {
  const round = (r: { start: number; end: number }[]) => r.map((x) => `${x.start.toFixed(1)}-${x.end.toFixed(1)}`).join(' ');
  it('follows cuts and speed', async () => {
    // Seconds 2 to 3 are silent. The clip starts at 1 and runs twice as fast.
    load({ clips: [clip('a', 'A', 0, 1, 5), clip('b', 'A', 4, 0, 8, { speed: 2 })] });
    const found = await speechOn(project(), ['main'], s.getMedia);
    expect(round(found)).toBe('0.0-1.0 2.0-5.0 5.5-6.5 7.0-8.0');
    expect(round(await speechOn(project(), ['main'], s.getMedia, { start: 0.5, end: 2.5 }))).toBe('0.5-1.0 2.0-2.5');
    // From normal to three times the speed: later speech comes sooner and is shorter.
    load({ clips: [clip('a', 'A', 0, 0, 9, { speedCurve: [{ at: 0, v: 1 }, { at: 1, v: 3 }] })] });
    const [first, , third] = await speechOn(project(), ['main'], s.getMedia), end = ops.allItems(project())[0].end;
    expect([first.start < 0.1, first.end > 1.5 && first.end < 2, third.end < end, third.end - third.start < 1]).toEqual([true, true, true, true]);
    load({ clips: [clip('a', 'A', 0, 1, 5), clip('b', 'A', 4, 0, 8, { speed: 2 })] });
    // Every word of a script lies inside it.
    for (const cue of timeTranscript('One two three. Four five six. Seven eight.', found, { maxChars: 20, maxLines: 1 })) expect(found.some((r) => cue.start >= r.start - 0.05 && cue.start < r.end)).toBe(true);
  });
  it('guesses where somebody speaks and leaves out what is muted', () => {
    const sound = (id: string, mediaId: string, track: number, o: Partial<AudioItem> = {}): AudioItem => ({ ...clip(id, mediaId, 0, 0, 5), track, ...o });
    s.setMedia([...files, mediaItem('V', { type: 'audio', name: 'Voice-over 1.wav' })]);
    load({ audio: [sound('s', 'S', 1)] });
    expect(speechSources(project(), s.getMedia).map((x) => [x.track, x.likely])).toEqual([['main', true], ['a1', false]]);
    load({ clips: [], audio: [sound('s', 'S', 1)] });
    expect(speechSources(project(), s.getMedia).map((x) => [x.track, x.likely])).toEqual([['a1', true]]);
    load({ clips: [], audio: [sound('s', 'S', 1, { muted: true } as Partial<AudioItem>)] });
    expect(speechSources(project(), s.getMedia)).toEqual([]);
    // Named as on the timeline, which counts the tracks that are there.
    load({ overlays: [{ ...clip('o', 'A', 0, 0, 3), kind: 'media', track: 2 }], audio: [sound('s', 'S', 3), sound('v', 'S', 5)], tracks: { a5: { name: 'Me' } } });
    expect(speechSources(project(), s.getMedia).map((x) => x.label)).toEqual(['Main', 'Sound 1', 'Me', 'Layer 1']);
  });
});

describe('finding things', () => {
  it('finds files by name, kind, shape and format, forgives a typo, and sorts names with numbers', () => {
    const list = [mediaItem('1', { name: 'IMG_10.mov', hdr: true }), mediaItem('2', { name: 'IMG_9.mov', width: 1080, height: 1920, fps: 59.94 }), mediaItem('3', { name: 'Harbour drone.mp4', width: 3840, height: 2160 })];
    const ids = (query: string) => arrange(list, { ...NO_FILTER, query }, { by: 'date', down: false }, new Set()).map((m) => m.id).join('');
    expect([ids('hdr'), ids('vertical'), ids('60fps'), ids('4k'), ids('harbor'), ids('drone har'), ids('zzz')]).toEqual(['1', '2', '2', '3', '3', '3', '']);
    expect(arrange(list, NO_FILTER, { by: 'name', down: false }, new Set()).map((m) => m.id)).toEqual(['3', '2', '1']);
    expect(arrange(list, { ...NO_FILTER, unused: true }, { by: 'date', down: true }, new Set(['2'])).map((m) => m.id)).toEqual(['3', '1']);
  });
  it('has no id twice in any catalogue', () => {
    for (const list of [SHAPE_CHOICES, LAYERS, SFX, TRANSITIONS, EFFECTS, LOOKS, TITLE_PRESETS] as { id: string }[][]) expect(new Set(list.map((x) => x.id)).size).toBe(list.length);
    expect(ALL_EMOJI.length).toBeGreaterThan(300);
    expect(new Set(ALL_EMOJI.map((e) => e.char)).size).toBe(ALL_EMOJI.length);
  });
  it('puts better matches first and needs every word', () => {
    const find = (q: string) => search(ALL_EMOJI, q, (e) => ({ name: e.name, words: e.words })).map((e) => e.char);
    expect(find('fire')[0]).toBe('🔥');
    expect(find('fire qqqq')).toEqual([]);
  });
});

it('writes a recording as a WAV file, without what was heard before the video ran', async () => {
  const wav = new DataView(await wavOf([pcmOf(new Float32Array([0, 1, -1, 2]))], 48000).arrayBuffer());
  expect([wav.byteLength, wav.getUint32(24, true), wav.getUint32(40, true)]).toEqual([52, 48000, 8]);
  expect([wav.getInt16(44, true), wav.getInt16(46, true), wav.getInt16(48, true), wav.getInt16(50, true)]).toEqual([0, 32767, -32767, 32767]);
  const parts = [Int16Array.of(1, 2, 3), Int16Array.of(4, 5), Int16Array.of(6)], left = (skip: number) => from(parts, skip).flatMap((x) => [...x]);
  expect([left(0), left(2), left(3), left(4), left(9)]).toEqual([[1, 2, 3, 4, 5, 6], [3, 4, 5, 6], [4, 5, 6], [5, 6], []]);
});
