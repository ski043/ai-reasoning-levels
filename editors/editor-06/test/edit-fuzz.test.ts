// Thousands of random edits in a row: whatever people click, the project must stay valid and on the frame grid.
import { describe, expect, it } from 'vitest';
import type { AnimProp, Clip, MediaItem, Project } from '@shared/types';
import { projectDuration, rateValue } from '@shared/timing';
import { problemsOf } from '../src/client/edit/check';
import * as ops from '../src/client/edit/ops';
import type { Ctx, Edit } from '../src/client/edit/ops';
import { lineUp, lineUpAndLink } from '../src/client/edit/line-up/op';
import { applyDuck, DUCK } from '../src/client/inspector/sound/speech';

const base = { size: 1, createdAt: '', loudness: -20, peak: 0.5, codec: 'h264', hdr: false, alpha: false, derived: { audio: 'ready', video: 'ready', progress: 1 } } as const;
const video = (id: string, duration: number, fps: number, hasAudio = true): MediaItem => ({ ...base, id, name: `${id}.mp4`, type: 'video', duration, width: 1280, height: 720, hasAudio, fps, previewFps: fps });
const media: MediaItem[] = [
  video('long', 125.483, 29.97), video('short', 2.02, 25), video('tiny', 0.05, 30), video('silent', 7.7, 60, false), video('film', 31.031, 23.976),
  { ...base, id: 'song', name: 'song.mp3', type: 'audio', duration: 63.217, width: null, height: null, hasAudio: true, fps: null, previewFps: null },
  { ...base, id: 'pic', name: 'pic.jpg', type: 'image', duration: null, width: 800, height: 600, hasAudio: false, fps: null, previewFps: null },
];
const byId = new Map(media.map((m) => [m.id, m]));
const lookup = (id: string) => byId.get(id);

/** mulberry32: the same seed always plays the same edits. */
function random(seed: number) {
  let s = seed;
  const next = () => { s = (s + 0x6d2b79f5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  return {
    next, range: (a: number, b: number) => a + next() * (b - a), int: (a: number, b: number) => Math.floor(a + next() * (b - a + 1)),
    pick: <T>(list: readonly T[]): T => list[Math.floor(next() * list.length)], chance: (p: number) => next() < p,
  };
}
type Rng = ReturnType<typeof random>;

const freeze = <T>(o: T): T => { if (o && typeof o === 'object' && !Object.isFrozen(o)) { Object.freeze(o); Object.values(o).forEach(freeze); } return o; };

/** Like a project somebody posted to the API: times off the grid, no tracks, sounds that overlap. */
function rough(r: Rng): Project {
  const p: Project = { id: 'p', version: 1, name: 'x', width: 1920, height: 1080, fps: r.pick([24, 25, 29.97, 30, 59.94, 60, 23.976, 12.5]), clips: [], audio: [], titles: [] };
  const three = (v: number) => Math.round(v * 1000) / 1000;
  let t = r.chance(0.5) ? 0 : three(r.range(0, 3));
  for (let i = r.int(0, 6); i > 0; i--) {
    const m = r.pick(['long', 'short', 'silent', 'film', 'pic', 'tiny']), d = lookup(m)!.duration;
    const from = d ? three(r.range(0, d * 0.6)) : 0, to = d ? Math.min(d, three(r.range(from + 0.02, d))) : three(r.range(0.1, 5));
    p.clips.push({ id: `c${i}`, mediaId: m, start: t, in: from, out: to, volume: 1, fadeIn: 0, fadeOut: 0 });
    t = three(t + to - from + 0.0005) + (r.chance(0.3) ? three(r.range(0, 2)) : 0);
  }
  for (let i = r.int(0, 3); i > 0; i--) p.audio.push({ id: `a${i}`, mediaId: 'song', start: three(r.range(0, 10)), in: 0, out: three(r.range(1, 60)), volume: 0.5, fadeIn: 0, fadeOut: 1 });
  for (let i = r.int(0, 3); i > 0; i--) { const s = three(r.range(0, 10)); p.titles.push({ id: `t${i}`, text: 'Hello big world', start: s, end: s + three(r.range(0.05, 4)), x: 0.5, y: 0.5, size: 0.1, color: '#fff' }); }
  return p;
}

type Step = { name: string; run(p: Project, c: Ctx): Project | Edit };
function step(r: Rng, p: Project): Step {
  const items = ops.allItems(p), end = projectDuration(p) + 2;
  const id = () => (items.length ? r.pick(items).id : 'none');
  const main = () => (p.clips.length ? r.pick(p.clips).id : 'none');
  const ids = () => { const out = new Set<string>(); for (let i = r.int(1, 4); i > 0; i--) out.add(id()); return r.chance(0.5) ? ops.withLinked(p, out) : [...out]; };
  const time = () => r.range(0, end), near = () => { const x = ops.findItem(p, id()); return x ? r.pick([x.start, x.end, (x.start + x.end) / 2]) + r.range(-1, 1) : 0; };
  const track = () => r.pick([undefined, 'main', 'v1', 'v2', 'v3', 'a1', 'a2']);
  const props: AnimProp[] = ['x', 'y', 'scale', 'rotation', 'opacity', 'volume', 'pan', 'size', 'w', 'h', 'blur'];
  const side = () => r.pick(['start', 'end'] as const);
  const all: (() => Step)[] = [
    () => { const o = { mediaIds: Array.from({ length: r.int(1, 3) }, () => r.pick(media).id), mode: r.pick([undefined, 'insert', 'append', 'overwrite', 'connect'] as const), time: r.chance(0.8) ? time() : undefined, track: track(), cut: r.chance(0.5) }; return { name: `addMedia ${JSON.stringify(o)}`, run: (q, c) => ops.addMedia(q, c, o) }; },
    () => { const i = ids(), o = { ids: i, primary: r.pick(i), time: near(), track: track(), copy: r.chance(0.2), newTrack: r.chance(0.15) }; return { name: `moveItems ${JSON.stringify(o)}`, run: (q, c) => ops.moveItems(q, c, o) }; },
    () => { const i = main(), t = near(); return { name: `move main ${i} ${t}`, run: (q, c) => ops.moveItems(q, c, { ids: [i], time: t }) }; },
    () => { const i = id(), s = side(), t = near(), o = { ripple: r.pick([undefined, true, false]), swap: r.chance(0.3) }; return { name: `trim ${i} ${s} ${t} ${JSON.stringify(o)}`, run: (q, c) => ops.trim(q, c, i, s, t, o) }; },
    () => { const t = near(), s = side(), i = r.chance(0.5) ? ids() : []; return { name: `trimToTime ${t} ${s} ${i}`, run: (q, c) => ops.trimToTime(q, c, t, s, i) }; },
    () => { const i = id(), t = near(); return { name: `roll ${i} ${t}`, run: (q, c) => ops.rollCut(q, c, i, t) }; },
    () => { const i = id(), edge = r.pick(['start', 'end', 'cut'] as const), by = r.int(-12, 12), swap = r.chance(0.3); return { name: `nudgeEdge ${i} ${edge} ${by} ${swap}`, run: (q, c) => ops.nudgeEdge(q, c, { id: i, edge }, by, { swap }) }; },
    () => { const i = ids(), pin = r.chance(0.7); return { name: `pin ${i} ${pin}`, run: (q) => ops.setPinned(q, i, pin) }; },
    () => { const i = id(), t = r.range(-5, 5); return { name: `slip ${i} ${t}`, run: (q, c) => ops.slip(q, c, i, t) }; },
    () => { const i = id(), t = near(); return { name: `slide ${i} ${t}`, run: (q, c) => ops.slide(q, c, i, t) }; },
    () => { const t = near(), w = r.pick(['clip', 'all', ids()] as const); return { name: `split ${t} ${w}`, run: (q, c) => ops.splitAt(q, c, t, w as string[]) }; },
    () => { const i = id(), t = Array.from({ length: r.int(1, 5) }, time), source = r.chance(0.5); return { name: `splitAtTimes ${i} ${t}`, run: (q, c) => ops.splitAtTimes(q, c, i, t, { source }) }; },
    () => { const i = id(), s = Array.from({ length: r.int(1, 6) }, () => { const a = r.range(0, 60); return { start: a, end: a + r.range(0.1, 3) }; }); return { name: `removeSilences ${i} ${JSON.stringify(s)}`, run: (q, c) => ops.removeSilences(q, c, i, s, { keep: r.pick([0, 0.1]) }) }; },
    () => { const i = ids(), ripple = r.pick([undefined, true, false]); return { name: `delete ${i} ${ripple}`, run: (q, c) => ops.deleteItems(q, c, i, { ripple }) }; },
    () => { const a = time(), b = a + r.range(0, 4), ripple = r.chance(0.7); return { name: `deleteRange ${a} ${b} ${ripple}`, run: (q, c) => ops.deleteRange(q, c, a, b, { ripple }) }; },
    () => { const a = time(), b = a + r.range(0, 4), t = r.chance(0.5) ? a : near(); return { name: `cut and paste ${a} ${b} ${t}`, run: (q, c) => { const board = ops.cutPart(q, c, a, b); return board ? ops.pasteItems(ops.deleteRange(q, c, a, b), c, board, t) : q; } }; },
    () => { const a = r.range(0, 3), b = Math.max(a + 0.1, end - r.range(0, 4)); return { name: `keepRange ${a} ${b}`, run: (q, c) => ops.keepRange(q, c, a, b) }; },
    () => ({ name: 'closeGaps', run: (q, c) => ops.closeGaps(q, c) }),
    () => { const i = ids(); return { name: `duplicate ${i}`, run: (q, c) => ops.duplicateItems(q, c, i) }; },
    () => { const i = ids(), t = near(); return { name: `copy paste ${i} ${t}`, run: (q, c) => { const b = ops.copyItems(q, c, i); return b ? ops.pasteItems(q, c, b, t) : q; } }; },
    () => { const i = ids(), t = near(); return { name: `cut paste items ${i} ${t}`, run: (q, c) => { const { project: cut, board } = ops.cutItems(q, c, i); return board ? ops.pasteItems(cut, c, board, t) : q; } }; },
    () => { const i = ids(), s = r.pick([0.1, 0.25, 0.5, 1, 1.37, 2, 4, 16]); return { name: `speed ${i} ${s}`, run: (q, c) => ops.setSpeed(q, c, i, s) }; },
    () => { const i = ids(), at = [0, ...Array.from({ length: r.int(0, 4) }, () => r.range(0.01, 0.99)).sort((x, y) => x - y), 1], v = at.map((x) => ({ at: x, v: r.range(0.05, 8) })); return { name: `curve ${i} ${JSON.stringify(v)}`, run: (q, c) => ops.setSpeedCurve(q, c, i, r.chance(0.85) ? v : null) }; },
    () => { const i = ids(), s = r.pick([0.1, 0.5, 1, 3, 16]); return { name: `average speed ${i} ${s}`, run: (q, c) => ops.setAverageSpeed(q, c, i, s) }; },
    () => { const i = ids(); return { name: `reverse ${i}`, run: (q, c) => ops.toggleReverse(q, c, i) }; },
    () => { const i = ids(); return { name: `detach ${i}`, run: (q, c) => ops.detachAudio(q, c, i) }; },
    () => { const i = ids(); return { name: `reattach ${i}`, run: (q, c) => ops.reattachAudio(q, c, i) }; },
    () => {
      const fits = (i: string) => { const x = ops.findItem(p, i), it = x?.item as Clip | undefined; return !!it?.mediaId && !!lookup(it.mediaId)?.hasAudio && !it.speed && !it.speedCurve && !it.reverse; };
      const to = main(), match = { by: r.range(-8, 8), at: 0, drift: r.range(-1e-4, 1e-4) }, link = r.chance(0.7);
      const pairs = ids().filter((i) => i !== to && fits(to) && fits(i)).map((i) => ({ id: i, to, match }));
      return { name: `lineUp ${link} ${JSON.stringify(pairs)}`, run: (q, c) => (link ? lineUpAndLink : lineUp)(q, c, pairs) };
    },
    () => { const i = ids(), link = r.chance(0.6); return { name: `link ${i} ${link}`, run: (q, c) => (link ? ops.linkItems : ops.unlinkItems)(q, c, i) }; },
    () => { const w = r.chance(0.4) ? 'all' as const : [main()], tr = r.chance(0.2) ? null : { type: 'dissolve', duration: r.range(0.1, 3) }; return { name: `transition ${w}`, run: (q) => ops.setTransition(q, w, tr) }; },
    () => { const i = ids(), prop = r.pick(props), t = near(), v = r.next(); return { name: `keyframe ${i} ${prop} ${t}`, run: (q) => ops.addKeyframe(q, i, prop, t, { v, ease: r.pick(['linear', 'easeInOut', undefined] as const) }) }; },
    () => { const i = ids(), prop = r.pick(props), t = near(), v = r.next(); return { name: `setValue ${i} ${prop} ${t}`, run: (q) => ops.setValue(q, i, prop, v || 0.1, t) }; },
    () => { const i = ids(), v = { volume: r.range(0, 2), fadeIn: r.range(0, 5), fadeOut: r.range(0, 5), animIn: { type: 'fade', duration: 0.5 } }; return { name: `setProps ${i}`, run: (q) => ops.setProps(q, i, v) }; },
    () => { const t = time(), k = r.pick(['shape', 'adjust', 'blur'] as const); return { name: `addLayer ${k} ${t}`, run: (q, c) => ops.addLayer(q, c, { kind: k, time: t, length: r.range(0.1, 5) }) }; },
    () => { const t = time(); return { name: `addTitle ${t}`, run: (q, c) => ops.addTitle(q, c, { time: t, track: track() }) }; },
    () => { let t = r.range(0, 5); const cues = Array.from({ length: r.int(1, 8) }, (_, i) => { const a = t; t += r.range(0.01, 2); return { start: a, end: t + r.range(-0.005, 0.3), text: `word${i} and more` }; }); return { name: `captions ${JSON.stringify(cues)}`, run: (q, c) => ops.addCaptions(q, c, cues, { replace: r.chance(0.5) }) }; },
    () => { const by = r.range(-2, 2); return { name: `shiftCaptions ${by}`, run: (q, c) => ops.shiftCaptions(q, c, by, r.chance(0.5) ? ids() : undefined) }; },
    () => { const i = ids(); return { name: `merge ${i}`, run: (q, c) => ops.mergeCaptions(q, c, i) }; },
    () => { const i = id(); return { name: `splitCaptionText ${i}`, run: (q, c) => ops.splitCaptionText(q, c, i, 6) }; },
    () => { const i = id(), t = near(), l = r.range(0.1, 3); return { name: `freeze ${i} ${t} ${l}`, run: (q, c) => ops.freezeFrame(q, c, i, t, 'pic', l) }; },
    () => { const i = id(), m = r.pick(media).id; return { name: `replace ${i} ${m}`, run: (q, c) => ops.replaceMedia(q, c, i, m) }; },
    () => { const i = id(), w = r.pick(['front', 'back', 'forward', 'backward'] as const); return { name: `arrange ${i} ${w}`, run: (q, c) => ops.arrange(q, c, i, w) }; },
    () => { const i = main(), d = r.pick([-1, 1] as const); return { name: `moveClipBy ${i} ${d}`, run: (q, c) => ops.moveClipBy(q, c, i, d) }; },
    () => { const i = ids(), d = r.int(-10, 10); return { name: `nudge ${i} ${d}`, run: (q, c) => ops.nudge(q, c, i, d) }; },
    () => { const f = r.pick([24, 25, 29.97, 30, 60]); return { name: `fps ${f}`, run: (q, c) => ops.setFps(q, c, f) }; },
    () => { const [w, h] = r.pick([[1080, 1920], [1920, 1080], [1080, 1080]]); return { name: `size ${w}x${h}`, run: (q) => ops.reframe(q, w, h, lookup, r.pick(['fill', 'blur', 'fit'])) }; },
    () => { const k = r.pick(['v1', 'v2', 'a1', 'main']), locked = r.chance(0.3); return { name: `lock ${k} ${locked}`, run: (q) => ops.setTrack(q, k, { locked }) }; },
    () => { const k = r.pick(['v1', 'v2', 'a1', 'a2']), to = r.int(1, 4); return { name: `track ${k} ${to}`, run: (q) => (r.chance(0.3) ? ops.removeTrack(q, k) : r.chance(0.5) ? ops.addTrack(q, k[0] as 'v') : ops.moveTrack(q, k, to)) }; },
    () => { const t = time(), chapter = r.chance(0.6); return { name: `marker ${t} ${chapter}`, run: (q) => ops.addMarker(q, t, { name: 'M', ...(chapter ? { chapter } : {}) }).project }; },
    () => { const m = p.markers?.length ? r.pick(p.markers).id : '', t = r.chance(0.5) && p.markers?.length ? r.pick(p.markers).t : time(); return { name: `move marker ${m} ${t}`, run: (q) => ops.updateMarker(q, m, { t, chapter: true }) }; },
    () => { const i = ids(); return { name: `duck ${i}`, run: (q) => applyDuck(q, i, [{ start: 1, end: 3 }, { start: 5, end: 8 }], DUCK) }; },
    () => { const m = r.pick(media).id; return { name: `deleteMediaItems ${m}`, run: (q, c) => ops.deleteMediaItems(q, c, [m]) }; },
  ];
  return r.pick(all)();
}

function play(seed: number, steps: number) {
  const r = random(seed);
  let p = freeze(ops.normaliseProject(freeze(rough(r))));
  // A posted project may lie off the grid. Operations that move nothing leave it so; the first other one tidies up.
  const untidy = /between frames|touch exactly|no length|overlap on main/;
  let tidy = false;
  for (let i = 0; i < steps; i++) {
    const s = step(r, p), ctx: Ctx = { media: lookup, magnet: r.chance(0.6) };
    let out: Project | Edit;
    const before = p;
    try { out = s.run(p, ctx); } catch (e) { throw new Error(`seed ${seed}, step ${i}: ${s.name} (magnet ${ctx.magnet}) threw ${(e as Error).stack}`); }
    p = freeze('project' in out ? out.project : out);
    const all = problemsOf(p, lookup);
    tidy ||= !all.some((x) => untidy.test(x));
    const problems = tidy ? all : all.filter((x) => !untidy.test(x));
    if (problems.length) throw new Error(`seed ${seed}, step ${i}: ${s.name} (magnet ${ctx.magnet})\n${problems.join('\n')}\nbefore ${JSON.stringify(before)}\nafter ${JSON.stringify(p)}`);
    if (ops.allItems(p).length > 150) { p = freeze(ops.normaliseProject(rough(r))); tidy = false; }
  }
}

describe('random edits', () => {
  const chunks = 8, seeds = 100, steps = 60;
  for (let c = 0; c < chunks; c++) {
    it(`keep every project valid (seeds ${c * seeds} to ${(c + 1) * seeds - 1})`, () => { for (let s = 0; s < seeds; s++) play(c * seeds + s, steps); });
  }
  it('count frames exactly at odd rates', () => expect(rateValue(29.97)).toBeCloseTo(30000 / 1001, 9));
});
