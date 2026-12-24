// Parts of files put on the timeline without a dialog, the files of a project, and templates.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Clip, MediaItem, Overlay, Project, Title } from '../src/shared/types';
import { checkProject } from '../src/shared/validate';
import { addTemplate, addTransition, cutFor } from '../src/client/library/add';
import { bestMoment, findTemplate, insertTemplate, isUsable, keepTemplate, missingFiles, templateLength, templateOf, templateProject, templates, templatesWith, type Template } from '../src/client/library/catalogue/templates';
import { applyDrop, describeDrag } from '../src/client/library/drag';
import { frameAt, frameCount, frameText, rateOf, startOf } from '../src/client/library/media/frames';
import { chosenFiles, placeFiles, showsFiles } from '../src/client/library/media/place';
import { point, unpoint } from '../src/client/library/media/pointed';
import { standsStill } from '../src/client/library/media/room';
import { ownFiles } from '../src/client/library/media/scope';
import { framesOf, markPart, partOf, selectMedia, setPart } from '../src/client/library/media/state';
import * as actions from '../src/client/library/templates/actions';
import { player } from '../src/client/engine/player';
import * as s from '../src/client/state/store';
import { emptyProject, mediaItem } from './state-fake';

vi.mock('../src/client/engine/player', () => {
  const state = { frame: 0, playing: false, rate: 1, loop: false, muted: false };
  return { player: { state, subscribe: () => () => {}, set() {}, seek: (frame: number) => { state.frame = frame; }, play() {}, pause() {} } };
});

const ntsc = 30000 / 1001;
const files = [mediaItem('A', { duration: 10 }), mediaItem('N', { duration: 6, fps: ntsc }), mediaItem('S', { type: 'audio', name: 'Song.mp3', duration: 60, fps: null, width: null, height: null }), mediaItem('P', { type: 'image', name: 'Logo.png', duration: null, fps: null, hasAudio: false })];
const file = (id: string) => s.getMedia(id)!;
const clip = (id: string, mediaId: string, start: number, from: number, to: number, o: Partial<Clip> = {}): Clip => ({ id, mediaId, start, in: from, out: to, volume: 1, fadeIn: 0, fadeOut: 0, ...o });
const project = () => s.getProject()!;
const load = (o: Partial<Project> = {}) => { s.resetEditor(); s.setMedia(files); s.loadProject(emptyProject({ clips: [clip('a', 'A', 0, 0, 5), clip('b', 'A', 5, 5, 10)], ...o })); player.seek(0); };
/** A browser that keeps what it is told, up to `limit` characters. */
function browser(limit = Infinity) {
  const kept = new Map<string, string>();
  vi.stubGlobal('localStorage', { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => { if (v.length > limit) throw new Error('full'); kept.set(k, v); }, removeItem: (k: string) => kept.delete(k) });
}
beforeEach(() => { browser(); load(); templates.set([]); for (const m of files) setPart(m, null); unpoint('A'); selectMedia([]); showsFiles(true); });

describe('the wanted part of a file', () => {
  it('counts in frames of the file', () => {
    expect([rateOf(file('A')), frameCount(file('A')), frameCount(file('N'))]).toEqual([30, 300, 180]);
    for (const m of [file('A'), file('N')]) for (const n of [0, 1, 29, 30, 100, 178]) expect(frameAt(m, startOf(m, n))).toBe(n);
    expect(frameText(95, 30)).toBe('0:03 5f');
  });
  it('goes from the first to the last marked frame, both included', () => {
    markPart(file('A'), 'in', 30);
    markPart(file('A'), 'out', 59);
    expect([partOf('A'), framesOf(file('A'))]).toEqual([{ in: 1, out: 2 }, { first: 30, last: 59 }]);
    // An in point behind the out point means a new part, up to the end.
    markPart(file('A'), 'in', 90);
    expect(framesOf(file('A'))).toEqual({ first: 90, last: 299 });
    markPart(file('A'), 'out', 10);
    expect(framesOf(file('A'))).toEqual({ first: 0, last: 10 });
    setPart(file('A'), { first: 0, last: 299 });
    expect(partOf('A')).toBeUndefined();
  });
});

describe('transitions', () => {
  const cuts = () => project().clips.map((c) => c.transition?.type ?? null), at = (time: number) => player.seek(time * 30);
  beforeEach(() => load({ clips: [clip('a', 'A', 0, 0, 5), clip('b', 'A', 5, 5, 10), clip('c', 'A', 10, 0, 5)] }));
  it('go to the cut nearest to the playhead, one after the other', () => {
    at(4.8);
    addTransition('dissolve');
    // The new one is selected now, but the next is about the place the playhead has gone to.
    at(9.5);
    addTransition('dissolve');
    expect([cuts(), s.useEditor.getState().selection.transition]).toEqual([[null, 'dissolve', 'dissolve'], 'c']);
    at(5);
    addTransition('push');
    expect(cuts()).toEqual([null, 'push', 'dissolve']);
  });
  it('change the one people have selected until the playhead moves on', () => {
    at(5);
    addTransition('dissolve');
    at(9);
    s.selectTransition('b');
    expect(cutFor(project())).toBe('b');
    addTransition('push');
    addTransition('dip-black');
    expect(cuts()).toEqual([null, 'dip-black', null]);
    at(9.5);
    expect(cutFor(project())).toBe('c');
  });
});

describe('files onto the timeline', () => {
  const main = () => project().clips.map((c) => [c.mediaId, Math.round(c.start * 100) / 100, Math.round((c.out - c.in) * 100) / 100]);
  beforeEach(() => { setPart(file('A'), { first: 30, last: 89 }); });
  it('appends, inserts and overwrites the part, and goes on behind it', () => {
    placeFiles(['A'], 'append');
    expect([main().at(-1), player.state.frame]).toEqual([['A', 10, 2], 0]);
    s.undo();
    player.seek(60);
    placeFiles(['A'], 'insert');
    expect([main(), player.state.frame]).toEqual([[['A', 0, 2], ['A', 2, 2], ['A', 4, 3], ['A', 7, 5]], 120]);
    placeFiles(['A'], 'overwrite');
    expect([main().reduce((n, c) => n + (c[2] as number), 0), player.state.frame]).toEqual([12, 180]);
  });
  it('lays it on top without moving anything', () => {
    player.seek(60);
    placeFiles(['A'], 'connect');
    expect([project().clips.length, project().overlays!.map((o) => [o.start, o.in, o.out])]).toEqual([2, [[2, 1, 3]]]);
  });
  it('means the file under the pointer, with the selected ones if it is one of them', () => {
    selectMedia(['A', 'N']);
    expect(chosenFiles()).toEqual(['A', 'N']);
    point({ media: file('P'), frame: 0, show() {} });
    expect(chosenFiles()).toEqual(['P']);
    point({ media: file('A'), frame: 0, show() {} });
    expect(chosenFiles()).toEqual(['A', 'N']);
    showsFiles(false);
    expect(chosenFiles()).toEqual([]);
    unpoint('A');
  });
});

it('knows which files belong to a project, and when previews wait for room', () => {
  const list = [mediaItem('1', { projectId: 'p1' }), mediaItem('2', { projectId: 'p2' }), mediaItem('3')];
  expect(ownFiles(list, { id: 'p1' }, new Set(['3'])).map((m) => m.id)).toEqual(['1', '3']);
  expect([standsStill(new Map(), new Map([['1', 0.2]])), standsStill(new Map([['1', 0.2]]), new Map([['1', 0.2]])), standsStill(new Map([['1', 0.2], ['2', 0]]), new Map([['1', 0.3], ['2', 0]])), standsStill(new Map(), new Map())]).toEqual([false, true, false, false]);
});

describe('templates', () => {
  const title = (o: Partial<Title> = {}): Title => ({ id: 't', text: 'Mia Fischer\nBoat builder', start: 6, end: 9, x: 0.2, y: 0.8, size: 0.06, color: '#ffffff', track: 2, ...o });
  const logo = (o: Partial<Overlay> = {}): Overlay => ({ ...clip('l', 'P', 6, 0, 3), kind: 'media', track: 1, scale: 0.2, x: 0.8, y: 0.2, keyframes: { opacity: [{ t: 0, v: 0 }, { t: 0.5, v: 1 }] }, ...o });
  const names = (id: string) => file(id) as MediaItem | undefined;
  const save = (ids: string[]): Template => { const t = templateOf(project(), s.editCtx(), ids, names)!; expect(keepTemplate(t)).toBe(true); return t; };
  beforeEach(() => load({ titles: [title()], overlays: [logo()], audio: [{ ...clip('s', 'S', 5, 0, 4), track: 1 }] }));

  it('puts everything where it was in relation to the rest, in one step', () => {
    const t = save(['l', 't', 's']);
    expect([t.name, templateLength(t), t.files, describeDrag({ type: 'template', id: t.id })]).toEqual(['Mia Fischer', 4, { S: 'Song.mp3', P: 'Logo.png' }, { label: 'Mia Fischer', lane: 'upper', length: 4 }]);
    load();
    player.seek(30);
    expect(addTemplate(t.id)).toBe(true);
    const p = project();
    expect([p.titles[0].start, p.titles[0].end, p.overlays![0].start, p.audio[0].start, p.clips.length]).toEqual([2, 5, 2, 1, 2]);
    // The new ones are selected and the playhead stays, so they can be seen. Two of the same do not share ids.
    expect([s.useEditor.getState().selection.ids.length, player.state.frame, s.useEditor.getState().historyIndex]).toEqual([3, 30, 1]);
    addTemplate(t.id);
    expect(new Set([...project().titles, ...project().overlays!, ...project().audio].map((x) => x.id)).size).toBe(6);
    s.undo(); s.undo();
    expect(project().titles).toEqual([]);
  });

  it('inserts clips and makes room, with their transition, and goes behind them', () => {
    load({ clips: [clip('a', 'A', 0, 0, 2), clip('b', 'N', 2, 0, 3, { transition: { type: 'dissolve', duration: 0.5 } }), clip('c', 'A', 5, 4, 8)] });
    const t = save(['a', 'b']);
    load();
    player.seek(150);
    addTemplate(t.id);
    expect(project().clips.map((c) => [c.mediaId, Math.round(c.start * 10) / 10, c.transition?.type])).toEqual([['A', 0, undefined], ['A', 5, undefined], ['N', 7, 'dissolve'], ['A', 10, undefined]]);
    expect(player.state.frame).toBe(300);
  });

  it('fits a project of another shape and frame rate', () => {
    const t = save(['a', 'l', 't']), tall = emptyProject({ width: 1080, height: 1920, fps: 25, clips: [clip('x', 'A', 0, 0, 4, { fit: 'cover' })] });
    const { project: p } = insertTemplate(tall, s.editCtx(), t, 1.01);
    // Text keeps its width in relation to the picture: 0.06 of 1080 is as large as 0.03375 of 1920.
    expect(p.titles[0].size).toBeCloseTo(0.06 * (1080 / 1920), 4);
    expect(p.clips.every((c) => c.fit === 'cover')).toBe(true);
    for (const x of [...p.clips, ...p.titles, ...p.overlays!]) expect(Math.abs(x.start * 25 - Math.round(x.start * 25))).toBeLessThan(1e-6);
    expect(checkProject(p, s.getMedia)).toBeNull();
  });

  it('brings its imported looks along, once', () => {
    const luts = { night: { name: 'Night', size: 2, data: 'AAAA' } };
    load({ luts, clips: [clip('a', 'A', 0, 0, 5, { lut: { id: 'night', amount: 1 } })] });
    const t = save(['a']);
    load();
    const once = insertTemplate(project(), s.editCtx(), t, 0).project, twice = insertTemplate(once, s.editCtx(), t, 0).project;
    expect([once.luts, twice.luts]).toEqual([luts, luts]);
  });

  it('leaves out what is missing and says so; with nothing left it adds nothing', () => {
    const both = save(['l', 't']), one = save(['l']);
    expect(templatesWith(['P'])).toEqual([one.name, both.name]);
    load();
    s.setMedia(files.filter((m) => m.id !== 'P'));
    const has = (id: string) => s.getMedia(id), notices = () => s.useEditor.getState().notices.map((n) => n.text).join();
    expect([missingFiles(both, has), isUsable(both, has), isUsable(one, has), describeDrag({ type: 'template', id: one.id })]).toEqual([['Logo.png'], true, false, null]);
    expect(addTemplate(both.id)).toBe(true);
    expect([project().overlays?.length ?? 0, project().titles.length, notices()]).toEqual([0, 1, expect.stringContaining('Without Logo.png')]);
    const step = s.useEditor.getState().historyIndex;
    expect([addTemplate(one.id), s.useEditor.getState().historyIndex, notices()]).toEqual([false, step, expect.stringContaining('Logo.png was deleted')]);
  });

  it('is saved, renamed, replaced and deleted, and says when the browser has no room', async () => {
    s.select(['t'], { linked: false });
    actions.saveSelection();
    const [t] = templates.get();
    actions.renameTemplate(t.id, ' Name card ');
    s.select(['l'], { linked: false });
    actions.replaceContent(findTemplate(t.id)!);
    expect(templates.get().map((x) => [x.name, x.board.items.map((i) => i.kind), x.version])).toEqual([['Name card', ['overlay'], 2]]);
    expect(await applyDrop({ type: 'template', id: t.id }, { time: 1 })).toBe(true);
    actions.deleteTemplate(t.id);
    expect(templates.get()).toEqual([]);
    browser(200);
    s.select(['t'], { linked: false });
    actions.saveSelection();
    expect([templates.get().length, s.useEditor.getState().notices.at(-1)!.text]).toEqual([0, expect.stringContaining('no room left')]);
  });

  it('shows itself at a moment when most of it is there', () => {
    const p = templateProject(save(['l', 't', 's']), () => true);
    expect(bestMoment({ ...p, titles: [title({ start: 0, end: 2 }), title({ id: 't2', start: 6, end: 8 })], overlays: [logo({ start: 5, out: 3 })] })).toBe(6.5);
  });
});
