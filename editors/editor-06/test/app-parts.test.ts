// Shortcuts that can be changed, the command search, and other parts of the application that need no page.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AnyItem, Clip, MediaItem, Project, Title } from '../src/shared/types';
import { culpritOf } from '../src/client/app/export/culprit';
import { endWithPicture } from '../src/client/app/export/end';
import { shortsFindings } from '../src/client/app/export/checks';
import { loudnessHelp, READY } from '../src/client/app/export/form';
import { installCommands } from '../src/client/app/commands';
import { collect, overview, search } from '../src/client/app/palette/entries';
import { colorOf, detailOf, labelOf } from '../src/client/app/paste/details';
import { stepOf } from '../src/client/app/storage/room';
import { leftOut, withoutGone } from '../src/client/app/versions/gone';
import { fileSize, troubleOf } from '../src/client/app/words';
import { commands, getCommand, registerCommands } from '../src/client/edit/commands';
import { attributesOf, canTake, pasteAttributes, type Kind } from '../src/client/edit/ops';
import { KEY_SETS } from '../src/client/edit/key-sets';
import { chooseKeySet, hasOwnKeys, resetAllKeys, resetKeys, setKeys } from '../src/client/edit/keymap';
import { isTaken, matchesShortcut, plainShortcut, shortcutOf, type KeyPress } from '../src/client/edit/keys';
import { player } from '../src/client/engine/player';
import { placeCommands } from '../src/client/library/media/place';
import * as s from '../src/client/state/store';
import { installTimelineCommands } from '../src/client/timeline/commands';
import { installViewerCommands } from '../src/client/viewer/commands';
import { emptyProject, mediaItem } from './state-fake';

vi.mock('../src/client/engine/player', () => {
  const state = { frame: 0, playing: false, rate: 1, loop: false, muted: false };
  return { player: { state, subscribe: () => () => {}, set: vi.fn(), setRange: vi.fn(), seek: (frame: number) => { state.frame = frame; }, step: vi.fn(), play: vi.fn(), pause: vi.fn(), toggle: vi.fn() } };
});

const clip = (id: string, start: number, o = {}) => ({ id, mediaId: 'A', start, in: 0, out: 5, volume: 1, fadeIn: 0, fadeOut: 0, ...o });
const load = (o: Partial<Project> = {}) => {
  s.resetEditor();
  s.setMedia([mediaItem('A'), mediaItem('M', { type: 'audio', duration: 60, fps: null })]);
  s.loadProject(emptyProject({ clips: [clip('a', 0), clip('b', 5)], audio: [{ ...clip('m', 0, { mediaId: 'M', out: 10 }), track: 1 }], ...o }));
  player.seek(30);
};
installTimelineCommands();
installViewerCommands();
installCommands();
// The rail of the library brings these along.
registerCommands([...placeCommands((ids) => ids), { id: 'captions', run: () => {} }, { id: 'record', run: () => {} }, { id: 'find-in-library', title: 'Search in the library', group: 'Add', keys: ['Mod+F'], run: () => {} }]);
beforeEach(() => { chooseKeySet('rushes'); resetAllKeys(); load(); });

const press = (key: string, code: string, mods = ''): KeyPress => ({ key, code, metaKey: mods.includes('m'), ctrlKey: mods.includes('c'), altKey: mods.includes('a'), shiftKey: mods.includes('s') });

describe('choosing keys', () => {
  const samples: [string, KeyPress][] = [
    ['B', press('b', 'KeyB')], ['Shift+Mod+B', press('B', 'KeyB', 'ms')], ['Alt+D', press('∂', 'KeyD', 'a')], ['Ctrl+T', press('t', 'KeyT', 'c')], ['?', press('?', 'Minus', 's')], ['plus', press('+', 'BracketRight')],
    ['comma', press(',', 'Comma')], ['Space', press(' ', 'Space')], ['Shift+ArrowLeft', press('ArrowLeft', 'ArrowLeft', 's')], ['F5', press('F5', 'F5')], ['Ö', press('ö', 'Semicolon')],
  ];
  it('writes down what was pressed so that the same press fits again', () => {
    for (const [text, e] of samples) { expect(shortcutOf(e, true)).toBe(text); expect(matchesShortcut(text, e, true)).toBe(true); }
    expect(shortcutOf(press('b', 'KeyB', 'c'), false)).toBe('Mod+B');
    for (const e of [press('Shift', 'ShiftLeft', 's'), press('Tab', 'Tab'), press('Escape', 'Escape')]) expect(shortcutOf(e, true)).toBeNull();
    expect([isTaken('Mod+W'), isTaken('Shift+Mod+B')]).toEqual([true, false]);
  });

  it('gives a key to one command only, and gives it back', () => {
    expect(getCommand('split')!.keys).toEqual(['S', 'Mod+B']);
    setKeys('split', ['V']);
    expect([getCommand('split')!.keys, getCommand('toggle')!.keys, hasOwnKeys('split')]).toEqual([['V'], [], true]);
    setKeys('undo', ['V']);
    expect([getCommand('split')!.keys, getCommand('undo')!.keys]).toEqual([[], ['V']]);
    resetKeys('undo');
    expect(getCommand('toggle')!.keys).toEqual(['V']);
    resetAllKeys();
    expect(getCommand('split')!.keys).toEqual(['S', 'Mod+B']);
  });

  it.each(KEY_SETS.map((k) => k.id))('has no key twice in the set %s, and none that the browser keeps', (id) => {
    chooseKeySet(id);
    const all = commands().flatMap((c) => c.keys.map(plainShortcut));
    expect(all.filter((k, i) => all.indexOf(k) !== i)).toEqual([]);
    expect(all.filter(isTaken)).toEqual([]);
    const known = new Set(commands().map((c) => c.id));
    expect(Object.keys(KEY_SETS.find((k) => k.id === id)!.keys).filter((c) => !known.has(c))).toEqual([]);
  });

  it('keeps own keys apart for each set', () => {
    chooseKeySet('premiere');
    setKeys('split', ['F5']);
    chooseKeySet('rushes');
    expect(getCommand('split')!.keys).toEqual(['S', 'Mod+B']);
    chooseKeySet('premiere');
    expect(getCommand('split')!.keys).toEqual(['F5']);
  });
});

describe('command search', () => {
  const found = (query: string) => search(collect(), query, []);
  const labels = (query: string) => found(query).map((e) => e.label);
  it('finds effects, looks, transitions, styles, shapes, sounds and settings by what people call them', () => {
    for (const [query, label] of [
      ['blur', 'Blur'], ['opacity', 'Opacity'], ['green screen', 'Green screen'], ['chroma', 'Green screen'], ['glow', 'Glow'], ['duck', 'Lower while people speak'], ['volume', 'Volume'], ['fade', 'Fade in and out'],
      ['crossfade', 'Cross dissolve'], ['grayscale', 'Black and white'], ['hollywood', 'Teal and orange'], ['swoosh', 'Soft whoosh'], ['censor', 'Blur an area'], ['ken burns', 'Camera move'], ['equalizer', 'Bass, middle and treble'],
    ]) expect(labels(query), query).toContain(label);
  });
  it('knows the words of editors', () => {
    for (const query of ['range', 'roll', 'slip', 'insert', 'append', 'overwrite', 'solo', 'duck', 'timecode', 'copy effects', 'razor', 'ripple']) expect(found(query).length, query).toBeGreaterThan(0);
    expect(labels('slip')[0]).toBe('Slip and slide tool');
    expect([labels('help')[0], labels('timecode')[0], labels('hotkeys')[0], labels('keep only')[0]]).toEqual(['How Rushes works', 'Go to a time', 'Keyboard shortcuts', 'Keep only this part']);
    expect(labels('range')[0]).toMatch(/^(Set|In|Play|Cut|Clear)/);
  });
  it('finds sizes by their ratio, kinds of export, chapters, and one of a kind as well as many', () => {
    // The video is 10 s long, so 9:16 cannot be a time.
    expect(labels('9:16')).toEqual(['Change size to Shorts, Reels, TikTok', 'Go to 0:10']);
    expect(labels('16:9').slice(0, 3)).toEqual(['Change size to YouTube', 'Change size to YouTube 4K', 'Change size to YouTube 1440p']);
    expect(labels('tall')[0]).toBe('Change size to Shorts, Reels, TikTok');
    expect(labels('0:03')[0]).toBe('Go to 0:03');
    load({ clips: [clip('a', 0, { out: 900 })] });
    expect(labels('9:16')).toEqual(['Go to 9:16', 'Change size to Shorts, Reels, TikTok']);
    load();
    for (const kind of ['gif', 'podcast', 'mp3', 'wav']) expect(labels(kind)[0], kind).toBe('Export video');
    expect(labels('chapters')[0]).toBe('Chapters');
    expect(labels('chapters').slice(0, 3)).toContain('Add chapter');
    expect(labels('youtube chapters')).toContain('Add chapter');
    expect(labels('transitions')).toContain('Add transition at the nearest cut');
  });
  it('puts what only leads to a place before what changes the video', () => {
    expect(labels('speed')[0]).toBe('Speed and slow motion');
    expect(labels('speed')).toContain('Speed curve: pulse');
    expect(search(collect(), 'speed', ['speed-pulse'])[0].label).toBe('Speed and slow motion');
  });
  it('says what is missing for things that cannot be done now', () => {
    expect(found('line up by sound').filter((e) => e.group === 'Clip').map((e) => e.needs)).toEqual(Array(2).fill('Select the recording or the clip on top first'));
    expect(found('append')[0]).toMatchObject({ disabled: true, needs: 'Choose a file first' });
    expect(found('font')[0]).toMatchObject({ label: 'Font and text size', disabled: true, needs: 'Select a title first' });
    load({ clips: [], audio: [] });
    expect(found('glow').find((e) => e.group === 'Effect')).toMatchObject({ disabled: true, needs: 'Select a clip first' });
  });
  it('applies what is chosen, in one step', () => {
    found('glow').find((e) => e.group === 'Effect')!.run();
    expect(s.getProject()!.clips[0].effects).toMatchObject([{ type: 'glow' }]);
    found('solo')[0].run();
    expect(s.getProject()!.tracks?.main?.solo).toBe(true);
    s.undo(); s.undo();
    expect([s.getProject()!.clips[0].effects, s.getProject()!.tracks?.main?.solo]).toEqual([undefined, undefined]);
  });
  it('shows a few of each kind, and none of them before anything is typed', () => {
    const groups = found('sound').map((e) => e.group);
    expect(groups.filter((g) => g === 'Sound effect').length).toBeLessThanOrEqual(6);
    expect(overview(collect(), []).some((e) => ['Effect', 'Look', 'Sound effect', 'Track', 'Setting of a clip'].includes(e.group))).toBe(false);
  });
  it('has no id twice', () => {
    const ids = collect().map((e) => e.id);
    expect(ids.filter((id, i) => ids.indexOf(id) !== i)).toEqual([]);
  });
});

describe('paste attributes', () => {
  const white = { id: 't1', text: 'White', start: 0, end: 2, x: 0.5, y: 0.5, size: 0.1, color: '#ffffff', shadow: { color: '#000000', opacity: 1, blur: 0, x: 0, y: 0 } };
  const yellow = { ...white, id: 't2', color: '#ffcc00', size: 0.05 };
  it('offers for titles what titles have, and says what it brings', () => {
    load({ titles: [white, yellow] });
    expect(attributesOf(white, 'title')).toEqual(['placement', 'text']);
    expect(detailOf('text', white, 1080)).toBe('Inter, 108 px, shadow');
    expect([colorOf('text', white), labelOf('style', white), labelOf('sound', white), labelOf('sound', clip('a', 0) as unknown as Title)]).toEqual(['#ffffff', 'Opacity and blending', 'Fades', 'Volume and sound']);
    const q = pasteAttributes(s.getProject()!, { item: white, kind: 'title' }, ['t2'], ['text']);
    expect(q.titles[1]).toMatchObject({ color: '#ffffff', size: 0.1 });
  });
  it('leaves out what means nothing on the chosen item', () => {
    load({ titles: [white] });
    const from = { item: { ...clip('a', 0), look: { id: 'warm', amount: 1 }, animIn: { type: 'pop', duration: 1 }, keyframes: { x: [{ t: 0, v: 0 }] } } as Clip, kind: 'clip' as const }, p = s.getProject()!;
    const fits = (item: AnyItem, kind: Kind) => attributesOf(from.item, 'clip').filter((id) => canTake(id, from, item, kind));
    expect(fits(p.clips[0], 'clip')).toEqual(['look', 'animation', 'keyframes', 'sound']);
    expect(fits(white, 'title')).toEqual(['animation', 'keyframes', 'sound']);
    expect(fits(p.audio[0], 'audio')).toEqual(['sound']);
  });
});

describe('versions with files that are gone', () => {
  it('leaves out what uses them; the rest keeps its time', () => {
    const p = emptyProject({ clips: [clip('a', 0), clip('b', 5, { mediaId: 'X' }), clip('c', 10)], audio: [{ ...clip('m', 2, { mediaId: 'X' }), track: 1 }], overlays: [{ id: 'o', kind: 'shape', track: 1, start: 1, in: 0, out: 1, shape: { type: 'rect', w: 0.1, h: 0.1 } }] } as Partial<Project>);
    const { project, left } = withoutGone(p, (id) => id === 'A');
    expect([project.clips.map((c) => c.start), project.audio, project.overlays?.length, left]).toEqual([[0, 10], [], 1, '1 clip and 1 sound']);
    expect(leftOut(left)).toMatch(/^1 clip and 1 sound are left out/);
    expect([leftOut('1 item on top'), leftOut('2 items on top')].map((x) => x.split(' left out')[0])).toEqual(['1 item on top is', '2 items on top are']);
    expect(withoutGone(p, () => true)).toEqual({ project: p, left: '' });
  });
});

describe('around exports', () => {
  it('leads from an error to the clip whose file it names', () => {
    const names: Record<string, Pick<MediaItem, 'name'>> = { A: { name: 'a.mp4' }, B: { name: 'walk.mov' } }, p = emptyProject({ clips: [clip('a', 0), clip('b', 5, { mediaId: 'B', in: 0, out: 5 }), clip('c', 10, { mediaId: 'B', in: 60, out: 70 })] });
    const of = (error: string | null) => culpritOf({ error }, p, (id) => names[id]);
    expect([of('“walk.mov” cannot be read at 1:05.'), of('“walk.mov” cannot be read.'), of('The disk is full.'), of(null)]).toEqual([{ id: 'c', at: 15 }, { id: 'b', at: 5 }, null, null]);
  });
  it('says what a loudness does to the sound', () => {
    expect(loudnessHelp(-20, null)).toBe('The sound stays as you hear it, at about −20 LUFS. YouTube plays at −14.');
    expect(loudnessHelp(-20, -14)).toMatch(/gets 6 dB louder/);
    expect(loudnessHelp(-8, -14)).toMatch(/gets 6 dB quieter\.$/);
    expect(loudnessHelp(-14.2, -14)).toMatch(/there already/);
    expect([loudnessHelp(undefined, -14), loudnessHelp(null, -14)]).toEqual(['The sound is still being measured.', 'The video has no sound.']);
  });
  it('has ready choices, and tells what a Short needs', () => {
    expect(READY.map((r) => [r.value, r.choice.format, r.choice.loudness])).toEqual([['youtube', 'mp4', -14], ['shorts', 'mp4', -14], ['podcast', 'mp3', -16], ['draft', 'mp4', null]]);
    expect(shortsFindings({ width: 1920, height: 1080 }, 200).map((f) => f.id)).toEqual(['shape', 'long']);
    expect(shortsFindings({ width: 1080, height: 1920 }, 60)).toEqual([]);
  });
  it('ends the sound with the picture', () => {
    const p = emptyProject({ clips: [clip('a', 0)], audio: [{ ...clip('m', 0, { mediaId: 'M', out: 20 }), track: 1 }], titles: [{ id: 't', text: 'x', start: 3, end: 9, x: 0.5, y: 0.5, size: 0.1, color: '#ffffff', track: 1 }] });
    let n = 0;
    const next = endWithPicture(p, { media: s.getMedia, magnet: true, newId: () => `n${n++}` } as never);
    expect([next.audio[0].out, next.titles[0].end]).toEqual([5, 5]);
  });
});

it('tells room and trouble with it in words', () => {
  expect([stepOf(40e9), stepOf(4e9), stepOf(1e9), stepOf(1e8)]).toEqual([0, 1, 2, 3]);
  expect(fileSize(0)).toBe('0 KB');
  const save = { state: 'offline' as const, savedAt: null, conflict: null, contradictions: [] };
  expect(troubleOf({ ...save, message: 'The disk is full.' })).toBe('The disk is full.');
  expect(troubleOf({ ...save, message: 'The server does not answer. Your changes are kept on this computer.' })).toBeNull();
});
