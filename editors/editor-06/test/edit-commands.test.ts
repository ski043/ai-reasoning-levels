// Shortcuts, the command list and what the commands do to the selection and the playhead.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { commands, commandTitle, getCommand, GROUPS, registerCommands, runCommand } from '../src/client/edit/commands';
import { clipboardText, paste, readClipboardText } from '../src/client/edit/actions';
import { matchesShortcut, type KeyPress } from '../src/client/edit/keys';
import { lineUpSelection } from '../src/client/edit/line-up/action';
import type { Answer, Question } from '../src/client/edit/line-up/worker';
import * as ops from '../src/client/edit/ops';
import { pendingPlaces } from '../src/client/edit/pending';
import { player } from '../src/client/engine/player';
import { api } from '../src/client/state/api';
import * as s from '../src/client/state/store';
import { cutRange } from '../src/client/timeline/range';
import type { AudioItem, Clip, Overlay, Project } from '../src/shared/types';
import { title } from './edit-kit';
import { emptyProject, mediaItem } from './state-fake';

// The real player needs a browser. Here only the playhead matters.
vi.mock('../src/client/engine/player', () => {
  const state = { frame: 0, playing: false, rate: 1, loop: false, muted: false }, subs = new Set<(s: typeof state) => void>();
  const put = (p: Partial<typeof state>) => { Object.assign(state, p); subs.forEach((f) => f(state)); };
  return { player: {
    state, subscribe: (f: (s: typeof state) => void) => { subs.add(f); return () => subs.delete(f); }, set: put, setRange: vi.fn(),
    seek: (frame: number) => put({ frame }), step: (n: number) => put({ frame: Math.max(0, state.frame + n) }),
    play: (rate = 1) => put({ playing: true, rate }), pause: () => put({ playing: false }), toggle: () => put({ playing: !state.playing, rate: 1 }),
  } };
});

const press = (key: string, code: string, mods = ''): KeyPress => ({ key, code, metaKey: mods.includes('m'), ctrlKey: mods.includes('c'), altKey: mods.includes('a'), shiftKey: mods.includes('s') });

describe('reading shortcuts', () => {
  const mac = (k: string, e: KeyPress) => matchesShortcut(k, e, true), pc = (k: string, e: KeyPress) => matchesShortcut(k, e, false);
  it('takes Mod as Command on a Mac and Ctrl elsewhere, and no other modifier', () => {
    expect([mac('Mod+B', press('b', 'KeyB', 'm')), pc('Mod+B', press('b', 'KeyB', 'c')), mac('Mod+B', press('b', 'KeyB', 'c')), pc('Mod+B', press('b', 'KeyB', 'm'))]).toEqual([true, true, false, false]);
    expect([mac('S', press('s', 'KeyS')), mac('S', press('s', 'KeyS', 'm')), mac('S', press('S', 'KeyS', 's')), mac('S', press('S', 'KeyS'))]).toEqual([true, false, false, true]);
    expect(mac('Shift+Mod+Z', press('z', 'KeyZ', 'ms'))).toBe(true);
    expect(mac('Mod+Z', press('z', 'KeyZ', 'ms'))).toBe(false);
  });
  it('goes by what is printed on the key, and by its place in other alphabets', () => {
    // AZERTY: the key at Q's place says A.
    expect([pc('A', press('a', 'KeyQ')), pc('Q', press('a', 'KeyQ'))]).toEqual([true, false]);
    expect(pc('S', press('ы', 'KeyS'))).toBe(true);
    expect(mac('Alt+D', press('∂', 'KeyD', 'a'))).toBe(true);
  });
  it('finds signs on any keyboard', () => {
    expect([pc('?', press('?', 'Slash', 's')), pc('?', press('?', 'Minus', 's')), pc('?', press('/', 'Slash'))]).toEqual([true, true, false]);
    expect([pc('plus', press('=', 'Equal')), pc('plus', press('+', 'Equal', 's')), pc('plus', press('+', 'NumpadAdd')), pc('plus', press('+', 'Equal', 'cs'))]).toEqual([true, true, true, false]);
    expect([pc('Shift+comma', press('<', 'Comma', 's')), pc('Shift+comma', press(';', 'Comma', 's')), pc('comma', press(',', 'Comma')), pc('comma', press('<', 'Comma', 's'))]).toEqual([true, true, true, false]);
    expect([pc('Space', press(' ', 'Space')), pc('Shift+ArrowLeft', press('ArrowLeft', 'ArrowLeft', 's'))]).toEqual([true, true]);
  });
});

const clip = (id: string, start: number, o: Partial<Clip> = {}): Clip => ({ id, mediaId: 'A', start, in: 2, out: 7, volume: 1, fadeIn: 0, fadeOut: 0, ...o });
const music: AudioItem = { id: 'm', mediaId: 'M', start: 0, in: 0, out: 15, volume: 1, fadeIn: 0, fadeOut: 0, track: 1 };
const load = (o: Partial<Project> = {}) => {
  s.resetEditor();
  s.setMedia([mediaItem('A'), mediaItem('M', { type: 'audio', duration: 60, fps: null })]);
  s.loadProject(emptyProject({ clips: [clip('a', 0), clip('b', 5), clip('c', 10)], audio: [music], ...o }));
  player.seek(0);
};
const project = () => s.getProject()!;
const state = s.useEditor.getState;
const at = (t: number) => player.seek(Math.round(t * 30));
const spans = (track = 'main') => ops.itemsOn(project(), track).map((x) => `${Math.round(x.start * 100) / 100}-${Math.round(x.end * 100) / 100}`).join(' ');
beforeEach(() => { vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => {} }); load(); });

describe('the list', () => {
  it('has no shortcut twice, a group for each and only what works', () => {
    const undo = registerCommands(['export', 'commands', 'shortcuts', 'full-screen', 'zoom-fit', 'import', 'record', 'captions', 'project-settings', 'versions', 'projects'].map((id) => ({ id, run() {} })));
    const keys = commands().flatMap((c) => c.keys);
    expect(keys.length).toBe(new Set(keys).size);
    expect(commands().every((c) => c.title !== c.id && GROUPS.includes(c.group))).toBe(true);
    undo();
    expect(getCommand('export')).toBeUndefined();
  });
  it('fills in what is known about a registered command and gives replaced ones back', () => {
    const run = vi.fn(), off = registerCommands([{ id: 'export', run }]);
    expect([getCommand('export')!.keys, runCommand('export'), run.mock.calls.length]).toEqual([['Mod+E'], true, 1]);
    const back = registerCommands([{ id: 'export', run() {}, title: 'Other' }]);
    expect(getCommand('export')!.title).toBe('Other');
    back();
    expect(getCommand('export')!.title).toBe('Export video');
    off();
  });
  it('names what undo would undo', () => {
    s.select(['a']);
    runCommand('delete');
    expect(commandTitle(getCommand('undo')!)).toBe('Undo delete clip');
    runCommand('undo');
    expect(commandTitle(getCommand('redo')!)).toBe('Redo delete clip');
    expect(runCommand('undo')).toBe(false);
  });
});

describe('cutting', () => {
  it('splits the clip at the playhead and leaves the music whole', () => {
    at(6);
    runCommand('split');
    expect([spans(), spans('a1'), state().selection.ids]).toEqual(['0-5 5-6 6-10 10-15', '0-15', []]);
  });
  it('splits the selected item instead, or everything', () => {
    at(6);
    s.select(['m']);
    runCommand('split');
    expect([spans(), spans('a1')]).toEqual(['0-5 5-10 10-15', '0-6 6-15']);
    at(7);
    runCommand('split-all');
    expect([spans(), spans('a1')]).toEqual(['0-5 5-7 7-10 10-15', '0-6 6-7 7-15']);
  });
  it('does nothing on a cut', () => {
    at(5);
    s.commit('Mute', (p, ctx) => ops.deleteItems(p, ctx, ['m']));
    expect(getCommand('split')!.enabled()).toBe(false);
  });
  it('trims to the playhead and keeps the picture under it', () => {
    at(6);
    runCommand('trim-start');
    expect([spans(), player.state.frame]).toEqual(['0-5 5-9 9-14', 150]);
    expect(project().clips.find((c) => c.id === 'b')!.in).toBeCloseTo(3);
    at(6);
    runCommand('trim-end');
    expect([spans(), player.state.frame]).toEqual(['0-5 5-6 6-11', 180]);
  });
  it('closes the hole after deleting, or leaves it; without the magnet the other way round', () => {
    s.select(['b']); runCommand('delete');
    expect(spans()).toBe('0-5 5-10');
    runCommand('undo'); runCommand('delete-other');
    expect(spans()).toBe('0-5 10-15');
    expect(runCommand('close-gaps')).toBe(true);
    expect(spans()).toBe('0-5 5-10');
    s.setUi({ magnet: false }); s.select(['a']); runCommand('delete');
    expect(spans()).toBe('5-10');
  });
  it('cuts out a range', () => {
    at(3); runCommand('range-in');
    at(6); player.step(-1); runCommand('range-out');
    expect(state().range).toEqual({ start: 3, end: 6 });
    runCommand('range-delete');
    expect([spans(), state().range, player.state.frame]).toEqual(['0-3 3-7 7-12', null, 90]);
  });
  it('cuts a range and puts it back where it was', () => {
    s.commit('Pin', (p) => ops.setPinned(p, ['m'], true));
    s.setRange({ start: 3, end: 6 }); cutRange();
    expect([spans(), spans('a1'), player.state.frame]).toEqual(['0-3 3-7 7-12', '0-15', 90]);
    const copied = readClipboardText(clipboardText())!;
    paste(copied);
    expect([spans(), spans('a1'), project().audio.length, player.state.frame]).toEqual(['0-5 5-10 10-15', '0-15', 1, 180]);
  });
  it('keeps only the range, with the music and in one step', () => {
    s.commit('Pin', (p) => ops.setPinned(p, ['m'], true));
    s.setRange({ start: 3, end: 6 }); at(4);
    const steps = state().history.length, before = project();
    expect([getCommand('range-keep')!.title, runCommand('range-keep')]).toEqual(['Keep only this part', true]);
    expect([spans(), spans('a1'), state().range, player.state.frame, state().history.length]).toEqual(['0-2 2-3', '0-3', null, 30, steps + 1]);
    s.undo();
    expect(project()).toEqual(before);
    s.setRange({ start: 3, end: 6 }); s.commit('Lock', (p) => ops.setTrack(p, 'main', { locked: true }));
    runCommand('range-keep');
    expect([spans(), state().notices.at(-1)?.text]).toEqual(['0-5 5-10 10-15', expect.stringContaining('locked')]);
  });
});

describe('trimming the selected item to the playhead', () => {
  const said = () => state().notices.at(-1)?.text;
  const over = (o: Partial<Overlay> = {}): Overlay => ({ ...clip('o', 2), kind: 'media', track: 1, in: 2, out: 4, ...o });
  it('cuts it off, and never the clip below it', () => {
    load({ overlays: [over()] }); s.select(['o']);
    at(3); runCommand('trim-end');
    expect([spans('v1'), spans()]).toEqual(['2-3', '0-5 5-10 10-15']);
    s.undo(); runCommand('trim-start');
    expect([spans('v1'), player.state.frame]).toEqual(['3-4', 90]);
  });
  it('lets it grow up to the playhead', () => {
    load({ overlays: [over()] }); s.select(['o']);
    at(6); runCommand('trim-end');
    expect([spans('v1'), spans(), state().history.at(-1)!.label]).toEqual(['2-6', '0-5 5-10 10-15', 'Trim end']);
    at(1); runCommand('trim-start');
    expect(spans('v1')).toBe('1-6');
  });
  it('changes nothing and says why when that is not possible', () => {
    load({ overlays: [over({ in: 1, out: 3 }), over({ id: 'next', start: 8 })] });
    const before = project(), attempt = (ids: string[], t: number, id: string) => { s.select(ids); at(t); runCommand(id); expect(project()).toBe(before); return said(); };
    expect(attempt(['o'], 0, 'trim-start')).toContain('its file has no more');
    expect(attempt(['o'], 9, 'trim-end')).toContain('something else is in the way');
    expect(attempt(['o'], 1, 'trim-end')).toContain('begins after the playhead');
    expect(attempt(['o'], 6, 'trim-start')).toContain('ends before the playhead');
    expect(attempt(['o'], 4, 'trim-end')).toContain('already ends here');
    expect(attempt(['a'], 6, 'trim-end')).toContain('To trim the clip under the playhead, select nothing first');
    expect(attempt(['o', 'next'], 6, 'trim-end')).toContain('not over any of the selected items');
  });
});

describe('lining up by sound', () => {
  it('takes the main video for a single clip on top, but not for music', () => {
    const phone = mediaItem('P'), overlays: Overlay[] = [{ ...clip('o', 4), mediaId: 'P', kind: 'media', track: 1 }];
    load({ overlays }); s.setMedia([mediaItem('A'), phone, mediaItem('M', { type: 'audio', duration: 60, fps: null })]);
    const can = (...ids: string[]) => { s.select(ids); return getCommand('line-up')!.enabled(); };
    expect([can('o'), can('a'), can('a', 'o'), can()]).toEqual([true, false, true, false]);
    s.commit('Pin', (p) => ops.setPinned(p, ['m'], true));
    expect(can('m')).toBe(false);
    // The right place may be far away from where it was dropped.
    s.commit('Move', (p, c) => ops.moveItems(p, c, { ids: ['o'], time: 40 }).project);
    expect(can('o')).toBe(true);
  });

  describe('says what came of it', () => {
    /** Files of the same recording: their second 0 is this second of it. Listening itself has its own tests. */
    const recorded: Record<string, number> = { A: 0, P: 1 }, asked: string[] = [];
    class Listener {
      onmessage?: (e: { data: Answer }) => void;
      postMessage({ a, b }: Question) {
        asked.push(`${b.id} to ${a.id}`);
        const match = a.id in recorded && b.id in recorded ? { by: recorded[a.id] - recorded[b.id], at: 0, drift: 0 } : null;
        queueMicrotask(() => this.onmessage?.({ data: { match } }));
      }
      terminate() {}
    }
    beforeEach(() => { vi.stubGlobal('Worker', Listener); asked.length = 0; });
    afterEach(() => vi.unstubAllGlobals());
    /** Of the recording A 0-4 and 10-14 are left, with another scene between them. P 2-6 is A 3-7. */
    const rough = (from: number, start: number, main: Partial<Clip> = {}) => {
      load({ clips: [clip('a', 0, { in: 0, out: 4 }), clip('x', 4, { mediaId: 'X', in: 0, out: 4 }), clip('b', 8, { in: 10, out: 14, ...main })], overlays: [{ ...clip('o', start, { mediaId: 'P', in: from, out: from + 4 }), kind: 'media', track: 1 }] });
      s.setMedia([mediaItem('A'), mediaItem('X'), mediaItem('P'), mediaItem('Q'), mediaItem('M', { type: 'audio', duration: 60, fps: null })]);
      s.select(['o']);
    };
    const place = () => { const o = project().overlays![0] as Clip; return [o.start, o.in, o.out]; }, text = () => state().notices.at(-1)!.text;
    it('finds the piece with its moment, listening to the closest files first', async () => {
      for (const start of [1, 5, 9, 30]) {
        rough(2, start); await lineUpSelection(false);
        expect([place(), text(), state().selection.ids, state().history.length]).toEqual([[3, 2, 6], 'Lined up.', ['o'], 2]);
        await lineUpSelection(false);
        expect([place()[0], text(), state().history.length]).toEqual([3, 'Everything is in line already.', 2]);
      }
      asked.length = 0;
      rough(2, 30); await lineUpSelection(false);
      expect(asked).toEqual(['P to A']);
    });
    it('changes nothing when the moment was taken out of the video', async () => {
      rough(4, 5);
      const before = project();
      await lineUpSelection(false);
      expect([project() === before, state().selection.ids, text()]).toEqual([true, ['o'], 'This moment is not in the video, so P.mp4 stays where it was.']);
      rough(10, 5, { speed: 2, out: 18 }); await lineUpSelection(true);
      expect([place()[0], text()]).toEqual([5, 'This moment is not in the video, so P.mp4 stays where it was. Clips that are faster, slower or reversed were not compared.']);
    });
    it('names what has another sound', async () => {
      rough(2, 5); s.commit('Another file', (p) => ({ ...p, overlays: p.overlays!.map((o) => ({ ...o, mediaId: 'Q' })) }));
      await lineUpSelection(false);
      expect([asked, place()[0], text()]).toEqual([['Q to X', 'Q to A'], 5, 'Nothing in the main video has sound in common with Q.mp4, so nothing was moved. Both have to be recorded at the same time and place.']);
    });
  });
});

describe('editing', () => {
  it('copies and pastes at the playhead, again and again', () => {
    s.select(['b']); runCommand('copy');
    at(15); runCommand('paste'); runCommand('paste');
    expect([spans(), player.state.frame]).toEqual(['0-5 5-10 10-15 15-20 20-25', 750]);
  });
  it('cuts a clip with what lies over it, and pastes it back as it was', () => {
    load({ titles: [title('t', 6, 2), title('later', 11, 2)] });
    const names = () => project().titles.map((t) => `${t.text} ${t.start}-${t.end}`).sort(), before = names();
    s.select(['b']); at(5); runCommand('cut');
    expect([spans(), names(), state().history.length]).toEqual(['0-5 5-10', ['later 6-8'], 2]);
    runCommand('paste');
    expect([spans(), names(), state().selection.ids.length, state().history.length]).toEqual(['0-5 5-10 10-15', before, 1, 3]);
    s.undo(); s.undo();
    expect([names(), project().titles[0].id]).toEqual([before, 't']);
    // Copying takes only what is selected.
    s.select(['b']); runCommand('copy'); at(15); runCommand('paste');
    expect([spans(), names()]).toEqual(['0-5 5-10 10-15 15-20', before]);
  });
  it('pastes from another tab, but nothing that would break the project', () => {
    s.select(['b']); runCommand('copy');
    const text = clipboardText(), board = readClipboardText(text)!;
    expect(readClipboardText('hello')).toBeNull();
    at(15); paste(board);
    expect(project().clips).toHaveLength(4);
    const before = project();
    paste({ ...board, items: board.items.map((x) => ({ ...x, item: { ...x.item, volume: 'loud' } as never })) });
    expect([project() === before, state().notices.at(-1)?.kind]).toEqual([true, 'error']);
  });
  it('pastes attributes', () => {
    s.commit('Look', (p) => ops.setProps(p, ['a'], { volume: 0.5, radius: 0.2 }));
    s.select(['a']); runCommand('copy');
    s.select(['b', 'c']); runCommand('paste-attributes');
    expect(project().clips.map((c) => [c.volume, c.radius])).toEqual([[0.5, 0.2], [0.5, 0.2], [0.5, 0.2]]);
  });
  it('copies imported looks with the items and with their attributes, also to another project', () => {
    const luts = { own: { name: 'Own', size: 2, data: 'A'.repeat(32) } }, bare = project();
    s.commit('Look', (p) => ({ ...ops.setProps(p, ['a'], { lut: { id: 'own', amount: 1 } }), luts }));
    s.select(['a']); runCommand('copy');
    const text = clipboardText();
    s.loadProject({ ...bare, id: 'another' });
    at(15); paste(readClipboardText(text)!);
    expect([project().luts, project().clips.at(-1)?.lut?.id]).toEqual([luts, 'own']);
    s.undo();
    expect(project().luts).toBeUndefined();
    s.select(['b']); runCommand('paste-attributes');
    expect([project().luts, project().clips[1].lut?.id]).toEqual([luts, 'own']);
  });
  it('merges quick nudges', () => {
    s.select(['m']);
    for (let i = 0; i < 5; i++) runCommand('nudge-forward');
    expect([ops.findItem(project(), 'm')!.start, state().history.length]).toEqual([5 / 30, 2]);
  });
  it('says why the magnet does not let a clip move, and offers to turn it off', () => {
    s.select(['b']); runCommand('nudge-forward');
    expect([spans(), state().notices.at(-1)?.text]).toEqual(['0-5 5-10 10-15', expect.stringContaining('Click the edge')]);
    state().notices.at(-1)!.action!.run();
    runCommand('nudge-forward-10');
    expect(spans()).toBe('0-5 5.33-10.33 10.33-15');
  });
  it('turns the clip under the playhead off and on without a selection', () => {
    at(6); runCommand('toggle');
    expect(project().clips.map((c) => !!c.disabled)).toEqual([false, true, false]);
    expect(commandTitle(getCommand('toggle')!)).toBe('Turn on');
    runCommand('toggle');
    expect(project().clips.some((c) => c.disabled)).toBe(false);
  });
  it('selects a marker that is already there instead of adding one', () => {
    at(2); runCommand('add-marker'); runCommand('add-marker');
    expect([project().markers!.length, state().selection.marker]).toEqual([1, project().markers![0].id]);
    runCommand('delete');
    expect(project().markers ?? []).toHaveLength(0);
  });
  it('adds a transition at the nearest cut and deletes it as the selected thing', () => {
    at(9); runCommand('add-transition');
    expect(project().clips[2].transition?.type).toBe('dissolve');
    runCommand('delete');
    expect([project().clips.length, project().clips[2].transition]).toEqual([3, undefined]);
  });
  it('goes from cut to cut and from marker to marker', () => {
    at(6); runCommand('next-cut');
    expect(player.state.frame).toBe(300);
    runCommand('previous-cut'); runCommand('previous-cut');
    expect(player.state.frame).toBe(0);
    at(2); runCommand('add-chapter'); at(0); runCommand('next-marker');
    expect(player.state.frame).toBe(60);
  });
  it('gets faster with J and L, and turns round at normal speed', () => {
    const rates = ['play-forward', 'play-forward', 'play-forward', 'play-forward', 'play-forward', 'play-back', 'play-back'].map((id) => { runCommand(id); return player.state.rate; });
    expect(rates).toEqual([1, 2, 4, 8, 8, -1, -2]);
    runCommand('pause'); runCommand('play-forward');
    expect(player.state.rate).toBe(1);
    runCommand('pause');
  });
  it('plays the range only once', () => {
    at(3); runCommand('range-in'); at(6); runCommand('range-out'); runCommand('range-play');
    expect([player.state.frame, vi.mocked(player.setRange).mock.lastCall]).toEqual([90, [{ start: 90, end: 181 }]]);
    runCommand('pause');
    expect(vi.mocked(player.setRange).mock.lastCall).toEqual([null]);
  });
  it('backs out one thing at a time', () => {
    s.selectEdge('a', 'end'); runCommand('tool-blade');
    runCommand('cancel');
    expect([state().tool, state().selection.edge]).toEqual(['select', { id: 'a', edge: 'end' }]);
    runCommand('cancel');
    expect([state().selection.edge, state().selection.ids]).toEqual([null, ['a']]);
    runCommand('cancel');
    expect(state().selection.ids).toEqual([]);
  });
});

describe('edges by keyboard', () => {
  const edge = () => { const e = state().selection.edge; return e && `${e.id} ${e.edge}`; };
  it('are found from the playhead and gone through one by one', () => {
    at(5.4); runCommand('next-edge');
    expect([edge(), state().selection.ids, player.state.frame]).toEqual(['b cut', [], 150]);
    runCommand('next-edge'); runCommand('next-edge');
    expect([edge(), state().selection.ids, player.state.frame]).toEqual(['b end', ['b'], 299]);
    for (let i = 0; i < 9; i++) runCommand('previous-edge');
    expect(edge()).toBe('a start');
  });
  it('move by frames as one undo step, with the playhead on them', () => {
    at(5); s.selectEdge('b', 'cut');
    for (let i = 0; i < 3; i++) runCommand('nudge-forward');
    expect([spans(), player.state.frame, state().history.length, edge()]).toEqual(['0-5.1 5.1-10 10-15', 153, 2, 'b cut']);
    s.undo();
    expect([spans(), edge()]).toEqual(['0-5 5-10 10-15', 'b cut']);
    s.selectEdge('b', 'end'); at(1); runCommand('nudge-back-10');
    expect([spans(), player.state.frame]).toEqual(['0-5 5-9.67 9.67-14.67', 30]);
  });
  it('go to the playhead, the nearest one if none is chosen', () => {
    at(5.5); runCommand('extend-edge');
    expect([spans(), edge()]).toEqual(['0-5.5 5.5-10 10-15', 'b cut']);
    s.selectEdge('c', 'end'); at(12); runCommand('extend-edge');
    expect(spans()).toBe('0-5.5 5.5-10 10-12');
    s.selectEdge('c', 'start'); at(11); runCommand('extend-edge');
    expect([spans(), player.state.frame]).toEqual(['0-5.5 5.5-10 10-11', 300]);
  });
  it('say when the file has no more', () => {
    s.selectEdge('c', 'end');
    for (let i = 0; i < 40; i++) runCommand('nudge-forward-10');
    expect([state().notices.at(-1)?.text, edge()]).toEqual([expect.stringContaining('cannot go further'), 'c end']);
  });
  it('are forgotten with their item, and not chosen on a locked track', () => {
    s.selectEdge('b', 'cut'); s.commit('Delete', (p, c) => ops.deleteItems(p, { ...c, magnet: false }, ['a']));
    expect(edge()).toBeNull();
    s.commit('Lock', (p) => ops.setTrack(p, 'main', { locked: true }));
    s.selectEdge('c', 'end');
    expect(edge()).toBeNull();
  });
});

describe('what stays in place', () => {
  it('is switched for sounds and titles, not for clips', () => {
    s.select(['a']);
    expect(getCommand('pin')!.enabled()).toBe(false);
    s.select(['m']); runCommand('pin');
    expect([ops.findItem(project(), 'm')!.item, getCommand('pin')!.checked!(), state().history.at(-1)!.label]).toEqual([{ ...music, pinned: true }, true, 'Keep sound in place']);
    s.commit('Trim', (p, c) => ops.trimStart(p, c, 'a', 2));
    expect([spans('a1'), spans()]).toEqual(['0-15', '0-3 3-8 8-13']);
    runCommand('pin');
    expect(ops.findItem(project(), 'm')!.item).toEqual(music);
  });
});

describe('freezing a picture', () => {
  const still = () => mediaItem('still', { type: 'image', duration: null });
  it('holds the frame that was chosen, wherever it is once the picture is ready, and only once', async () => {
    let ready = (_: ReturnType<typeof still>) => {};
    const make = vi.spyOn(api, 'makeStill').mockImplementation(() => new Promise((ok) => { ready = ok; }));
    at(6); s.select(['b']); runCommand('freeze'); runCommand('freeze');
    expect([make.mock.calls, getCommand('freeze')!.enabled(), pendingPlaces().map((p) => p.time)]).toEqual([[['A', 3]], false, [6]]);
    s.commit('Delete clip', (p, c) => ops.deleteItems(p, c, ['a']));
    ready(still());
    await vi.waitFor(() => expect(spans()).toBe('0-1 1-3 3-7 7-12'));
    expect([project().clips[1].mediaId, project().clips[2].in, pendingPlaces(), getCommand('freeze')!.enabled()]).toEqual(['still', 3, [], true]);
    at(4); runCommand('freeze');
    s.commit('Delete clip', (p, c) => ops.deleteItems(p, c, p.clips.map((x) => x.id)));
    ready(still());
    await vi.waitFor(() => expect(state().notices.at(-1)?.text).toContain('Nothing was frozen'));
    expect(project().clips).toEqual([]);
  });
});
