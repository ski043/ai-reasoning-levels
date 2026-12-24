// What each edit does, on small timelines that can be checked by hand. 30 fps unless a test says otherwise.
import { describe, expect, it } from 'vitest';
import { anyEnd, itemEnd, projectDuration, propAt, compileProject, sceneAt } from '@shared/timing';
import type { AudioItem, Clip, Overlay, Project, Title } from '@shared/types';
import * as ops from '../src/client/edit/ops';
import { clip, get, media, near, off, on, over, project, show, sound, three, title, valid } from './edit-kit';

describe('adding media', () => {
  it('takes size and frame rate from the first video in an untouched project', () => {
    const { project: p, select } = ops.addMedia(project(), on, { mediaIds: ['B'] });
    expect([p.width, p.height, p.fps]).toEqual([1080, 1920, 29.97]);
    expect(p.clips.map((c) => c.id)).toEqual(select);
    valid(p);
  });
  it('keeps a format that was chosen, and the default for pictures and sounds', () => {
    expect(ops.addMedia(project({ width: 1080, height: 1920 }), on, { mediaIds: ['A'] }).project.width).toBe(1080);
    expect(ops.addMedia(project(), on, { mediaIds: ['P'] }).project.width).toBe(1920);
    expect(ops.addMedia(project({ titles: [title('t', 0, 1)] }), on, { mediaIds: ['B'] }).project.width).toBe(1920);
  });
  it('appends without a time and inserts at the nearest cut with one', () => {
    expect(show(ops.addMedia(three(), on, { mediaIds: ['S'] }).project)).toMatch(/c3 8-10 \| \w+ 10-12$/);
    expect(show(ops.addMedia(three(), on, { mediaIds: ['S'], time: 5.9 }).project)).toMatch(/^c1 0-5 \| \w+ 5-7 \| c2 7-10 \| c3 10-12$/);
  });
  it('splits the clip under the playhead when asked to', () => {
    expect(show(valid(ops.addMedia(three(), on, { mediaIds: ['S'], time: 6, mode: 'insert', cut: true }).project))).toMatch(/^c1 0-5 \| c2 5-6 \| \w+ 6-8 \| \w+ 8-10 \| c3 10-12$/);
  });
  it('overwrites when the magnet is off', () => {
    expect(show(valid(ops.addMedia(three(), off, { mediaIds: ['S'], time: 4 }).project))).toMatch(/^c1 0-4 \| \w+ 4-6 \| c2 6-8 \| c3 8-10$/);
    expect(show(valid(ops.addMedia(three(), off, { mediaIds: ['S'], time: 1 }).project))).toMatch(/^c1 0-1 \| \w+ 1-3 \| \w+ 3-5 \| c2 5-8 \| c3 8-10$/);
  });
  it('puts sounds on sound tracks and finds a free one', () => {
    const p = ops.addMedia(three({ audio: [sound('m', 0, 10)] }), on, { mediaIds: ['M'], time: 3 }).project;
    expect(show(p, 'a1')).toBe('m 0-10');
    expect(show(p, 'a2')).toMatch(/ 3-63$/);
  });
  it('lays connected pictures over the clip but under a title', () => {
    const p = valid(ops.addMedia(three({ titles: [title('t', 1, 3)] }), on, { mediaIds: ['S'], time: 2, mode: 'connect' }).project);
    expect(show(p, 'v1')).toMatch(/ 2-4$/);
    expect(show(p, 'v2')).toBe('t 1-4');
  });
  it('uses the sound of a video on a sound track', () => {
    const p = ops.addMedia(three(), on, { mediaIds: ['A'], time: 0, track: 'a1' }).project;
    expect(show(p, 'a1')).toMatch(/ 0-20$/);
    expect(p.clips).toHaveLength(3);
  });
  it('keeps image rules: in is 0, out the length', () => {
    const c = ops.addMedia(three(), on, { mediaIds: ['P'], imageLength: 2.5 }).project.clips.at(-1)!;
    expect([c.in, c.out]).toEqual([0, 2.5]);
  });
});

describe('moving', () => {
  it('reorders with the magnet on and carries what lies above', () => {
    const p = three({ titles: [title('t', 5.5, 1)], markers: [{ id: 'm', t: 6, name: '' }], audio: [sound('late', 12, 3)] });
    const q = valid(ops.moveItems(p, on, { ids: ['c2'], time: 0 }).project);
    expect(show(q)).toBe('c2 0-3 | c1 3-8 | c3 8-10');
    expect(show(q, 'v1')).toBe('t 0.5-1.5');
    expect(q.markers![0].t).toBeCloseTo(1);
    // Nothing on the main track lies under it, so it stays.
    expect(show(q, 'a1')).toBe('late 12-15');
  });
  it('returns the very same project when a clip is dropped where it was', () => {
    const p = ops.normaliseProject(three({ titles: [title('t', 4, 3, 1, { caption: true })] }));
    expect(ops.moveItems(p, on, { ids: ['c2'], time: 5.2 }).project).toBe(p);
    expect(ops.trimEnd(p, on, 'c2', 8)).toBe(p);
    expect(ops.closeGaps(p, on)).toBe(p);
  });
  it('overwrites with the magnet off and leaves gaps', () => {
    expect(show(valid(ops.moveItems(three(), off, { ids: ['c3'], time: 4 }).project))).toBe('c1 0-4 | c3 4-6 | c2 6-8');
    expect(show(valid(ops.moveItems(three(), off, { ids: ['c1'], time: 12 }).project))).toBe('c2 5-8 | c3 8-10 | c1 12-17');
  });
  it('lifts a clip to an upper track and closes up', () => {
    const q = valid(ops.moveItems(three(), on, { ids: ['c1'], time: 1, track: 'v1' }).project);
    expect(show(q)).toBe('c2 0-3 | c3 3-5');
    expect(show(q, 'v1')).toBe('c1 1-6');
    expect(get<Overlay>(q, 'c1').kind).toBe('media');
  });
  it('puts an overlay into the main track, but not a title', () => {
    const p = three({ overlays: [over('o', 1, 2)], titles: [title('t', 1, 1, 2)] });
    expect(show(valid(ops.moveItems(p, on, { ids: ['o'], time: 5, track: 'main' }).project))).toBe('c1 0-5 | o 5-7 | c2 7-10 | c3 10-12');
    expect(show(valid(ops.moveItems(p, on, { ids: ['t'], time: 6, track: 'main' }).project), 'v1')).toBe('o 1-3 | t 6-7');
  });
  it('goes to the nearest free track instead of covering something', () => {
    const p = three({ overlays: [over('o1', 0, 4), over('o2', 6, 2)] });
    const q = valid(ops.moveItems(p, on, { ids: ['o2'], time: 2 }).project);
    expect(show(q, 'v1')).toBe('o1 0-4');
    expect(show(q, 'v2')).toBe('o2 2-4');
  });
  it('opens a new track between others', () => {
    const p = three({ overlays: [over('o1', 0, 4), over('o2', 0, 4, 2)], tracks: { v2: { name: 'B-roll' } } });
    const q = valid(ops.moveItems(p, on, { ids: ['o1'], time: 1, track: 'v2', newTrack: true }).project);
    expect(show(q, 'v2')).toBe('o1 1-5');
    expect(show(q, 'v3')).toBe('o2 0-4');
    expect(q.tracks).toEqual({ v3: { name: 'B-roll' } });
  });
  it('copies with alt and keeps the original', () => {
    const { project: q, select } = ops.moveItems(three(), on, { ids: ['c1'], time: 10, copy: true });
    expect(show(q)).toBe(`c1 0-5 | c2 5-8 | c3 8-10 | ${select[0]} 10-15`);
  });
  it('keeps distances when several items move, and stops at 0', () => {
    const p = project({ overlays: [over('o1', 2, 2), over('o2', 5, 2, 2)] });
    const q = valid(ops.moveItems(p, on, { ids: ['o1', 'o2'], primary: 'o2', time: 1 }).project);
    expect([show(q, 'v1'), show(q, 'v2')]).toEqual(['o1 0-2', 'o2 3-5']);
  });
  it('leaves locked tracks alone, also while the rest ripples', () => {
    const p = three({ audio: [sound('m', 6, 3)], titles: [title('t', 6, 1)], tracks: { a1: { locked: true } } });
    const q = valid(ops.deleteItems(p, on, ['c1', 'm']));
    expect([show(q), show(q, 'a1'), show(q, 'v1')]).toEqual(['c2 0-3 | c3 3-5', 'm 6-9', 't 1-2']);
  });
  it('swaps neighbours', () => {
    expect(show(ops.moveClipBy(three(), on, 'c1', 1))).toBe('c2 0-3 | c1 3-8 | c3 8-10');
    expect(show(ops.moveClipBy(three(), on, 'c3', -1))).toBe('c1 0-5 | c3 5-7 | c2 7-10');
  });
  it('changes what is in front', () => {
    const p = project({ overlays: [over('a', 0, 4, 1), over('b', 0, 4, 2), over('c', 0, 4, 3)] });
    const order = (q: Project) => ['a', 'b', 'c'].sort((x, y) => get<Overlay>(q, x).track - get<Overlay>(q, y).track).join('');
    expect(order(valid(ops.arrange(p, on, 'a', 'front')))).toBe('bca');
    expect(order(valid(ops.arrange(p, on, 'a', 'forward')))).toBe('bac');
    expect(order(valid(ops.arrange(p, on, 'c', 'back')))).toBe('cab');
    expect(ops.arrange(p, on, 'c', 'front')).toBe(p);
  });
});

describe('trimming', () => {
  it('ripples with the magnet on', () => {
    const p = three({ titles: [title('t', 9, 1)] });
    const q = valid(ops.trimEnd(p, on, 'c1', 3));
    expect([show(q), show(q, 'v1')]).toEqual(['c1 0-3 | c2 3-6 | c3 6-8', 't 7-8']);
    const s = valid(ops.trimStart(p, on, 'c2', 6));
    expect([show(s), get(s, 'c2').in, show(s, 'v1')]).toEqual(['c1 0-5 | c2 5-7 | c3 7-9', 3, 't 8-9']);
    const longer = valid(ops.trimStart(p, on, 'c2', 4));
    expect([show(longer), get(longer, 'c2').in]).toEqual(['c1 0-5 | c2 5-9 | c3 9-11', 1]);
  });
  it('stops at the file, at one frame and at neighbours', () => {
    expect(get(ops.trimStart(three(), on, 'c1', -9), 'c1').in).toBe(0);
    expect(get(ops.trimEnd(three(), on, 'c3', 99), 'c3').out).toBe(20);
    expect(near(anyEnd(get(ops.trimEnd(three(), on, 'c3', 0), 'c3')))).toBe(near(8 + 1 / 30));
    expect(show(ops.trimEnd(three(), off, 'c1', 7))).toBe('c1 0-5 | c2 5-8 | c3 8-10');
    expect(show(ops.trimStart(three(), off, 'c2', 6))).toBe('c1 0-5 | c2 6-8 | c3 8-10');
  });
  it('counts speed and direction', () => {
    const p = project({ clips: [clip('c', 0, 4, { speed: 2 })] });
    expect(itemEnd(get(p, 'c'))).toBe(2);
    expect(get(ops.trimEnd(p, on, 'c', 99), 'c').out).toBe(20);
    expect(itemEnd(get(ops.trimEnd(p, on, 'c', 99), 'c'))).toBeCloseTo(9);
    const back = project({ clips: [clip('c', 0, 4, { reverse: true })] });
    const cut = get(ops.trimStart(back, off, 'c', 1), 'c');
    expect([cut.start, cut.in, cut.out]).toEqual([1, 2, 5]);
  });
  it('keeps values of keyframes in place when the start moves', () => {
    const p = project({ clips: [clip('c', 0, 4, { keyframes: { scale: [{ t: 0, v: 1 }, { t: 4, v: 5 }] } })] });
    const q = ops.trimStart(p, off, 'c', 1);
    expect(propAt(get(q, 'c'), 'scale', 0, 1)).toBeCloseTo(2);
  });
  it('trims detached sound along with its picture', () => {
    const p = ops.detachAudio(three(), on, ['c2']).project, id = p.audio[0].id;
    const q = valid(ops.trimStart(p, on, 'c2', 6));
    expect([get(q, 'c2').in, get(q, id).in, get(q, id).start]).toEqual([3, 3, 5]);
    expect(get(ops.trimStart(p, on, 'c2', 6, { solo: true }), id).in).toBe(2);
  });
  it('trims to the playhead', () => {
    const p = three({ titles: [title('t', 1, 4)] });
    expect(show(valid(ops.trimToTime(p, on, 2, 'start')))).toBe('c1 0-3 | c2 3-6 | c3 6-8');
    expect(show(valid(ops.trimToTime(p, on, 2, 'end')))).toBe('c1 0-2 | c2 2-5 | c3 5-7');
    const both = valid(ops.trimToTime(p, on, 2, 'start', ['c1', 't']));
    expect([show(both), show(both, 'v1')]).toEqual(['c1 0-3 | c2 3-6 | c3 6-8', 't 0-3']);
  });
  it('rolls, slips and slides without changing the length', () => {
    const rolled = valid(ops.rollCut(three(), on, 'c2', 6));
    expect([show(rolled), get(rolled, 'c2').in]).toEqual(['c1 0-6 | c2 6-8 | c3 8-10', 3]);
    const slipped = valid(ops.slip(three(), on, 'c2', 1));
    expect([show(slipped), get(slipped, 'c2').in, get(slipped, 'c2').out]).toEqual([show(three()), 3, 6]);
    expect(get(ops.slip(three(), on, 'c2', -9), 'c2').in).toBe(0);
    const slid = valid(ops.slide(three(), on, 'c2', 5.5));
    expect([show(slid), get(slid, 'c3').in, get(slid, 'c2').in]).toEqual(['c1 0-5.5 | c2 5.5-8.5 | c3 8.5-10', 2.5, 2]);
  });
});

describe('splitting and removing', () => {
  it('divides fades, animations, keyframes and transitions', () => {
    const p = project({ clips: [clip('a', 0, 4), clip('c', 4, 4, {
      fadeIn: 0.5, fadeOut: 1, animIn: { type: 'zoom', duration: 0.5 }, animOut: { type: 'fade', duration: 0.5 }, transition: { type: 'dissolve', duration: 1 },
      keyframes: { x: [{ t: 0, v: 0, ease: 'easeInOut' }, { t: 4, v: 1 }] },
    })] });
    const { project: q, select } = ops.splitAt(p, on, 6);
    const l = get(valid(q), 'c'), r = get(q, select[0]);
    expect([l.fadeIn, l.fadeOut, r.fadeIn, r.fadeOut]).toEqual([0.5, 0, 0, 1]);
    expect([!!l.animIn, !!l.animOut, !!r.animIn, !!r.animOut]).toEqual([true, false, false, true]);
    expect([!!l.transition, !!r.transition]).toEqual([true, false]);
    for (const t of [0.3, 1, 1.9]) expect(propAt(l, 'x', t, 0)).toBeCloseTo(propAt(get(p, 'c'), 'x', t, 0), 9);
    for (const t of [0.1, 1, 1.9]) expect(propAt(r, 'x', t, 0)).toBeCloseTo(propAt(get(p, 'c'), 'x', 2 + t, 0), 9);
  });
  it('shows exactly the same pictures after any split', () => {
    const lookup = on.media;
    const p = project({ fps: 29.97, clips: [clip('a', 0, 5.005, { speed: 1.7, mediaId: 'B' }), clip('b', 2.944, 4.004, { reverse: true })].map((c) => c) });
    const start = ops.setSpeed(p, on, ['a'], 1.3);
    const cut = ops.splitAtTimes(ops.splitAtTimes(start, on, 'a', [0.7, 1.33, 2.8]).project, on, 'b', [4.5, 5.1]).project;
    const frames = (q: Project) => { const cp = compileProject(q); return Array.from({ length: cp.frames }, (_, n) => { const m = sceneAt(cp, n, lookup).main; return m.type === 'clip' ? `${m.clip.item.mediaId} ${m.clip.sourceTime!.toFixed(6)}` : m.type; }); };
    expect(cut.clips.length).toBeGreaterThan(start.clips.length + 3);
    expect(frames(cut)).toEqual(frames(start));
  });
  it('splits the clip, the selection or everything', () => {
    const p = three({ audio: [sound('m', 0, 10)], titles: [title('t', 1, 3)] });
    const count = (q: Project) => [q.clips.length, q.audio.length, q.titles.length];
    expect(count(ops.splitAt(p, on, 2).project)).toEqual([4, 1, 1]);
    expect(count(ops.splitAt(p, on, 2, ['t']).project)).toEqual([3, 1, 2]);
    expect(count(ops.splitAt(p, on, 2, 'all').project)).toEqual([4, 2, 2]);
    expect(ops.splitAt(p, on, 5).project.clips).toHaveLength(3);
  });
  it('keeps halves of picture and detached sound linked pairwise', () => {
    const p = ops.detachAudio(three(), on, ['c1']).project;
    const { project: q, select } = ops.splitAt(p, on, 2);
    const [video, audio] = select.map((id) => get(q, id));
    expect(video.group).toBe(audio.group);
    expect(video.group).not.toBe(get(q, 'c1').group);
    expect(q.audio).toHaveLength(2);
  });
  it('deletes with and without a gap; music and titles stay, captions go', () => {
    const p = three({ audio: [sound('m', 0, 10)], titles: [title('t', 1, 1), title('cap', 2, 1, 2, { caption: true }), title('cap2', 6, 1, 2, { caption: true })] });
    const q = valid(ops.deleteItems(p, on, ['c1']));
    expect([show(q), show(q, 'a1'), show(q, 'v1'), show(q, 'v2')]).toEqual(['c2 0-3 | c3 3-5', 'm 0-10', 't 1-2', 'cap2 1-2']);
    expect(show(ops.deleteItems(p, on, ['c1'], { ripple: false }))).toBe('c2 5-8 | c3 8-10');
    expect(show(ops.deleteItems(p, off, ['c1']))).toBe('c2 5-8 | c3 8-10');
    expect(show(ops.closeGaps(ops.deleteItems(p, off, ['c2']), on))).toBe('c1 0-5 | c3 5-7');
  });
  it('drops a transition when its pair of clips is separated, and only then', () => {
    const tr = { type: 'dissolve', duration: 1 };
    const p = ops.setTransition(three(), 'all', tr);
    expect(p.clips.map((c) => !!c.transition)).toEqual([false, true, true]);
    expect(ops.deleteItems(p, on, ['c2']).clips.map((c) => !!c.transition)).toEqual([false, false]);
    expect(ops.splitAt(p, on, 2).project.clips.map((c) => !!c.transition)).toEqual([false, false, true, true]);
    expect(ops.trimEnd(p, on, 'c1', 3).clips.map((c) => !!c.transition)).toEqual([false, true, true]);
    expect(ops.moveItems(p, on, { ids: ['c3'], time: 0 }).project.clips.map((c) => `${c.id}${c.transition ? '*' : ''}`)).toEqual(['c3', 'c1', 'c2*']);
  });
  it('cuts a time range out of everything', () => {
    const p = three({ audio: [sound('m', 0, 10), sound('fx', 6.5, 1, 2)], titles: [title('t', 4, 3)] });
    const q = valid(ops.deleteRange(p, on, 4.5, 6));
    expect(show(q)).toMatch(/^c1 0-4\.5 \| c2 4\.5-6\.5 \| c3 6\.5-8\.5$/);
    expect([show(q, 'a1'), show(q, 'a2')]).toEqual([expect.stringMatching(/^m 0-4\.5 \| \w+ 4\.5-8\.5$/), 'fx 5-6']);
    expect(show(q, 'v1')).toMatch(/^t 4-4\.5 \| \w+ 4\.5-5\.5$/);
    expect(projectDuration(ops.deleteRange(three(), on, 4.5, 6, { ripple: false }))).toBe(10);
  });
  it('removes silences from clip, sound and captions together', () => {
    const p = ops.detachAudio(three({ titles: [title('cap', 2.5, 2, 1, { caption: true })] }), on, ['c1']).project;
    // Source 3-4 and 5-5.5 are timeline 1-2 and 3-3.5.
    const { project: q, select } = ops.removeSilences(p, on, 'c1', [{ start: 3, end: 4 }, { start: 5, end: 5.5 }]);
    expect(select.map((id) => { const c = get(valid(q), id); return `${near(c.start)} ${near(c.in)}-${near(c.out)}`; })).toEqual(['0 2-3', '1 4-5', '2 5.5-7']);
    expect(ops.itemsOn(q, 'a1').map((x) => x.item as AudioItem).map((a) => `${near(a.start)} ${near(a.in)}-${near(a.out)}`)).toEqual(q.clips.slice(0, 3).map((c) => `${near(c.start)} ${near(c.in)}-${near(c.out)}`));
    expect(show(q, 'v1')).toBe('cap 1.5-3');
    expect(show(q)).toMatch(/c2 3\.5-6\.5 \| c3 6\.5-8\.5$/);
  });
  it('keeps some silence around words', () => {
    const q = ops.removeSilences(three(), on, 'c1', [{ start: 3, end: 4 }], { keep: 0.2 }).project;
    expect(itemEnd(q.clips[0])).toBeCloseTo(1.2);
    expect(q.clips[1].in).toBeCloseTo(3.8);
  });
  it('holds a frame', () => {
    const p = project({ clips: [clip('c1', 0, 5, { keyframes: { scale: [{ t: 0, v: 1 }, { t: 5, v: 2 }] }, look: { id: 'warm', amount: 1 } }), clip('c2', 5, 3)] });
    const { project: q, select } = ops.freezeFrame(p, on, 'c1', 2.5, 'P', 1);
    const still = get(valid(q), select[0]);
    expect([still.mediaId, still.start, still.out, still.scale, still.look?.id, still.keyframes]).toEqual(['P', 2.5, 1, 1.5, 'warm', undefined]);
    expect(show(q)).toMatch(/ 3\.5-6 \| c2 6-9$/);
  });
});

describe('speed, sound and media', () => {
  it('ripples and carries titles to the same moment', () => {
    const p = three({ titles: [title('t', 2, 1), title('cap', 3, 1, 2, { caption: true })] });
    const q = valid(ops.setSpeed(p, on, ['c1'], 2));
    expect([show(q), show(q, 'v1'), show(q, 'v2')]).toEqual(['c1 0-2.5 | c2 2.5-5.5 | c3 5.5-7.5', 't 1-2', 'cap 1.5-2']);
    expect(show(valid(ops.setSpeed(three(), off, ['c1'], 2)))).toBe('c1 0-2.5 | c2 5-8 | c3 8-10');
    expect(show(valid(ops.setSpeed(three(), off, ['c1'], 0.5)))).toBe('c1 0-10 | c2 10-13 | c3 13-15');
    expect(get(ops.setSpeed(q, on, ['c1'], 1), 'c1')).toEqual(get(three(), 'c1'));
  });
  it('detaches sound with all its settings and puts it back', () => {
    const p = project({ clips: [clip('c', 0, 5, { volume: 0.8, fadeOut: 1, speed: 2, audioFx: { voice: 1 } })] });
    const { project: q, select } = ops.detachAudio(p, on, ['c']);
    const a = get<AudioItem>(valid(q), select[0]);
    expect([a.volume, a.fadeOut, a.speed, a.audioFx?.voice, get(q, 'c').muted, a.group === get(q, 'c').group]).toEqual([0.8, 1, 2, 1, true, true]);
    expect(ops.detachAudio(q, on, ['c']).project).toBe(q);
    const back = ops.reattachAudio(ops.setProps(q, [a.id], { volume: 0.4 }), on, ['c']);
    expect([back.audio.length, get(back, 'c').volume, get(back, 'c').muted, get(back, 'c').group]).toEqual([0, 0.4, undefined, undefined]);
  });
  it('replaces a file and keeps the settings', () => {
    const p = project({ clips: [clip('c1', 0, 5, { look: { id: 'warm', amount: 1 } }), clip('c2', 5, 3)] });
    const q = valid(ops.replaceMedia(p, on, 'c1', 'S'));
    expect([show(q), get(q, 'c1').look?.id]).toEqual(['c1 0-2 | c2 2-5', 'warm']);
    expect(ops.replaceMedia(p, on, 'c1', 'M')).toBe(p);
  });
  it('forgets what was heard in a file when it is replaced', () => {
    const p = project({ audio: [sound('a', 0, 5, 1, { mediaId: 'A', beats: [0.5, 1], synced: { to: 'M', by: 1 }, volume: 0.5 })] });
    const a = get<AudioItem>(valid(ops.replaceMedia(p, on, 'a', 'M')), 'a');
    expect([a.mediaId, a.beats, a.synced, a.volume]).toEqual(['M', undefined, undefined, 0.5]);
    expect(ops.replaceMedia(p, on, 'a', 'A')).toEqual(p);
  });
  it('normalises loudness within the limits', () => {
    const facts = (id: string) => (id === 'A' ? { loudness: -20, peak: 0.5 } : undefined);
    expect(get(ops.normaliseVolume(three(), ['c1'], facts), 'c1').volume).toBeCloseTo(1.995, 2);
    expect(get(ops.normaliseVolume(three(), ['c1'], () => ({ loudness: -40, peak: 0.9 })), 'c1').volume).toBeCloseTo(1.567, 2);
  });
});

describe('what is linked to a clip that is cut', () => {
  /** Who is linked with whom: "c1 t1 | t2". Halves are called by what they came from and where they begin. */
  const links = (p: Project) => {
    const all = ops.allItems(p).map((x) => ({ name: /^[a-z]\d?$/.test(x.id) ? x.id : `${x.kind}@${near(x.start)}`, group: x.item.group })), groups = new Map<string, string[]>();
    for (const { name, group } of all) groups.set(group ?? name, [...(groups.get(group ?? name) ?? []), name]);
    return [...groups.values()].map((g) => g.sort().join(' ')).sort().join(' | ');
  };
  const linked = (o: Partial<Project>) => { const p = project({ clips: [clip('c', 0, 8)], ...o }); return ops.linkItems(p, on, ops.allItems(p).map((x) => x.id)); };

  it('stays with the half that it lies over', () => {
    const q = ops.splitAt(linked({ titles: [title('t', 5, 2)] }), on, 3).project;
    expect(links(valid(q))).toBe('c | clip@3 t');
    const left = ops.deleteItems(q, on, ops.withLinked(q, ['c']));
    expect([left.clips.map((c) => [c.start, c.in]), show(left, 'v1')]).toEqual([[[0, 5]], 't 2-4']);
    expect(links(ops.splitAt(linked({ titles: [title('t', 1, 1)] }), on, 3).project)).toBe('c t | clip@3');
    expect(links(ops.splitAt(linked({ titles: [title('a', 0.5, 1), title('b', 2, 4, 2), title('t', 5, 2)] }), on, 3).project)).toBe('a b c | clip@3 t');
    expect(links(ops.splitAtTimes(linked({ titles: [title('a', 0, 1), title('b', 3, 1), title('t', 6, 1)] }), on, 'c', [2, 5]).project)).toBe('a c | b clip@2 | clip@5 t');
  });
  it('also when a part is cut out, and moves on with its half', () => {
    const p = linked({ titles: [title('t', 5, 2)] }), q = valid(ops.deleteRange(p, on, 2, 3));
    expect([links(q), show(q, 'v1')]).toEqual(['c | clip@2 t', 't 4-6']);
    const back = ops.pasteItems(q, on, ops.cutPart(p, on, 2, 3)!, 2).project;
    expect([links(valid(back)), show(back, 'v1')]).toEqual(['c t', 't 5-7']);
    const over = linked({ titles: [title('t', 2.2, 0.5), title('b', 6, 1)] }), again = ops.pasteItems(ops.deleteRange(over, on, 2, 3), on, ops.cutPart(over, on, 2, 3)!, 2).project;
    expect(links(valid(again))).toBe(`b c title@2.2`);
  });
  it('sound and second cameras that run in step are cut as well, and their pieces go with those of the clip', () => {
    const p = linked({ audio: [sound('s', 0, 8, 1, { mediaId: 'A', in: 2, out: 10 })], titles: [title('t', 5, 2)] });
    expect(links(ops.splitAt(p, on, 3).project)).toBe('audio@3 clip@3 t | c s');
    const cameras = linked({ overlays: [over('b', 2, 9, 1, { mediaId: 'B', in: 1, out: 10, synced: { to: 'A', by: -3 } })] });
    const q = [2, 5].reduce((r, at) => ops.splitAt(r, on, at).project, cameras);
    expect(links(valid(q))).toBe('b clip@2 | c | clip@5 overlay@5');
  });
  it('a piece of a sound or title that is cut alone stays with the clip', () => {
    const p = linked({ audio: [sound('s', 1, 6)], titles: [title('t', 2, 3)] });
    expect(links(ops.splitAt(ops.splitAt(p, on, 3, ['s']).project, on, 4, ['t']).project)).toBe('audio@3 c s t title@4');
  });
});

describe('copying', () => {
  it('duplicates behind the original, with titles beside their clips', () => {
    const p = three({ titles: [title('t', 6, 1)] });
    const { project: q } = ops.duplicateItems(p, on, ['c2', 't']);
    expect(show(valid(q))).toMatch(/^c1 0-5 \| c2 5-8 \| \w+ 8-11 \| c3 11-13$/);
    expect(show(q, 'v1')).toMatch(/^t 6-7 \| \w+ 9-10$/);
  });
  it('pastes at the playhead, also into a project with another frame rate', () => {
    const board = ops.copyItems(three({ titles: [title('t', 6, 1)] }), on, ['c2', 't'])!;
    const target = project({ fps: 24, clips: [clip('x', 0, 4)] });
    const q = ops.pasteItems(target, on, board, 1.99);
    expect(show(valid(q.project))).toMatch(/^x 0-2 \| \w+ 2-5 \| \w+ 5-7$/);
    expect(show(q.project, 'v1')).toMatch(/ 3-4$/);
    expect(q.missing).toBe(0);
    expect(ops.pasteItems(target, { ...on, media: (id) => (id === 'A' ? undefined : media[id]) }, board, 0).missing).toBe(1);
  });
  it('takes the imported looks along that are used, and only what the other project lacks', () => {
    const table = (name: string) => ({ name, size: 2, data: 'A'.repeat(32) }), luts = { mine: table('Mine'), other: table('Other') };
    const from = three({ luts, clips: [clip('c1', 0, 5, { lut: { id: 'mine', amount: 1 } }), clip('c2', 5, 3)] }), target = project({ clips: [clip('x', 0, 4)] });
    const board = ops.copyItems(from, on, ['c1', 'c2'])!, there = { ...target, luts: { mine: { ...luts.mine, name: 'Named here' } } };
    expect([valid(ops.pasteItems(target, on, board, 4).project).luts, ops.pasteItems(there, on, board, 4).project.luts]).toEqual([{ mine: luts.mine }, there.luts]);
    expect(ops.pasteItems(target, on, ops.copyItems(from, on, ['c2'])!, 4).project.luts).toBeUndefined();
    expect(valid(ops.pasteItems(target, on, ops.cutPart(from, on, 1, 3)!, 4).project).luts).toEqual({ mine: luts.mine });
    const source = { item: from.clips[0], kind: 'clip' as const, ...ops.lutsOf(from, [from.clips[0]]) };
    expect(valid(ops.pasteAttributes(target, source, ['x'], ['look']))).toMatchObject({ luts: { mine: luts.mine }, clips: [{ lut: { id: 'mine' } }] });
    expect(ops.pasteAttributes(target, source, ['x'], ['sound', 'placement']).luts).toBeUndefined();
  });
  it('pastes no animation onto a hidden area or an adjustment layer', () => {
    const layers = (['shape', 'blur', 'adjust'] as const).reduce((p, kind) => ops.addLayer(p, on, { kind, time: 0 }).project, three());
    const source = { ...layers.clips[0], animIn: { type: 'slide-left', duration: 0.5 } };
    const q = ops.pasteAttributes(layers, { item: source, kind: 'clip' }, layers.overlays!.map((o) => o.id), ['animation']);
    expect(q.overlays!.map((o) => [o.kind, o.animIn?.type])).toEqual([['shape', 'slide-left'], ['blur', undefined], ['adjust', undefined]]);
  });
  it('pastes only the chosen attributes', () => {
    const source = clip('s', 0, 2, { scale: 2, look: { id: 'warm', amount: 1 }, volume: 0.3, effects: [{ id: 'e', type: 'glow' }] });
    const q = ops.pasteAttributes(three({ titles: [title('t', 0, 1)] }), { item: source, kind: 'clip' }, ['c1', 't'], ['look', 'effects']);
    const c = get(q, 'c1');
    expect([c.look?.id, c.scale, c.volume, c.effects?.[0].type, get<Title>(q, 't').color]).toEqual(['warm', undefined, 1, 'glow', '#ffffff']);
    expect(ops.attributesOf(source, 'clip')).toEqual(['placement', 'look', 'effects', 'sound']);
  });
  it('ends the animation of what is pasted, and keeps the others', () => {
    const steps = [{ t: 0, v: 0.1 }, { t: 1, v: 0.9 }], p = three({ clips: [clip('c1', 0, 5, { keyframes: { volume: steps, scale: steps } })], audio: [sound('m', 0, 5)] });
    const paste = (which: ops.AttributeId[], o: Partial<Clip>) => ops.pasteAttributes(p, { item: clip('s', 0, 2, o), kind: 'clip' }, ['c1', 'm'], which);
    expect([get(paste(['sound'], { volume: 0.3 }), 'c1').volume, get(paste(['sound'], { volume: 0.3 }), 'c1').keyframes]).toEqual([0.3, { scale: steps }]);
    const moved = paste(['keyframes'], { keyframes: { x: steps, volume: [{ t: 0, v: 1 }] } });
    expect([get(moved, 'c1').keyframes, get(moved, 'm').keyframes]).toEqual([{ volume: [{ t: 0, v: 1 }], scale: steps, x: steps }, { volume: [{ t: 0, v: 1 }] }]);
    expect(paste(['keyframes'], {})).toBe(p);
  });
});

describe('properties and keyframes', () => {
  it('gives every item only what fits it and shares the rest', () => {
    const p = three({ titles: [title('t', 0, 1)], audio: [sound('m', 0, 5)] });
    const q = ops.setProps(p, ['c1', 't', 'm'], { opacity: 0.5, volume: 0.2 });
    expect([get(q, 'c1').opacity, get(q, 'c1').volume, get<Title>(q, 't').opacity, 'volume' in get(q, 't'), get(q, 'm').volume, 'opacity' in get(q, 'm')]).toEqual([0.5, 0.2, 0.5, false, 0.2, false]);
    expect(q.clips[1]).toBe(p.clips[1]);
    expect(ops.setProps(q, ['c1'], { opacity: 0.5 })).toBe(q);
    expect('opacity' in get(ops.setProps(q, ['c1'], { opacity: undefined }), 'c1')).toBe(false);
    expect(ops.commonValue([get(q, 'c1'), get(q, 'c2')], (i) => (i as Clip).volume)).toEqual({ value: undefined, mixed: true });
  });
  it('writes a keyframe only where a property is already animated', () => {
    const p = ops.setValue(three(), ['c1'], 'scale', 2, 1);
    expect([get(p, 'c1').scale, get(p, 'c1').keyframes]).toEqual([2, undefined]);
    const q = ops.setValue(ops.addKeyframe(p, ['c1'], 'scale', 1), ['c1'], 'scale', 3, 2);
    expect(get(q, 'c1').keyframes?.scale).toEqual([{ t: 1, v: 2 }, { t: 2, v: 3 }]);
    expect(ops.valueAt(get(q, 'c1'), 'scale', 1.5)).toBeCloseTo(2.5);
    const moved = ops.updateKeyframe(q, 'c1', 'scale', 2, { t: 99, ease: 'easeOut' });
    expect(get(moved, 'c1').keyframes?.scale?.[1]).toEqual({ t: 5, v: 3, ease: 'easeOut' });
    const last = ops.removeKeyframe(ops.removeKeyframe(q, 'c1', 'scale', 1), 'c1', 'scale', 2);
    expect([get(last, 'c1').scale, get(last, 'c1').keyframes]).toEqual([3, undefined]);
    expect(ops.keyframeNear(get(q, 'c1'), 1.5, 1)).toBeCloseTo(2);
  });
  it('animates blur without a fixed value, except for hidden areas, which have one', () => {
    const p = three({ overlays: [over('h', 0, 5, 1, { kind: 'blur', mediaId: undefined, blur: { style: 'blur', amount: 0.6, shape: 'rect', w: 0.2, h: 0.2 } })] });
    const q = ops.setValue(p, ['c1', 'h'], 'blur', 0.3, 1);
    expect([get(q, 'c1').keyframes?.blur, get<Overlay>(q, 'h').blur?.amount, get<Overlay>(q, 'h').keyframes]).toEqual([[{ t: 1, v: 0.3 }], 0.3, undefined]);
    expect(ops.setValue(p, ['c1'], 'blur', 0, 1)).toBe(p);
    const k = ops.addKeyframe(p, ['h'], 'blur', 1);
    expect(get<Overlay>(k, 'h').keyframes?.blur).toEqual([{ t: 1, v: 0.6 }]);
    expect(get<Overlay>(ops.setValue(k, ['h'], 'blur', 0.2, 2), 'h').keyframes?.blur).toHaveLength(2);
  });
  it('fits transitions to short clips with an even number of frames', () => {
    const p = project({ clips: [clip('a', 0, 0.5), clip('b', 0.5, 4)] });
    expect(get(ops.setTransition(p, ['b'], { type: 'dissolve', duration: 3 }), 'b').transition!.duration).toBeCloseTo(0.5);
    expect(get(ops.setTransition(p, ['b'], { type: 'dissolve', duration: 0.38 }), 'b').transition!.duration * 30).toBeCloseTo(12);
    expect(ops.setTransition(ops.setTransition(p, 'all', { type: 'x', duration: 1 }), 'all', null)).toEqual(p);
  });
  it('edits the effect stack', () => {
    let p = ops.addEffect(ops.addEffect(three(), ['c1'], 'glow', { amount: 1 }), ['c1'], 'vhs');
    const [a, b] = get(p, 'c1').effects!;
    p = ops.moveEffect(ops.updateEffect(p, ['c1'], a.id, { params: { size: 2 } }), 'c1', b.id, 0);
    expect(get(p, 'c1').effects!.map((e) => e.type)).toEqual(['vhs', 'glow']);
    expect(get(p, 'c1').effects![1].params).toEqual({ amount: 1, size: 2 });
    expect(get(ops.removeEffect(ops.removeEffect(p, ['c1'], a.id), ['c1'], b.id), 'c1').effects).toBeUndefined();
  });
});

describe('captions', () => {
  const cues = [{ start: 0.01, end: 1.02, text: 'one two' }, { start: 1, end: 2, text: 'three' }, { start: 3, end: 4, text: 'four five six' }];
  const made = ops.addCaptions(three({ titles: [title('t', 0, 5)] }), on, cues);
  it('go on one track in front, without overlapping', () => {
    expect(show(valid(made.project), 'v2').replace(/\w{12}/g, '#')).toBe('# 0-1 | # 1-2 | # 3-4');
    expect(ops.captionsOf(made.project)).toHaveLength(3);
  });
  it('merge, split, shift and change their look together', () => {
    const [a, b, c] = made.select;
    const merged = ops.mergeCaptions(made.project, on, [a, b]).project;
    expect([get<Title>(merged, a).text, get<Title>(merged, a).end]).toEqual(['one two three', 2]);
    const split = ops.splitCaptionText(made.project, on, c, 5);
    expect([get<Title>(split.project, c).text, get<Title>(split.project, split.select[0]).text]).toEqual(['four', 'five six']);
    expect(ops.splitAt(made.project, on, 3.6, [c]).project.titles.filter((t) => t.start >= 3).map((t) => t.text)).toEqual(['four five', 'six']);
    expect(show(valid(ops.shiftCaptions(made.project, on, -9)), 'v2')).toMatch(/ 0-1 .* 3-4$/);
    const styled = ops.styleCaptions(made.project, { color: '#ff0000', text: 'no', start: 9 });
    expect(ops.captionsOf(styled).map((x) => `${x.text} ${x.color}`)).toEqual(['one two #ff0000', 'three #ff0000', 'four five six #ff0000']);
    expect(get<Title>(styled, 't').color).toBe('#ffffff');
    expect(ops.addCaptions(styled, on, [{ start: 5, end: 6, text: 'x' }]).project.titles.at(-1)!.color).toBe('#ff0000');
  });
});

describe('format and tracks', () => {
  it('keeps sizes for the eye when the format changes, and comes back', () => {
    const p = three({ titles: [title('t', 0, 1)], overlays: [over('s', 0, 1, 2, { kind: 'shape', mediaId: undefined, in: 0, out: 1, shape: { type: 'rect', w: 0.4, h: 0.2 } })] });
    const tall = ops.setProjectSize(p, 1080, 1920, on.media);
    expect(get<Title>(tall, 't').size * 1920).toBeCloseTo(108);
    expect(get<Overlay>(tall, 's').shape!.w * 1920).toBeCloseTo(0.4 * 1080);
    expect(get<Title>(ops.setProjectSize(tall, 1920, 1080, on.media), 't').size).toBeCloseTo(0.1);
    expect(ops.setProjectSize(p, 3840, 2160, on.media).titles).toBe(p.titles);
    expect(ops.reframe(p, 1080, 1920, on.media).clips.every((c) => c.fit === 'cover')).toBe(true);
    expect(ops.reframe(p, 1080, 1920, on.media, 'blur').clips[0].backdrop?.type).toBe('blur');
  });
  it('snaps every edge to a new frame rate and keeps cuts closed', () => {
    const p = ops.splitAt(ops.splitAt(three(), on, 1.7).project, on, 3.3).project;
    for (const fps of [24, 25, 29.97, 60]) { const q = valid(ops.setFps(p, on, fps)); expect(q.fps).toBe(fps); expect(ops.hasGaps(q, on)).toBe(false); }
  });
  it('adds, moves and removes tracks with their items and settings', () => {
    let p = project({ audio: [sound('m1', 0, 1, 1), sound('m2', 0, 1, 2), sound('m3', 0, 1, 3)], tracks: { a2: { muted: true } } });
    p = ops.addTrack(p, 'a', { name: 'New' });
    expect(ops.trackRows(p).map((r) => r.key)).toEqual(['main', 'a1', 'a2', 'a3', 'a4']);
    const moved = ops.moveTrack(p, 'a2', 1);
    expect([show(moved, 'a1'), moved.tracks!.a1.muted, show(moved, 'a2')]).toEqual(['m2 0-1', true, 'm1 0-1']);
    const less = ops.removeTrack(p, 'a2');
    expect([show(less, 'a2'), less.tracks]).toEqual(['m3 0-1', { a3: { name: 'New' } }]);
    expect(ops.setTrack(p, 'a2', { muted: false }).tracks!.a2).toEqual({});
  });
  it('keeps markers in order', () => {
    const { project: p, id } = ops.addMarker(project({ markers: [{ id: 'm', t: 5, name: '' }] }), 2.01, { name: 'Intro', chapter: true });
    expect(p.markers!.map((m) => m.t)).toEqual([2, 5]);
    expect(ops.updateMarker(p, id, { t: 7 }).markers!.map((m) => m.id)).toEqual(['m', id]);
    expect(ops.removeMarkers(p, [id]).markers).toHaveLength(1);
    expect(ops.addMarkers(p, [2, 3, 3.001]).markers).toHaveLength(3);
  });
});

describe('looking things up', () => {
  const p = three({ titles: [title('t', 6, 1)], overlays: [over('o', 0, 7, 2)], audio: [sound('m', 0, 10)], markers: [{ id: 'k', t: 5.1, name: '' }] });
  it('lists tracks from front to back and items under a time', () => {
    expect(ops.trackRows(p).map((r) => r.key)).toEqual(['v2', 'v1', 'main', 'a1']);
    expect(ops.itemsAt(p, 6.5).map((x) => x.id)).toEqual(['o', 't', 'c2', 'm']);
    expect(ops.itemsAt(p, 7).map((x) => x.id)).toEqual(['c2', 'm']);
    expect(ops.anchorOf(p, 't')?.id).toBe('c2');
    expect(ops.attachedTo(p, 'c1').map((x) => x.id)).toEqual(['o', 'm']);
  });
  it('snaps to the nearest point and prefers the playhead', () => {
    const points = ops.snapPoints(p, { playhead: 5.1, exclude: ['c3'] });
    expect(ops.snap(5.08, points, 0.2).point?.kind).toBe('playhead');
    expect(ops.snap(5.02, points, 0.2).time).toBe(5);
    expect(ops.snap(8.9, points, 0.2).point).toBeNull();
    expect(ops.snapSpan(3.95, 1, points, 0.1).start).toBeCloseTo(4);
  });
  it('snaps to beats, which follow cuts, speed and direction of their sound', () => {
    const beats = [1, 2, 3, 4, 5], q = three({ audio: [sound('m', 10, 3, 1, { in: 1.5, out: 4.5, speed: 2, beats })] }), m = get(q, 'm');
    expect(ops.beatTimes(m)).toEqual([10.25, 10.75, 11.25]);
    expect(ops.beatTimes({ ...m, reverse: true })).toEqual([10.25, 10.75, 11.25]);
    expect(ops.beatTimes({ ...m, in: 1.8, reverse: true }).map(near)).toEqual([10.25, 10.75, 11.25]);
    expect(ops.snap(10.8, ops.snapPoints(q), 0.1).point).toEqual({ t: 10.75, kind: 'beat', id: 'm' });
    expect(ops.snapPoints(q, { exclude: ['m'] }).some((x) => x.kind === 'beat')).toBe(false);
  });
  it('finds cuts and the place where a clip would go', () => {
    expect([ops.editPoint(p, 5, 1), ops.editPoint(p, 5, -1), ops.editPoint(p, 9, 1), ops.editPoint(p, 10, 1)]).toEqual([8, 0, 10, 10]);
    for (const time of [0, 2, 3, 4, 6, 7, 9]) {
      const moved = ops.moveItems(p, on, { ids: ['c2'], time }).project, line = ops.insertionTime(p, time, ['c2']);
      const before = p.clips.filter((c) => c.id !== 'c2' && c.start < line - 1e-6).length;
      expect(moved.clips.findIndex((c) => c.id === 'c2')).toBe(before);
    }
  });
});

describe('projects from the API', () => {
  const plain = project({
    audio: [sound('a', 0, 5), sound('b', 3, 5), sound('c', 6, 5)].map(({ track: _, ...x }) => x),
    titles: [title('x', 0, 3), title('y', 1, 3), title('z', 3, 1)].map(({ track: _, ...x }) => x),
    clips: [clip('a', 0, 2)],
  });
  it('get stable free tracks, unique ids and look and sound as before', () => {
    const p = ops.normaliseProject(plain);
    expect(p.audio.map((a) => a.track)).toEqual([1, 2, 1]);
    expect(p.titles.map((t) => t.track)).toEqual([1, 2, 3]);
    expect(p.audio[0].id).toBe('a-2');
    expect(ops.normaliseProject(plain)).toEqual(p);
    expect(ops.normaliseProject(p)).toBe(p);
    expect(plain.audio[0].track).toBeUndefined();
  });
  it('keep volume and order when tracks have settings or items overlap on one track', () => {
    const p = ops.normaliseProject({ ...plain, tracks: { a1: { volume: 0.5 }, a2: { muted: true }, v1: { name: 'Texts' } }, overlays: [over('o1', 0, 4), over('o2', 2, 4)], titles: [title('t', 1, 1)] });
    expect(p.audio.map((a) => p.tracks![`a${a.track}`]?.volume)).toEqual([0.5, 0.5, 0.5]);
    expect(p.overlays!.map((o) => o.track)).toEqual([1, 2]);
    expect([get<Title>(p, 't').track, p.tracks!.v1, p.tracks!.v2]).toEqual([2, { name: 'Texts' }, { name: 'Texts' }]);
    expect(compileProject(p).upper.map((u) => u.item.id)).toEqual(['o1', 'o2', 't']);
  });
});

describe('speed of the operations', () => {
  const many = ops.normaliseProject(project({
    clips: Array.from({ length: 800 }, (_, i) => clip(`c${i}`, i * 2, 2)),
    titles: Array.from({ length: 800 }, (_, i) => title(`t${i}`, i * 2, 1.5, 1, { caption: true })),
    audio: Array.from({ length: 400 }, (_, i) => sound(`a${i}`, i * 4, 3)),
  }));
  /** The fastest of many: the others also measure what else the computer does. */
  const time = (fn: () => unknown) => { let least = Infinity; for (let i = 0; i < 25; i++) { const t = performance.now(); fn(); least = Math.min(least, performance.now() - t); } return least; };
  it('stays under 5 ms with 2000 items', () => {
    const took = {
      trim: time(() => ops.trimEnd(many, on, 'c3', 7)), move: time(() => ops.moveItems(many, on, { ids: ['c700'], time: 9 })),
      split: time(() => ops.splitAt(many, on, 801)), remove: time(() => ops.deleteItems(many, on, ['c1', 'c2'])), props: time(() => ops.setProps(many, ['c5'], { opacity: 0.4 })),
      moveMany: time(() => ops.moveItems(many, on, { ids: many.titles.map((t) => t.id), time: 1 })), snap: time(() => ops.snapPoints({ ...many }, {})),
    };
    for (const [name, ms] of Object.entries(took)) expect(ms, name).toBeLessThan(5);
  });
  it('keeps untouched items as the same objects', () => {
    const p = ops.trimEnd(many, on, 'c799', 1599.8);
    expect(p.clips.filter((c, i) => c !== many.clips[i])).toHaveLength(1);
    expect(p.titles).toBe(many.titles);
    expect(ops.trimEnd(many, on, 'c400', 801).audio.filter((a, i) => a === many.audio[i]).length).toBeGreaterThan(195);
  });
});
