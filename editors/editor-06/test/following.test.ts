// "Lower while people speak" keeps following the speech after every edit, within the step that made the edit.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { evalKeyframes } from '@shared/timing';
import { PEAKS_PER_SECOND } from '@shared/segments';
import type { SpokenWord } from '@shared/speech';
import type { AudioItem, Project } from '@shared/types';
import * as ops from '../src/client/edit/ops';
import { useSpeech as useTranscripts } from '../src/client/speech/state';
import { together } from '../src/client/state/elsewhere';
import * as s from '../src/client/state/store';
import type { Waveform } from '../src/client/timeline/peaks';
import { emptyProject, mediaItem } from './state-fake';
import { clip, over, sound, title } from './edit-kit';

const waves = new Map<string, Waveform>();
vi.mock('../src/client/timeline/peaks', () => ({ loadWaveform: async (id: string) => waves.get(id) ?? null, waveformOf: (id: string) => waves.get(id) ?? null }));
const { chooseTracks, followedTracks, musicOverSpeech, renewLowering, speechOn, startFollowing, tracksFor } = await import('../src/client/inspector/sound/following');
const { applyDuck, DUCK, removeDuck } = await import('../src/client/inspector/sound/speech');

/** Somebody speaks between these seconds of the file. */
function speaks(seconds: number, ...parts: [number, number][]): Waveform {
  const raw = new Uint8Array(2 * seconds * PEAKS_PER_SECOND);
  for (let i = 0; i < raw.length / 2; i++) { const t = i / PEAKS_PER_SECOND, loud = parts.some(([a, b]) => t >= a && t < b); raw[2 * i] = loud ? 160 : 2; raw[2 * i + 1] = loud ? 90 : 1; }
  return { raw, levels: [raw] };
}
/** The file has a finished transcript with a word every 0.4 s in these parts. */
function said(id: string, ...parts: [number, number][]): void {
  const words: SpokenWord[] = parts.flatMap(([a, b]) => Array.from({ length: Math.round((b - a) / 0.4) }, (_, i) => ({ text: 'word', start: a + i * 0.4, end: a + (i + 1) * 0.4 })));
  useTranscripts.setState((t) => ({ known: { ...t.known, [id]: { mediaId: id, status: 'done', progress: 1, language: 'en', error: null, wordCount: words.length } }, words: { ...t.words, [id]: words } }));
}
const state = s.useEditor.getState, project = () => s.getProject()!;
/** Another id for every test: which tracks music listens to is remembered by it. */
let song = '', count = 0;
const music = (id = song) => project().audio.find((a) => a.id === id)!;
/** The music is low where somebody speaks and as loud as it should be elsewhere. */
function expectFollowing(id = song, tracks = ['main']) {
  const m = music(id), speech = speechOn(project(), state().media, [id], tracks)!, low = m.volume * 10 ** (-DUCK.amount / 20), len = ops.itemDuration(m);
  const at = (t: number) => (m.keyframes?.volume ? evalKeyframes(m.keyframes.volume, t - m.start) : m.volume);
  for (const r of speech) for (const t of [r.start, (r.start + r.end) / 2, r.end]) if (t > m.start && t < m.start + len) expect(at(t), `speech at ${t}`).toBeCloseTo(low, 2);
  for (let t = m.start; t < m.start + len; t += 0.5) if (speech.every((r) => t < r.start - DUCK.attack || t > r.end + DUCK.release + 1.5)) expect(at(t), `no speech at ${t}`).toBeCloseTo(m.volume, 2);
  expect(followedTracks(project(), state().media, m)).toEqual(tracks);
}

let stop = () => {};
beforeEach(() => {
  stop();
  vi.stubGlobal('localStorage', { getItem: () => null, setItem() {} });
  song = `music${++count}`;
  waves.clear();
  useTranscripts.setState({ known: {}, words: {}, others: {} });
  waves.set('A', speaks(60, [3, 6], [20, 24], [41, 42])).set('M', speaks(120, [0, 120])).set('V', speaks(30, [2, 9]));
  s.resetEditor();
  s.setMedia([mediaItem('A', { duration: 60 }), mediaItem('V', { type: 'audio', name: 'Voice.wav', duration: 30, fps: null }), mediaItem('M', { type: 'audio', name: 'song.mp3', duration: 120, fps: null })]);
  s.loadProject(emptyProject({ clips: [clip('a', 0, 15, { in: 0, out: 15 }), clip('b', 15, 15, { in: 15, out: 30 }), clip('c', 30, 15, { in: 35, out: 50 })], audio: [sound(song, 0, 45, 1, { volume: 0.5, pinned: true })] }));
  stop = startFollowing();
  s.commit('Lower', (p) => applyDuck(p, [song], speechOn(p, state().media, [song], ['main'])!, DUCK));
});

describe('music that is lowered while people speak', () => {
  it.each<[string, s.Change]>([
    ['a part is cut out', (p, c) => ops.deleteRange(p, c, 1, 12)],
    ['a clip is moved', (p, c) => ops.moveItems(p, c, { ids: ['c'], time: 0 })],
    ['a clip is deleted', (p, c) => ops.deleteItems(p, c, ['b'])],
    ['a clip plays faster', (p, c) => ops.setSpeed(p, c, ['a'], 2)],
    ['a clip is muted', (p) => ops.setProps(p, ['b'], { muted: true })],
    ['the music is moved', (p, c) => ops.moveItems(p, c, { ids: [song], time: 7 })],
    ['the music is trimmed', (p, c) => ops.trimEnd(ops.trimStart(p, c, song, 4.2), c, song, 21)],
    ['the music gets louder', (p) => ops.setProps(p, [song], { volume: 0.8 })],
    ['only a part is kept', (p, c) => ops.keepRange(p, c, 10, 33)],
    ['the frame rate changes', (p, c) => ops.setFps(p, c, 25)],
  ])('follows when %s, in the same step', (_, change) => {
    const before = project(), steps = state().history.length;
    expect(s.commit('Edit', change)).toBe(true);
    expectFollowing();
    expect(state().history.length).toBe(steps + 1);
    s.undo();
    expect(project()).toBe(before);
  });
  it('follows in all pieces of it', () => {
    s.commit('Split', (p, c) => ops.splitAt(p, c, 21, [song]));
    s.commit('Cut', (p, c) => ops.deleteRange(p, c, 4, 10));
    expect(project().audio).toHaveLength(2);
    for (const a of project().audio) expectFollowing(a.id);
  });
  it('is whole again, curve and all, when a part is cut out and pasted where it was', () => {
    s.commit('Unpin', (p) => ops.setPinned(p, [song], false));
    const before = music(), board = ops.cutPart(project(), s.editCtx(), 2, 22)!;
    s.commit('Cut', (p, c) => ops.deleteRange(p, c, 2, 22));
    expect(project().audio).toHaveLength(2);
    for (const a of project().audio) expectFollowing(a.id);
    s.commit('Paste', (p, c) => ops.pasteItems(p, c, board, 2));
    expect(project().audio).toEqual([before]);
  });
  it('changes nothing during a drag, only when it is over', () => {
    const curve = music().keyframes;
    s.begin('Move'); s.update((p, c) => ops.moveItems(p, c, { ids: ['c'], time: 0 }));
    expect(music().keyframes).toBe(curve);
    s.end();
    expectFollowing();
  });
  it('is left alone once somebody changed the curve, until that is taken back', () => {
    s.commit('Volume', (p) => ops.setKeyframes(p, song, 'volume', [...music().keyframes!.volume!.slice(0, 1), { t: 4, v: 0.4 }, ...music().keyframes!.volume!.slice(3)]));
    const mine = music().keyframes;
    s.commit('Cut', (p, c) => ops.deleteItems(p, c, ['b']));
    expect(music().keyframes).toEqual(mine);
    s.undo(); s.undo();
    s.commit('Cut', (p, c) => ops.deleteItems(p, c, ['b']));
    expectFollowing();
  });
  it('is not touched by what has nothing to do with sound, or once it is switched off', () => {
    const before = music();
    s.commit('Title', (p, c) => ops.addTitle(p, c, { time: 3 }));
    expect(music()).toBe(before);
    s.commit('Off', (p) => removeDuck(p, [song]));
    s.commit('Cut', (p, c) => ops.deleteItems(p, c, ['b']));
    expect(music().keyframes).toBeUndefined();
  });
  it('listens to a new voice, also when its sound is only known later', async () => {
    const later = waves.get('V')!;
    waves.delete('V');
    const steps = state().history.length, before = project();
    s.commit('Add voice', (p, c) => ops.addMedia(p, c, { mediaIds: ['V'], time: 8, track: 'a2' }));
    const old = music();
    waves.set('V', later);
    s.putMedia({ ...state().media.V });
    await vi.waitFor(() => expect(music()).not.toBe(old));
    expectFollowing(song, ['main', 'a2']);
    expect(state().history.length).toBe(steps + 1);
    s.undo();
    expect(project()).toBe(before);
  });
  it('keeps listening to the tracks that were chosen, wherever they go', () => {
    s.commit('Add voice', (p, c) => ops.addMedia(p, c, { mediaIds: ['V'], time: 8, track: 'a2' }));
    chooseTracks([song], ['a2']);
    s.commit('Lower', (p) => applyDuck(p, [song], speechOn(p, state().media, [song], ['a2'])!, DUCK));
    expectFollowing(song, ['a2']);
    s.commit('Move track', (p) => ops.moveTrack(p, 'a2', 1));
    expectFollowing(song, ['a1']);
    s.commit('Move', (p, c) => ops.moveItems(p, c, { ids: [p.audio.find((a) => a.mediaId === 'V')!.id], time: 3 }));
    expectFollowing(song, ['a1']);
  });
  it('does not add a new voice when only certain tracks were chosen', () => {
    chooseTracks([song], ['main']);
    const before = music();
    s.commit('Add voice', (p, c) => ops.addMedia(p, c, { mediaIds: ['V'], time: 8, track: 'a2' }));
    expect(music()).toBe(before);
    expect(tracksFor(project(), state().media, [song])).toEqual(['main']);
  });
  it('comes up again under even noise in which nobody speaks', () => {
    const raw = Uint8Array.from({ length: 2 * 14 * PEAKS_PER_SECOND }, (_, i) => (i % 2 ? 7 + ((i >> 1) % 3 === 0 ? 1 : 0) : 30));
    waves.set('N', { raw, levels: [raw] });
    s.setMedia([...Object.values(state().media), mediaItem('N', { duration: 14 })]);
    s.commit('Add phone clip', (p, c) => ops.addMedia(p, c, { mediaIds: ['N'], time: 45 }));
    s.commit('Longer music', (p, c) => ops.trimEnd(p, c, song, 59));
    expect(ops.itemsOn(project(), 'main').map((x) => [x.start, x.end]).at(-1)).toEqual([45, 59]);
    expectFollowing();
    expect(speechOn(project(), state().media, [song], ['main'])!.at(-1)!.end).toBeLessThan(43);
    // Before, everything that was loud enough was taken for speech.
    expect(speechOn(project(), state().media, [song], ['main'], true)!.length).toBeGreaterThan(speechOn(project(), state().media, [song], ['main'])!.length);
  });
  it('goes by the words of a transcript, and not by other sounds that are as loud', () => {
    const where = () => speechOn(project(), state().media, [song], ['main'])!.map((r) => [r.start, r.end].map((x) => Math.round(x * 5) / 5));
    expect(where()).toEqual([[3, 6], [20, 24], [36, 37]]);
    // Applause from second 22 on.
    said('A', [3, 6], [20, 22]);
    expect(where()).toEqual([[3, 6], [20, 22.8]]);
    // The words of a file that is still being heard are not all there yet.
    useTranscripts.setState((t) => ({ known: { ...t.known, A: { ...t.known.A!, status: 'running' } } }));
    expect(where()).toEqual([[3, 6], [20, 24], [36, 37]]);
    said('A');
    expect(where()).toEqual([]);
  });
  it('hears the words also in curves from before there was a transcript, with the next step that matters', () => {
    said('A', [3, 6], [20, 22]);
    const before = music();
    expect(followedTracks(project(), state().media, before)).toEqual(['main']);
    s.commit('Title', (p, c) => ops.addTitle(p, c, { time: 3 }));
    expect(music()).toBe(before);
    s.commit('Cut', (p, c) => ops.deleteRange(p, c, 1, 2));
    expectFollowing();
    expect(evalKeyframes(music().keyframes!.volume!, 35.5)).toBeCloseTo(0.5, 2);
    s.undo();
    expect(music()).toBe(before);
  });
  it('is found before the export when its curve does not fit, and put right', async () => {
    expect(await musicOverSpeech(project(), state().media)).toEqual([]);
    // From before curves followed by themselves.
    stop();
    s.commit('Cut', (p, c) => ops.deleteRange(p, c, 1, 14));
    expect(await musicOverSpeech(project(), state().media)).toEqual([song]);
    s.commit('Renew', (p) => renewLowering(p, [song]));
    expect(await musicOverSpeech(project(), state().media)).toEqual([]);
    expectFollowing();
  });
  describe('together with somebody else', () => {
    /** What the project is after a change that somebody else made. */
    const changed = (change: s.Change): Project => { s.commit('Edit', change); const p = project(); s.undo(); return p; };
    const cut = (from: number, to: number): s.Change => (p, c) => ops.deleteRange(p, c, from, to);
    /** The step made here, and what somebody else did meanwhile. */
    function meet(own: s.Change, other: s.Change) {
      const before = project(), theirs = changed(other), nr = s.presentStep();
      s.commit('Own', own);
      const both = together(before, project(), theirs)!;
      s.takeIn(both.project, { before, after: theirs, nr });
      return both.contradictions;
    }
    it('follows what comes out, not a mixture of two curves, and goes on with it', () => {
      const steps = state().history.length;
      expect(meet(cut(17.3, 23), cut(1, 4.2))).toEqual([]);
      expect(state().history.length).toBe(steps + 1);
      expectFollowing();
      s.commit('Cut', cut(2, 5));
      expectFollowing();
      s.undo(); s.undo();
      expect(project().clips.map((c) => c.in)).toEqual([0, 4.2, 15, 35]);
      expectFollowing();
      s.redo();
      expectFollowing();
    });
    it('does not ask about curves that nobody drew, wherever both cut', () => {
      waves.set('A', speaks(60, ...Array.from({ length: 28 }, (_, i): [number, number] => [i * 2 + 0.3 * (i % 3), i * 2 + 1 + 0.2 * (i % 4)])));
      s.loadProject(structuredClone(project()));
      s.commit('Lower', (p) => applyDuck(p, [song], speechOn(p, state().media, [song], ['main'])!, DUCK));
      const start = project();
      for (let i = 0; i < 40; i++) {
        s.loadProject(start);
        const at = 0.5 + i * 0.31;
        expect(meet(cut(at, at + 0.4 + i / 40), cut(42 - at, 42 - at + 1 + i / 30)), `cut at ${at}`).toEqual([]);
        expectFollowing();
        s.undo();
        expectFollowing();
      }
    });
    it('is left alone where one of them changed the curve', () => {
      const drawn = [{ t: 0, v: 0.3 }, { t: 40, v: 0.45 }];
      meet((p) => ops.setKeyframes(p, song, 'volume', drawn), (p) => ops.setProps(p, ['b'], { muted: true }));
      expect(music().keyframes!.volume).toMatchObject(drawn);
      s.undo();
      expectFollowing();
    });
    it('loses the curve when one of them switched it off', () => {
      expect(meet((p) => removeDuck(p, [song]), cut(1, 4.2))).toEqual([]);
      expect([music().duck, music().keyframes?.volume]).toEqual([undefined, undefined]);
      s.undo();
      expectFollowing();
    });
    it('follows in every piece, and listens to the tracks that one of them chose', () => {
      expect(meet((p, c) => ops.splitAt(p, c, 21, [song]), cut(1, 4.2))).toEqual([]);
      expect(project().audio).toHaveLength(2);
      for (const a of project().audio) expectFollowing(a.id);
      s.jumpTo(1);
      const voice = changed((p, c) => ops.addMedia(p, c, { mediaIds: ['V'], time: 30, track: 'a2' }));
      s.takeIn(voice);
      expect(meet(cut(1, 4.2), (p) => applyDuck(p, [song], speechOn(p, state().media, [song], ['a2'])!, DUCK))).toEqual([]);
      expectFollowing(song, ['a2']);
    });
    it('gets its curve later when a new voice is not known yet', async () => {
      const later = waves.get('V')!;
      waves.delete('V');
      expect(meet((p, c) => ops.addMedia(p, c, { mediaIds: ['V'], time: 8, track: 'a2' }), cut(17.3, 23))).toEqual([]);
      waves.set('V', later);
      s.putMedia({ ...state().media.V });
      await vi.waitFor(() => expectFollowing(song, ['main', 'a2']));
    });
  });
  it('takes no time worth speaking of in a long project', () => {
    const many = Array.from({ length: 600 }, (_, i) => clip(`x${i}`, i * 2, 2, { in: (i * 7) % 50, out: ((i * 7) % 50) + 2 }));
    s.loadProject(emptyProject({ clips: many, overlays: [over('o', 0, 4)], titles: [title('t', 0, 3)], audio: Array.from({ length: 11 }, (_, i): AudioItem => sound(`m${i}`, i * 110, 110, 1, { pinned: true })) }));
    const all = project().audio.map((a) => a.id);
    s.commit('Lower', (p) => applyDuck(p, all, speechOn(p, state().media, all, ['v1', 'main'])!, DUCK));
    s.commit('Cut', (p, c) => ops.deleteItems(p, c, ['x3']));
    const from = performance.now();
    for (let i = 0; i < 10; i++) s.commit('Cut', (p: Project, c) => ops.deleteItems(p, c, [`x${100 + i}`]));
    const each = (performance.now() - from) / 10;
    expectFollowing('m5', ['v1', 'main']);
    // Curves that were changed by hand take the longest: all tracks are tried.
    for (const id of all) s.commit('Volume', (p) => ops.setKeyframes(p, id, 'volume', [{ t: 0, v: 0.3 }, { t: 5, v: 0.9 }]));
    const again = performance.now();
    for (let i = 0; i < 10; i++) s.commit('Cut', (p: Project, c) => ops.deleteItems(p, c, [`x${200 + i}`]));
    expect(Math.max(each, (performance.now() - again) / 10)).toBeLessThan(400);
    expect(music('m5').keyframes!.volume).toHaveLength(2);
  });
});
