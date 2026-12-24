// Items that are worked on while the playhead stands in their entrance: the paused picture shows them whole.
import { beforeEach, describe, expect, it } from 'vitest';
import { followWork, forgetWhole, showWhole, shownProject } from '../src/client/engine/whole';
import type { EditorState } from '../src/client/state/store';
import type { Overlay, Project, Title } from '@shared/types';

const title = (o: Partial<Title> = {}): Title => ({ id: 't', text: 'Hello', start: 0, end: 4, track: 2, animIn: { type: 'fade', duration: 1 }, fadeOut: 0.5, animLoop: { type: 'pulse', duration: 1 }, ...o } as Title);
const shape = (o: Partial<Overlay> = {}): Overlay => ({ id: 'o', kind: 'shape', shape: { type: 'rect', w: 0.2, h: 0.2, fill: '#ffffff' }, start: 0, in: 0, out: 4, volume: 1, fadeIn: 1, fadeOut: 0, track: 1, ...o } as Overlay);
const project = (t = title(), o = shape()): Project => ({ id: 'p', version: 1, name: 'n', width: 1920, height: 1080, fps: 30, clips: [], audio: [], titles: [t], overlays: [o] });
const state = (p: Project, ids: string[] = ['t']) => ({ project: p, selection: { ids, primary: ids[0] ?? null } }) as unknown as EditorState;
const shown = (p: Project) => shownProject(p).titles[0];

describe('items shown whole', () => {
  beforeEach(() => { forgetWhole(); });
  const was = project();

  it('takes the entrance, the exit and the fades away, and nothing else', () => {
    const now = project(title({ x: 0.3 }));
    expect(followWork(state(now), state(was), true)).toBe(true);
    expect(shown(now)).toMatchObject({ x: 0.3, text: 'Hello', animLoop: { type: 'pulse' } });
    expect([shown(now).animIn, shown(now).fadeOut]).toEqual([undefined, undefined]);
    expect(now.titles[0].animIn).toBeTruthy();
    // What was not touched stays as it really is.
    expect(shownProject(now).overlays![0].fadeIn).toBe(1);
  });
  it('is the same object while nothing changes, so nothing is drawn or worked out twice', () => {
    expect(shownProject(was)).toBe(was);
    showWhole(['t']);
    expect(shownProject(was)).toBe(shownProject(was));
  });
  it('shows the real picture when the entrance itself is changed, or the times', () => {
    showWhole(['t']);
    for (const change of [{ animIn: { type: 'rise', duration: 2 } }, { end: 6 }] as Partial<Title>[]) {
      showWhole(['t']);
      const now = project(title(change));
      expect(followWork(state(now), state(was), true)).toBe(true);
      expect(shownProject(now)).toBe(now);
    }
  });
  it('ends when something else is selected, and does not begin while playing', () => {
    showWhole(['t']);
    expect(followWork(state(was, ['o']), state(was), true)).toBe(true);
    expect(shownProject(was)).toBe(was);
    const now = project(title({ x: 0.3 }));
    expect(followWork(state(now), state(was), false)).toBe(false);
    expect(shownProject(now)).toBe(now);
  });
  it('starts with something that was just added', () => {
    const before = { ...was, titles: [] };
    followWork(state(was), state(before, []), true);
    expect(shown(was).animIn).toBeUndefined();
  });
  it('stops loops for writing', () => {
    showWhole(['t'], true);
    expect(shown(was).animLoop).toBeUndefined();
  });
});
