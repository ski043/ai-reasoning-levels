// Cut and paste of clips with what belongs to them, and captions wherever time is taken out, put in or moved.
import { describe, expect, it } from 'vitest';
import type { AudioItem, Clip, Marker, MediaItem, Project, Title } from '@shared/types';
import { problemsOf } from '../src/client/edit/check';
import * as ops from '../src/client/edit/ops';
import { clip, get, media, near, off, on, over, project, show, sound, title, valid } from './edit-kit';

const caption = (id: string, start: number, end: number, o: Partial<Title> = {}): Title => title(id, start, end - start, 1, { caption: true, ...o });
/** A caption that knows its words: "I want to say" said at these moments of the video. */
const said = (id: string, end: number, words: [string, number][]): Title => { const start = words[0][1]; return caption(id, start, end, { text: words.map(([w]) => w).join(' '), wordTimes: words.map(([, t]) => near(t - start)) }); };
/** "I want 0-1.2 | to say 1.2-2" */
const read = (p: Project) => ops.captionsOf(p).map((t) => `${t.text} ${near(t.start)}-${near(t.end)}`).join(' | ');
/** When each word is said: "I@0 want@0.5" */
const words = (p: Project) => ops.captionsOf(p).flatMap((t) => t.text.split(' ').map((w, i) => `${w}@${t.wordTimes ? Math.round((t.start + t.wordTimes[i]) * 100) / 100 : '?'}`)).join(' ');
const mark = (id: string, t: number, chapter = true): Marker => ({ id, t, name: id, ...(chapter ? { chapter } : {}) });
const marks = (p: Project) => (p.markers ?? []).map((m) => `${m.name} ${near(m.t)}`).join(' | ');
/** Everything but the names of new items, in a fixed order. */
const state = (p: Project, known: (id: string) => boolean) => [
  ...ops.allItems(p).map(({ track, id, item: { id: _, group, ...item } }, _i, all) => JSON.stringify(
    [known(id) ? id : '', track, item, group && all.filter((o) => o.item.group === group).map((o) => o.track).sort()],
    (_k, v: unknown) => (typeof v === 'number' ? near(v) : v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).sort()) : v),
  )),
  ...(p.markers ?? []).map((m) => `${m.name} ${near(m.t)} ${!!m.chapter}`),
].sort();
const cutAndPaste = (p: Project, ctx: ops.Ctx, ids: string[], time: number, meanwhile = (q: Project) => q) => {
  const { project: cut, board } = ops.cutItems(p, ctx, ids), text = JSON.parse(JSON.stringify(board)) as ops.Clipboard;
  return { cut: valid(cut), board: text, ...ops.pasteItems(meanwhile(cut), ctx, text, time) };
};
/** A 0-4, B 4-8, C 8-12 */
const abc = (o: Partial<Project> = {}) => ops.normaliseProject(project({ clips: [clip('A', 0, 4, { in: 5, out: 9 }), clip('B', 4, 4, { in: 5, out: 9 }), clip('C', 8, 4, { in: 5, out: 9 })], ...o }));

describe('cutting clips and pasting them', () => {
  const dissolve = { type: 'dissolve', duration: 0.5 };
  const p = abc({
    titles: [title('Name of B', 4.5, 2.5, 2), title('Name of C', 8.5, 1.5, 2), title('stays', 6, 1, 3, { pinned: true }), caption('of A', 2, 4.1), caption('of B', 4.1, 7.5), caption('of C', 8.1, 11)],
    overlays: [over('picture', 5, 2, 4)], audio: [sound('music', 0, 12, 1, { pinned: true }), sound('voice', 3, 6, 2)], markers: [mark('Start', 0), mark('Two', 4), mark('note', 6, false), mark('Three', 8)],
  });
  const same = (a: Project, b: Project, there: Project) => expect(state(a, (id) => !!ops.findItem(there, id))).toEqual(state(b, (id) => !!ops.findItem(there, id)));

  it('takes along what lies over them, and gives the old state back at the same place', () => {
    const { cut, project: back, select } = cutAndPaste(p, on, ['B'], 4);
    expect([show(cut), show(cut, 'v2'), show(cut, 'v3'), show(cut, 'v4'), read(cut), marks(cut)]).toEqual(['A 0-4 | C 4-8', 'Name of C 4.5-6', 'stays 6-7', '', 'of A 2-4 | of C 4.1-7', 'Start 0 | Three 4']);
    same(valid(back), p, cut);
    // Only what was chosen is selected again.
    expect(ops.findItems(back, select).map((x) => [x.kind, near(x.start)])).toEqual([['clip', 4]]);
  });
  it('puts it all where they are pasted, exactly like dragging them there', () => {
    const { cut, project: pasted } = cutAndPaste(p, on, ['B'], 8), dragged = ops.moveItems(p, on, { ids: ['B'], time: 8 }).project;
    expect([show(pasted, 'v2').replace(/\w{12}/, 'n'), marks(pasted)]).toEqual(['Name of C 4.5-6 | n 8.5-11', 'Start 0 | Three 4 | Two 8 | note 10']);
    const but = (q: Project) => state({ ...q, titles: q.titles.filter((t) => t.id !== 'of A') }, (id) => !!ops.findItem(cut, id));
    expect(but(valid(pasted))).toEqual(but(dragged));
  });
  it('takes nothing along with the magnet off, where nothing moves with a clip', () => {
    const { cut, project: back } = cutAndPaste(p, off, ['B'], 4);
    expect([show(cut), show(cut, 'v2'), marks(cut)]).toEqual(['A 0-4 | C 8-12', show(p, 'v2'), marks(p)]);
    same(valid(back), p, cut);
    expect(show(cutAndPaste(p, off, ['B'], 14).project, 'v2')).toBe(show(p, 'v2'));
  });
  it('gives transitions, links and gaps back', () => {
    const q = ops.linkItems(ops.normaliseProject(project({
      clips: [clip('A', 0, 4), clip('B', 4, 4, { transition: dissolve }), clip('C', 8, 2, { transition: dissolve }), clip('D', 11, 2)], titles: [title('t', 5, 1)],
    })), on, ['B', 't']);
    for (const ctx of [on, off]) for (const [ids, time] of [[['B', 't'], 4], [['C'], 8], [['A'], 0], [['D'], 11], [['B', 'C'], 4]] as const) {
      const { cut, project: back } = cutAndPaste(q, ctx, [...ids], ctx.magnet && ids[0] === 'D' ? 11 : time);
      same(valid(back), q, cut);
    }
  });
  it('keeps what was changed in the meantime', () => {
    const { project: back } = cutAndPaste(p, on, ['B'], 4, (q) => ops.setProps(q, ['of A'], { color: '#ff0000' }));
    expect(get<Title>(valid(back), 'of A')).toMatchObject({ color: '#ff0000', end: 4 });
    // Something else lies there now, so it is another place.
    const other = cutAndPaste(p, on, ['B'], 4, (q) => ops.deleteItems(q, on, ['C'])).project;
    expect(show(valid(other)).replace(/\w{12}/, 'n')).toBe('A 0-4 | n 4-8');
  });
  it('is a part of its own when it is pasted again', () => {
    const { board, project: back } = cutAndPaste(p, on, ['B'], 4), twice = valid(ops.pasteItems(back, on, board, 12).project);
    expect(marks(twice)).toBe('Start 0 | Two 4 | note 6 | Three 8 | Two 12 | note 14');
    expect(twice.titles.filter((t) => t.text === 'Name of B').map((t) => near(t.start))).toEqual([4.5, 12.5]);
    expect(new Set(twice.markers!.map((m) => m.id)).size).toBe(6);
  });

  // One recording with captions from speech, divided at 9 and 14 seconds.
  const talk = ops.normaliseProject(project({
    clips: [clip('one', 0, 9, { in: 0, out: 9 }), clip('two', 9, 5, { in: 9, out: 14 }), clip('three', 14, 4, { in: 14, out: 18 })],
    titles: [said('x', 10.5, [['we', 8], ['go', 8.6], ['on', 9.2], ['now', 9.9]]), said('y', 13, [['all', 10.8], ['day', 11.6]]), said('z', 16, [['and', 13.4], ['then', 14.2], ['stop', 15]])],
  }));
  it('takes the words that are said in them, and only these', () => {
    const { cut, project: back } = cutAndPaste(talk, on, ['two'], 9);
    expect(words(cut)).toBe('we@8 go@8.6 then@9.2 stop@10');
    same(valid(back), talk, cut);
    const { project: elsewhere } = cutAndPaste(talk, on, ['two'], 0);
    expect(words(valid(elsewhere))).toBe('on@0.2 now@0.9 all@1.8 day@2.6 and@4.4 we@13 go@13.6 then@14.2 stop@15');
  });
  it('leaves everything else to Copy: only what is chosen', () => {
    expect(ops.copyItems(p, on, ['B'])!.items.map((x) => x.item.id)).toEqual(['B']);
    expect(ops.cutItems(p, on, ['Name of B'])).toMatchObject({ board: { items: [{ kind: 'title' }] }, project: { clips: p.clips } });
  });
});

describe('the same for any project', () => {
  const V: MediaItem = { ...media.A, id: 'V', duration: 300 }, lookup = (id: string) => (id === 'V' ? V : media[id]);
  function random(seed: number) { let s = seed; return () => { s = (s + 0x6d2b79f5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
  function make(r: () => number): Project {
    const f = (a: number, b: number) => Math.round((a + r() * (b - a)) * 30) / 30, clips: Clip[] = [], titles: Title[] = [], markers: Marker[] = [];
    let end = 0, gap = 0;
    for (let i = 0, n = 2 + Math.floor(r() * 4); i < n; i++) {
      const len = f(0.5, 5), at = f(0, 200);
      clips.push(clip(`c${i}`, end + gap, len, { mediaId: 'V', in: at, out: at + len, ...(i && !gap && r() < 0.4 ? { transition: { type: 'dissolve', duration: 0.4 } } : {}) }));
      end += gap + len; gap = r() < 0.2 ? f(0.1, 1) : 0;
    }
    for (let t = f(0, 0.5), i = 0; t < end - 0.3; i++) {
      const len = f(0.3, 2.5), n = Math.max(1, Math.round(len * 2)), text = Array.from({ length: n }, (_, k) => `w${i}.${k}`).join(' ');
      titles.push(caption(`s${i}`, t, Math.min(t + len, end + 0.3), { text, ...(r() < 0.7 ? { wordTimes: Array.from({ length: n }, (_, k) => near((k / n) * len)) } : {}) }));
      t += len + (r() < 0.5 ? 0 : f(0, 0.5));
    }
    for (let i = 0; i < 3; i++) titles.push(title(`t${i}`, f(0, end), f(0.2, 4), 2 + i, r() < 0.2 ? { pinned: true } : {}));
    for (const m of new Set([0, clips[1].start, f(0, end - 0.1), f(0, end - 0.1)])) markers.push(mark(`m${markers.length}`, m, r() < 0.6));
    const p = ops.normaliseProject(project({ clips, titles, markers, audio: [sound('voice', f(0, 1), f(2, end + 2)), sound('song', 0, end, 2, { pinned: true })], overlays: [over('o', f(0, end), f(0.3, 5), 6, { mediaId: 'V' })] }));
    return r() < 0.4 ? ops.detachAudio(p, { ...on, media: lookup }, ['c1']).project : p;
  }
  /** Items that were taken out get new names. */
  const lost = (seed: number, p: Project, cut: Project, back: Project) => {
    expect([seed, ...problemsOf(cut, lookup), ...problemsOf(back, lookup)]).toEqual([seed]);
    const known = (id: string) => !!ops.findItem(cut, id) && !!ops.findItem(p, id) && !!ops.findItem(back, id), now = state(back, known), was = state(p, known);
    return [...was.filter((x) => !now.includes(x)), ...now.filter((x) => !was.includes(x))];
  };
  it('clips that are cut and pasted at the same place leave no trace', () => {
    let divided = 0;
    for (let seed = 0; seed < 1500; seed++) {
      const r = random(seed), p = make(r), ctx = { media: lookup, magnet: r() < 0.75 };
      if (problemsOf(p, lookup).length) continue;
      const i = Math.floor(r() * p.clips.length), run = [p.clips[i]], next = p.clips[i + 1];
      if (next && near(next.start) === near(run[0].start + run[0].out - run[0].in) && r() < 0.4) run.push(next);
      const { project: cut, board } = ops.cutItems(p, ctx, ops.withLinked(p, run.map((c) => c.id)));
      if (board!.clips!.changed.some((x) => x.pieces.length)) divided++;
      expect([seed, ...lost(seed, p, cut, ops.pasteItems(cut, ctx, board!, run[0].start).project)]).toEqual([seed]);
    }
    expect(divided).toBeGreaterThan(300);
  });
  it('neither does a part of the video', () => {
    for (let seed = 0; seed < 1500; seed++) {
      const r = random(seed), p = make(r), ctx = { media: lookup, magnet: r() < 0.75 }, last = p.clips.at(-1)!;
      if (problemsOf(p, lookup).length) continue;
      const from = Math.round(r() * last.start * 30) / 30, to = from + Math.round((0.1 + r() * 4) * 30) / 30, board = ops.cutPart(p, ctx, from, to), cut = ops.deleteRange(p, ctx, from, to);
      if (board) expect([seed, ...lost(seed, p, cut, ops.pasteItems(cut, ctx, board, from).project)]).toEqual([seed]);
    }
  });
});

describe('captions where time is put in', () => {
  const p = ops.normaliseProject(project({
    clips: [clip('talk', 0, 14, { in: 0, out: 14 })], titles: [said('c', 11.8, [['the', 9.767], ['first', 10], ['thing', 10.3], ['you', 10.8], ['need', 11.1], ['now', 11.4]]), caption('later', 12, 13)],
  }));
  it('are divided by a still picture, a pasted clip and an added file', () => {
    const divided = 'the@9.77 first@10 thing@10.3 you@12.8 need@13.1 now@13.4 later@?';
    const frozen = valid(ops.freezeFrame(p, on, 'talk', 10.6, 'P', 2).project);
    expect([words(frozen), read(frozen)]).toEqual([divided, 'the first thing 9.767-10.6 | you need now 12.6-13.8 | later 14-15']);
    expect(words(valid(ops.pasteItems(p, on, { projectId: 'p', start: 0, items: [{ kind: 'clip', track: 0, item: clip('new', 0, 2) }] }, 10.6).project))).toBe(divided);
    expect(words(valid(ops.addMedia(p, on, { mediaIds: ['P'], imageLength: 2, time: 10.6, mode: 'insert', cut: true }).project))).toBe(divided);
    expect(words(valid(ops.freezeFrame(p, off, 'talk', 10.6, 'P', 2).project))).toBe(divided);
  });
  it('are divided where a clip gets longer in the middle of a sentence, and where another one is dropped', () => {
    const cut = ops.setProps(ops.splitAt(p, on, 10.6).project, ['talk'], {}), [, second] = cut.clips, x = ops.trimStart(cut, on, second.id, 11.3), y = ops.trimStart(x, on, second.id, 9.6);
    // What was trimmed away has no caption any more. The rest moves with the voice.
    expect([words(x), words(valid(y))]).toEqual(['the@9.77 first@10 thing@10.3 now@10.7 later@?', 'the@9.77 first@10 thing@10.3 now@11.7 later@?']);
    const two = { ...cut, clips: [...cut.clips, clip('end', 14, 3)] };
    expect(words(valid(ops.moveItems(two, on, { ids: ['end'], time: 10.6 }).project))).toBe('the@9.77 first@10 thing@10.3 you@13.8 need@14.1 now@14.4 later@?');
    expect(ops.moveItems(cut, on, { ids: [second.id], time: 10.7 }).project).toBe(cut);
  });
  it('go with their words when all of them are said on one side, and last through a short pause', () => {
    const at = (time: number, length = 2) => read(ops.freezeFrame(p, on, 'talk', time, 'P', length).project).split(' | ')[0];
    expect([at(9.8), at(11.7)]).toEqual(['the first thing you need now 11.8-13.8', 'the first thing you need now 9.767-11.8']);
    const q = valid(ops.freezeFrame(p, on, 'talk', 10.6, 'P', 0.3).project);
    expect([read(q).split(' | ')[0], words(q)]).toEqual(['the first thing you need now 9.767-12.1', 'the@9.77 first@10 thing@10.3 you@11.1 need@11.4 now@11.7 later@?']);
  });
  it('without word times they are divided by their length, unless they only last a little over the cut', () => {
    const q = abc({ titles: [caption('one two three four', 2, 6), caption('five six', 7, 8.3)].map((t) => ({ ...t, text: t.id })) });
    expect(read(valid(ops.addMedia(q, on, { mediaIds: ['P'], imageLength: 2, time: 4, mode: 'insert' }).project))).toBe('one two 2-4 | three four 6-8 | five six 9-10.3');
    expect(read(valid(ops.addMedia(q, on, { mediaIds: ['P'], imageLength: 2, time: 8, mode: 'insert' }).project))).toBe('one two three four 2-6 | five six 7-8.3');
  });
});

describe('captions of what a clip loses to its neighbour', () => {
  const p = abc({ titles: [caption('last words of A', 3.2, 4.1), caption('words of B', 4.1, 5.9), caption('words of B two', 6, 8.1), caption('words of C', 8.1, 9)] });
  it('go when a clip is slid over them, and the clip keeps its own', () => {
    for (const ctx of [on, off]) {
      const q = valid(ops.slide(p, ctx, 'B', 5.5));
      expect([show(q), show(q, 'v1')]).toEqual(['A 0-5.5 | B 5.5-9.5 | C 9.5-12', 'last words of A 3.2-4.1 | words of B 5.6-7.4 | words of B two 7.5-9.6']);
      expect(show(valid(ops.slide(p, ctx, 'B', 3.2)), 'v1')).toBe('words of B 3.3-5.1 | words of B two 5.2-7.3 | words of C 8.1-9');
    }
  });
  it('go when the cut is moved over them', () => {
    expect(show(valid(ops.rollCut(p, on, 'B', 3)), 'v1')).toBe('words of B 4.1-5.9 | words of B two 6-8.1 | words of C 8.1-9');
    expect(show(valid(ops.rollCut(p, on, 'C', 9.5)), 'v1')).toBe('last words of A 3.2-4.1 | words of B 4.1-5.9 | words of B two 6-8.1');
    expect(show(valid(ops.rollCut(p, on, 'B', 5)), 'v1')).toBe('last words of A 3.2-4.1 | words of B 5-5.9 | words of B two 6-8.1 | words of C 8.1-9');
  });
  it('lose only the words that are not said any more', () => {
    const q = abc({ titles: [said('x', 5.5, [['a', 3], ['b', 3.5], ['c', 4.2], ['d', 4.9]])] });
    expect(words(valid(ops.rollCut(q, on, 'B', 3.4)))).toBe('a@3 c@4.2 d@4.9');
    expect(words(valid(ops.rollCut(q, on, 'B', 4.7)))).toBe('a@3 b@3.5 d@4.9');
    expect(words(valid(ops.slide(q, on, 'B', 3.4)))).toBe('a@3 c@3.6 d@4.3');
  });
});

describe('what is left of a caption after a cut', () => {
  it('goes away if nobody could read it', () => {
    const p = abc({ titles: [caption('words of A', 1, 3.1), caption('last words of A', 3.3, 4), caption('words of B', 4.1, 6)] });
    expect(show(valid(ops.trimEnd(p, on, 'A', 3.2)), 'v1')).toBe('words of A 1-3.1 | words of B 3.3-5.2');
    expect(show(valid(ops.trimEnd(p, on, 'A', 3.4)), 'v1')).toBe('words of A 1-3.1 | words of B 3.5-5.4');
    expect(show(valid(ops.trimEnd(p, on, 'A', 3.6)), 'v1')).toBe('words of A 1-3.1 | last words of A 3.3-3.6 | words of B 3.7-5.6');
    expect(show(valid(ops.deleteRange(p, on, 3.4, 5)), 'v1')).toBe('words of A 1-3.1 | words of B 3.4-4.4');
  });
  it('but words that are still said join the caption beside them, or get a little time', () => {
    const p = abc({ titles: [said('x', 3.3, [['so', 2], ['I', 2.6], ['want', 3.2]]), said('y', 5, [['to', 3.3], ['say', 3.6]])] });
    const q = valid(ops.trimToTime(p, on, 3.267, 'start'));
    expect([read(q), words(q)]).toEqual(['want to say 0-1.733', 'want@0 to@0.03 say@0.33']);
    const alone = valid(ops.trimToTime({ ...p, titles: [p.titles[0]] }, on, 3.267, 'start'));
    expect(read(alone)).toBe('want 0-0.5');
    const end = abc({ titles: [said('x', 3, [['so', 2], ['I', 2.6]]), said('y', 4, [['want', 3], ['to', 3.3], ['say', 3.6]])] });
    expect(read(valid(ops.trimEnd(end, on, 'A', 3.167)))).toBe('so I want 2-3.167');
    expect(read(valid(ops.trimEnd({ ...end, titles: [end.titles[1]] }, on, 'A', 3.167)))).toBe('want 2.667-3.167');
  });
  it('is not touched when a short caption was made so on purpose', () => {
    const p = abc({ titles: [caption('blink', 9, 9.1)] });
    expect(show(valid(ops.trimEnd(p, on, 'A', 3)), 'v1')).toBe('blink 8-8.1');
  });
});

describe('copying everything with Alt', () => {
  const p = abc({ clips: [clip('A', 0, 7), clip('B', 7, 7)], audio: [sound('music', 0, 12, 1, { pinned: true })], titles: [title('t', 1, 2)] }), all = ['A', 'B', 'music', 't'];
  it('puts the copy of the music behind the first one, wherever it is dropped', () => {
    for (const time of [1.5, 13]) {
      const { project: q, select } = ops.moveItems(p, on, { ids: all, primary: 't', time, copy: true });
      expect(ops.itemsOn(valid(q), 'a1').map((x) => near(x.start))).toEqual([0, 14]);
      expect([ops.trackRows(q).filter((r) => r.lane === 'a').length, select.length]).toEqual([1, 4]);
    }
    expect(ops.itemsOn(ops.duplicateItems(p, on, all).project, 'a1').map((x) => near(x.start))).toEqual([0, 14]);
  });
  it('does not play music twice that goes on there anyway', () => {
    const q = valid(ops.moveItems(p, on, { ids: ['A', 'music'], primary: 'A', time: 14, copy: true }).project);
    expect([q.clips.length, q.audio.map((a: AudioItem) => near(a.start))]).toEqual([3, [0, 14]]);
    const front = valid(ops.moveItems(p, on, { ids: ['A', 'music'], primary: 'A', time: 0.5, copy: true }).project);
    expect([front.clips.length, front.audio.map((a) => a.id)]).toEqual([3, ['music']]);
    // The music alone was meant.
    expect(ops.moveItems(p, on, { ids: ['music'], time: 2, copy: true }).project.audio).toHaveLength(2);
  });
});
