// The store: history, drags, merged steps and selection.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import * as s from '../src/client/state/store';
import * as ops from '../src/client/edit/ops';
import { typingMoves } from '../src/client/ui/lib/typing';
import { emptyProject, mediaItem } from './state-fake';
import type { Clip, ExportJob } from '../src/shared/types';

vi.mock('../src/client/ui/lib/typing', () => ({ typingMoves: vi.fn(() => null) }));
const clip = (id: string, start: number, o: Partial<Clip> = {}): Clip => ({ id, mediaId: 'A', start, in: 0, out: 2, volume: 1, fadeIn: 0, fadeOut: 0, ...o });
const state = () => s.useEditor.getState();
const project = () => s.getProject()!;
const labels = () => state().history.map((h) => h.label);

beforeEach(() => {
  s.resetEditor();
  s.setMedia([mediaItem('A')]);
  s.loadProject(emptyProject({ clips: [clip('a', 0), clip('b', 2), clip('c', 4)] }));
});

describe('history', () => {
  it('undoes and redoes with the selection of each step', () => {
    s.select(['b']);
    s.commit('Delete', (p, ctx) => ops.deleteItems(p, ctx, ['b']));
    expect(state().selection.ids).toEqual([]);
    s.select(['c']);
    s.undo();
    expect([project().clips.length, state().selection.ids, state().selection.primary]).toEqual([3, ['b'], 'b']);
    s.redo();
    expect([project().clips.length, state().selection.ids]).toEqual([2, ['c']]);
  });

  it('covers project settings', () => {
    s.commit('Change format', (p, ctx) => ops.setProjectSize(p, 1080, 1920, ctx.media));
    s.undo();
    expect(project().width).toBe(1920);
  });

  it('jumps to any step and drops what could be redone after a new change', () => {
    for (let i = 0; i < 5; i++) s.commit(`Step ${i}`, (p) => ops.setProject(p, { name: `n${i}` }));
    s.jumpTo(2);
    expect(project().name).toBe('n1');
    s.commit('New', (p) => ops.setProject(p, { name: 'new' }));
    expect(labels()).toEqual(['Opened', 'Step 0', 'Step 1', 'New']);
    expect([s.canUndo(), s.canRedo()]).toEqual([true, false]);
  });

  it('keeps at least 300 steps', () => {
    for (let i = 0; i < 700; i++) s.commit('Rename', (p) => ops.setProject(p, { name: `n${i}` }));
    for (let i = 0; i < 300; i++) s.undo();
    expect(project().name).toBe('n399');
    expect(state().history.length).toBe(s.MAX_HISTORY);
  });

  it('makes no step out of a change that changes nothing', () => {
    expect(s.commit('Delete', (p, ctx) => ops.deleteItems(p, ctx, ['nope']))).toBe(false);
    expect(labels()).toEqual(['Opened']);
  });

  it('merges quick repeats with the same key, and only those', () => {
    vi.useFakeTimers({ now: 1000 });
    const type = (n: string, coalesce = 'name') => s.commit('Rename', (p) => ops.setProject(p, { name: n }), { coalesce });
    type('a'); type('ab'); type('abc');
    expect([labels().length, project().name]).toEqual([2, 'abc']);
    vi.advanceTimersByTime(1500);
    type('abcd');
    type('x', 'other');
    expect(labels().length).toBe(4);
    s.undo(); s.undo(); s.undo();
    expect(project().name).toBe('Test');
    vi.useRealTimers();
  });

  describe('typing that is taken back in its field', () => {
    const write = (text: string) => s.commit('Add title', (p) => ({ ...p, titles: [{ ...ops.addTitle(p, s.editCtx(), { time: 0 }).project.titles[0], id: 't', text }] }), { coalesce: 'title', within: Infinity });
    /** The field takes back, or brings back, what was typed. */
    const move = (way: 'undo' | 'redo', text: string) => { vi.mocked(typingMoves).mockReturnValueOnce(way); write(text); };
    const text = () => project().titles[0]?.text;
    beforeEach(() => { write('Your text'); write('My'); write('My boat'); });

    it('can be brought back after the title is gone, and its field with it', () => {
      const typed = project();
      expect(labels()).toEqual(['Opened', 'Add title']);
      move('undo', 'My'); move('undo', 'Your text');
      expect([text(), state().historyIndex]).toEqual(['Your text', 1]);
      s.undo();
      expect([text(), s.canUndo()]).toEqual([undefined, false]);
      s.redo(); s.redo(); s.redo();
      expect([project() === typed, s.canRedo()]).toEqual([true, false]);
      s.undo(); s.undo(); s.undo();
      expect(text()).toBeUndefined();
    });
    it('is one step again once the field has brought it back, and gone when something else is typed', () => {
      move('undo', 'My'); move('undo', 'Your text'); move('redo', 'My');
      expect([text(), labels().length, s.canRedo()]).toEqual(['My', 3, true]);
      move('redo', 'My boat');
      expect([text(), labels(), s.canRedo()]).toEqual(['My boat', ['Opened', 'Add title'], false]);
      move('undo', 'My');
      write('My house');
      expect([text(), labels(), s.canRedo()]).toEqual(['My house', ['Opened', 'Add title'], false]);
    });
    it('gets what somebody else did meanwhile', () => {
      move('undo', 'Your text');
      s.takeIn(ops.setProps(project(), ['a'], { volume: 0.5 }));
      s.undo(); s.redo(); s.redo();
      expect([text(), project().clips[0].volume, s.canRedo()]).toEqual(['My boat', 0.5, false]);
    });
  });
});

describe('temporary changes', () => {
  const quiet = () => s.update((p) => ops.setProps(p, ['a'], { volume: 0 }));
  it('are never kept, whatever ends them', () => {
    const before = project();
    s.begin('Compare', { temporary: true });
    quiet();
    expect([project().clips[0].volume, s.committedProject()]).toEqual([0, before]);
    s.select(['b']);
    s.end();
    expect([project(), labels(), state().gesture, state().selection.ids]).toEqual([before, ['Opened'], null, ['b']]);
    s.begin('Compare', { temporary: true });
    quiet();
    s.commit('Rename', (p) => ops.setProject(p, { name: 'x' }));
    expect([project().clips[0].volume, project().name, labels()]).toEqual([1, 'x', ['Opened', 'Rename']]);
  });
});

describe('drags', () => {
  const drag = (time: number) => s.update((p, ctx) => ops.moveItems(p, ctx, { ids: ['a'], time }));

  it('is one step however many updates it has, and never adds up', () => {
    s.select(['a']);
    s.begin('Move clip');
    drag(1); drag(3); drag(5.9);
    expect(labels().length).toBe(1);
    s.end();
    expect([labels(), project().clips.map((c) => c.id), state().selection.ids]).toEqual([['Opened', 'Move clip'], ['b', 'c', 'a'], ['a']]);
    s.undo();
    expect([project().clips.map((c) => c.id), state().selection.ids]).toEqual([['a', 'b', 'c'], ['a']]);
  });
  it('leaves nothing behind when it is cancelled, by itself or by undo', () => {
    const before = project();
    s.begin('Move clip'); drag(5); s.cancel();
    expect([project() === before, labels().length]).toEqual([true, 1]);
    s.begin('Move clip'); drag(5); s.undo();
    expect([project() === before, state().gesture]).toEqual([true, null]);
  });
  it('makes no step when it ends where it began', () => {
    s.begin('Move clip'); drag(5); drag(0); s.end();
    expect(labels().length).toBe(1);
  });
  it('is finished by another change', () => {
    s.begin('Move clip'); drag(5);
    s.commit('Rename', (p) => ops.setProject(p, { name: 'x' }));
    expect(labels()).toEqual(['Opened', 'Move clip', 'Rename']);
  });
});

describe('selection', () => {
  it('replaces, adds and toggles', () => {
    s.select(['a']); s.select(['b'], { mode: 'add' });
    expect([state().selection.ids, state().selection.primary]).toEqual([['a', 'b'], 'b']);
    s.select(['b'], { mode: 'toggle' });
    expect([state().selection.ids, state().selection.primary]).toEqual([['a'], 'a']);
    s.select(['c'], { mode: 'toggle' });
    expect(state().selection.ids).toEqual(['a', 'c']);
  });
  it('takes linked items along, unless that is turned off', () => {
    s.commit('Detach', (p, ctx) => ops.detachAudio(p, ctx, ['a']));
    const sound = project().audio[0].id;
    s.select(['a']);
    expect([...state().selection.ids].sort()).toEqual(['a', sound].sort());
    expect(state().selection.primary).toBe('a');
    s.select(['a'], { mode: 'toggle' });
    expect(state().selection.ids).toEqual([]);
    s.setUi({ linked: false });
    s.select(['a']);
    expect(state().selection.ids).toEqual(['a']);
  });
  it('leaves out locked tracks', () => {
    s.commit('Lock', (p) => ops.setTrack(p, 'main', { locked: true }));
    s.selectAll();
    expect(state().selection.ids).toEqual([]);
  });
  it('knows transitions, keyframes and markers, and forgets them when they are gone', () => {
    s.commit('Transition', (p) => ops.setTransition(p, ['b'], { type: 'dissolve', duration: 0.5 }));
    s.selectTransition('b');
    s.commit('Remove', (p) => ops.setTransition(p, ['b'], null));
    expect(state().selection.transition).toBeNull();
    s.commit('Keyframe', (p) => ops.addKeyframe(p, ['a'], 'opacity', 1));
    s.selectKeyframe('a', 'opacity', 1);
    expect([state().selection.ids, state().selection.keyframe?.t]).toEqual([['a'], 1]);
    s.undo();
    expect(state().selection.keyframe).toBeNull();
  });
});

describe('what arrives by itself', () => {
  const arrive = (late: s.Moment, coalesce?: string) => s.commit('Add file', (p, ctx) => ops.addMedia(p, ctx, { mediaIds: ['A'], time: 6 }), { late, ...(coalesce ? { coalesce, within: Infinity } : {}) });
  it('is selected when nobody has done anything since, one file after the other', () => {
    s.select(['a']);
    const late = s.moment();
    arrive(late, 'k');
    const first = state().selection.ids;
    arrive(late, 'k');
    expect(first).toHaveLength(1);
    expect(first).not.toEqual(['a']);
    expect(state().selection.ids).not.toEqual(first);
    expect(labels()).toEqual(['Opened', 'Add file']);
  });
  it.each<[string, () => unknown]>([
    ['selected something', () => s.select(['b'])],
    ['selected the same again after something else', () => { s.select(['c']); s.select(['b']); }],
    ['changed something', () => { s.select(['b']); s.commit('Mute', (p) => ops.setProps(p, ['b'], { muted: true })); }],
    ['moved something', () => { s.select(['b']); s.begin('Move'); s.update((p) => ops.setProps(p, ['b'], { volume: 0.5 })); s.end(); }],
    ['taken something back', () => { s.select(['b']); s.commit('Mute', (p) => ops.setProps(p, ['b'], { muted: true })); s.undo(); }],
    ['taken another tool', () => { s.select(['b']); s.setTool('blade'); }],
  ])('leaves the selection alone when the person has %s', (_, act) => {
    s.select(['a']);
    const late = s.moment();
    act();
    const { selection, tool } = state(), clips = project().clips.length;
    arrive(late);
    expect(project().clips).toHaveLength(clips + 1);
    expect([state().selection, state().tool]).toEqual([selection, tool]);
    s.undo();
    expect(project().clips).toHaveLength(clips);
    expect(state().selection.ids).toEqual(['b']);
  });
  it('does not take what others change for something the person did', () => {
    const late = s.moment();
    s.takeIn({ ...ops.deleteItems(project(), s.editCtx(), ['c']), version: 2 });
    arrive(late);
    expect(state().selection.ids).toHaveLength(1);
  });
});

describe('the media list', () => {
  it('puts files where they belong', () => {
    s.putMedia(mediaItem('C')); s.putMedia(mediaItem('B'), 'C');
    expect(state().mediaOrder).toEqual(['A', 'B', 'C']);
    s.putMedia(mediaItem('A', { name: 'new' }));
    expect([state().mediaOrder, state().media.A.name]).toEqual([['A', 'B', 'C'], 'new']);
    s.dropMedia(['B']);
    expect(s.mediaList().map((m) => m.id)).toEqual(['A', 'C']);
  });
});

describe('exports', () => {
  it('never go back when an older answer comes later', () => {
    const job = (status: ExportJob['status'], progress = 0) => ({ id: 'e', projectId: 'p1', status, progress }) as ExportJob;
    s.putExport(job('running', 0.5));
    s.putExport(job('queued'));
    s.putExport(job('running', 0.4));
    expect(state().exports.e.progress).toBe(0.5);
    s.putExport(job('done', 1));
    s.putExport(job('running', 0.9));
    expect([state().exports.e.status, s.isExportOver(state().exports.e)]).toEqual(['done', true]);
  });
});
