// The workbench behind the edit operations. An operation loads the project into a Work, moves whole frames
// around, and calls finish(). Counting in frames is what makes neighbours touch exactly: seconds are only
// written at the end, always as frame / rate. Nothing here changes the project it was given.
import { averageSpeed, hasCurve, itemLength, localOf, partOf, rateValue, sourceAt, speedAt, timeToFrame, type MediaLookup } from '@shared/timing';
import type { AnyItem, AudioItem, Clip, Keyframe, Keyframes, Marker, Overlay, Project, Title, TrackMeta } from '@shared/types';
import { assignTracks, markTidy } from './normalise';
import { heardWords, onlyWords, shiftTimes, timesOf, withTimes } from './word-times';

/** What an operation needs to know besides the project. */
export interface Ctx {
  media: MediaLookup;
  magnet: boolean;
  /** Seconds a new picture or title lasts, if the person has set that. */
  imageLength?: number; titleLength?: number;
  /** Says something about the result that people would not expect. It is shown once the change is made. */
  tell?(message: string): void;
}
/** Result of operations that create or replace items: `select` are the ids to select afterwards. */
export interface Edit { project: Project; select: string[] }

export type Kind = 'clip' | 'overlay' | 'title' | 'audio';

export interface Node {
  kind: Kind;
  it: AnyItem;
  /** First frame and length in frames of the project. */
  a: number;
  n: number;
  /** 0 for the main track. */
  track: number;
  /** Put here on purpose by the running operation: when two items collide, this one looks for another track. */
  placed: boolean;
  gone: boolean;
  /** Started after the last clip when the operation began: belongs to no clip and stays put. */
  loose: boolean;
  /** Stays at its time whatever the main track does. What is linked to a clip there belongs to that clip all the same. */
  pinned: boolean;
  /** Id of the item this one was cut or copied from (its own id otherwise). */
  origin: string;
  /** What a cut left of a caption: its beginning or its end. */
  rest?: 'start' | 'end';
  /** The caption that says its words now, once it is gone. */
  joined?: Node;
  /** As loaded; null for new items. */
  was: { it: AnyItem; a: number; n: number; track: number } | null;
}

/** A marker: where it is now and where it was. `held`: a clip that is being put somewhere else takes it along. */
interface Mark { m: Marker; f: number; f0: number; held: boolean; gone: boolean }

/** Slack when counting how many whole frames fit into a file: durations are often rounded to microseconds. */
const FIT = 1e-4;
const OFF_GRID = 1e-6;
/** Seconds. What is left of a caption by a cut is not shown for less than this: nobody could read it. */
const BRIEF = 0.2;
/** Seconds. Captions often last so much longer than their words, and stay whole over a pause as short as this. */
const PAUSE = 0.5;

export function newId(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(12));
  let id = '';
  for (const b of bytes) id += (b % 36).toString(36);
  return id;
}

export const endOf = (n: Node) => n.a + n.n;
export const kindPrefix = (k: Kind) => (k === 'audio' ? 'a' : k === 'clip' ? 'main' : 'v');
export const trackKey = (k: Kind, track: number) => (k === 'clip' ? 'main' : `${kindPrefix(k)}${track}`);
const isUpper = (k: Kind) => k === 'overlay' || k === 'title';
const isPinned = (it: AnyItem) => !!(it as Overlay).pinned;
/** A picture or video, on the main track or above it. */
export const isMedia = (n: Node) => n.kind === 'clip' || (n.kind === 'overlay' && (n.it as Overlay).kind === 'media');
/** Whether `o` is what `n` belongs to when they are linked: a clip on the main track, or a picture for sounds and titles. */
const leads = (o: Node, n: Node) => (o.kind === 'clip' ? n.kind !== 'clip' : isMedia(o) && !isMedia(n));
export const isCaption = (n: Node) => n.kind === 'title' && !!(n.it as Title).caption;
const recordingOf = (it: Clip) => it.synced?.to ?? it.mediaId;
/** Seconds between the same moment in the files of two partners: what `lead` has at t, `it` has at t + this. 0 for a clip and its own sound. */
export const lagOf = (it: Clip, lead: Clip): number => (it.synced?.by ?? 0) - (lead.synced?.by ?? 0);
const sameLane = (a: Kind, b: Kind) => a === b || (isUpper(a) && isUpper(b));

/** Moves or scales keyframe times. Of keyframes that end up at the same time only the last one stays. */
export function mapKeyframes(k: Keyframes | undefined, fn: (t: number) => number): Keyframes | undefined {
  if (!k) return k;
  const out: Keyframes = {};
  for (const [prop, list] of Object.entries(k) as [keyof Keyframes, Keyframe[]][]) {
    const moved = list.map((f) => ({ ...f, t: fn(f.t) }));
    out[prop] = moved.filter((f, i) => i === moved.length - 1 || moved[i + 1].t - f.t > 1e-9);
  }
  return out;
}

/** Keeps the keyframes inside 0..len and the nearest one on either side, which still shapes the values inside. */
function pruneKeyframes(k: Keyframes | undefined, len: number): Keyframes | undefined {
  if (!k) return k;
  const out: Keyframes = {};
  for (const [prop, list] of Object.entries(k) as [keyof Keyframes, Keyframe[]][]) {
    let from = 0, to = list.length - 1;
    while (from < to && list[from + 1].t <= 1e-6) from++;
    while (to > from && list[to - 1].t >= len - 1e-6) to--;
    out[prop] = from === 0 && to === list.length - 1 ? list : list.slice(from, to + 1);
  }
  return out;
}

export class Work {
  readonly p: Project;
  readonly r: number;
  readonly nodes: Node[] = [];
  readonly byId = new Map<string, Node>();
  tracks: Record<string, TrackMeta>;
  /** End of the main track when the operation began. */
  private readonly end0: number;
  private readonly tracks0: Record<string, TrackMeta>;
  private readonly marks: Mark[];
  /** For every clip with a transition: the clip it comes from. */
  private readonly pairs = new Map<string, string | null>();
  private readonly groups = new Map<string, string>();
  private mainCache: Node[] | null = null;

  constructor(project: Project, readonly ctx: Ctx) {
    this.p = assignTracks(project);
    const p = this.p;
    this.r = rateValue(p.fps);
    this.tracks = this.tracks0 = p.tracks ?? {};
    for (const c of p.clips) this.load('clip', c, 0);
    for (const o of p.overlays ?? []) this.load('overlay', o, o.track);
    for (const t of p.titles) this.load('title', t, t.track!);
    for (const a of p.audio) this.load('audio', a, a.track!);
    this.marks = (p.markers ?? []).map((m) => { const f = this.frame(m.t); return { m, f, f0: f, held: false, gone: false }; });
    let prev: Node | null = null;
    for (const m of this.main()) {
      // Two edges that round to the same frame would make neighbours overlap; the later clip gives way.
      if (prev && m.a < endOf(prev)) { m.a = endOf(prev); this.write(m); m.was = { it: m.it, a: m.a, n: m.n, track: 0 }; }
      if ((m.it as Clip).transition) this.pairs.set(m.it.id, prev && endOf(prev) === m.a ? prev.it.id : null);
      prev = m;
    }
    this.end0 = prev ? endOf(prev) : 0;
    const linked = new Set(this.main().map((m) => m.it.group).filter(Boolean));
    for (const n of this.nodes) {
      n.loose = n.kind !== 'clip' && n.a >= this.end0;
      if (linked.has(n.it.group)) n.pinned = false;
    }
  }

  frame(t: number): number { return timeToFrame(t, this.p.fps); }
  time(f: number): number { return f / this.r; }

  // -------------------------------------------------------------- loading and writing

  /** Reads an item that may lie off the grid. Rounds each edge on its own, like the renderer does. */
  private measure(kind: Kind, it: AnyItem, track: number): Node {
    const start = it.start * this.r;
    const end = (kind === 'title' ? (it as Title).end : it.start + itemLength(it as Clip)) * this.r;
    const a = Math.round(start), n = Math.max(1, Math.round(end) - a);
    const node: Node = { kind, it, a, n, track, placed: false, gone: false, loose: false, pinned: isPinned(it), origin: it.id, was: null };
    if (Math.abs(start - a) > OFF_GRID || Math.abs(end - a - n) > OFF_GRID) {
      const fits = (((it as Clip).fadeIn ?? 0) + ((it as Clip).fadeOut ?? 0)) * this.r <= end - start + OFF_GRID;
      if (kind !== 'title') this.fitSource(node);
      this.write(node);
      if (fits) this.clampTimes(node);
    }
    return node;
  }

  private load(kind: Kind, it: AnyItem, track: number): void {
    const node = this.measure(kind, it, track);
    node.was = { it: node.it, a: node.a, n: node.n, track };
    this.nodes.push(node);
    this.byId.set(it.id, node);
  }

  /** Makes in..out exactly n frames long. A file that ends within the last frame keeps its own end. */
  fitSource(node: Node): void {
    const it = node.it as Clip;
    const src = this.source(node, node.n);
    if (this.isStill(node)) { node.it = { ...it, in: 0, out: src }; return; }
    const max = this.duration(node);
    // Less than half a frame of the file is left: show the frame before as well, or nothing would be seen.
    const sliver = this.source(node, 0.5) > it.out - it.in;
    if (it.reverse ? it.out - src >= 0 : it.in + src <= max) node.it = it.reverse ? { ...it, in: it.out - src } : { ...it, out: it.in + src };
    else if (sliver) node.it = it.reverse ? { ...it, in: 0, out: Math.min(max, src) } : { ...it, in: Math.max(0, max - src), out: max };
    // Too little of the file is left for all of the curve to stretch, but it may do at the speed of its end.
    else if (hasCurve(it)) node.it = this.cut(node, it, 0, this.time(node.n));
  }

  /** Puts the frame position into the item. */
  private write(node: Node): void {
    const { it, a, n, track } = node;
    if (node.kind === 'title') node.it = { ...(it as Title), start: this.time(a), end: this.time(a + n), track };
    else if (node.kind === 'clip') node.it = { ...(it as Clip), start: this.time(a) };
    else node.it = { ...(it as Overlay | AudioItem), start: this.time(a), track };
  }

  // -------------------------------------------------------------- questions

  /** Live clips of the main track from left to right. */
  main(): Node[] {
    if (!this.mainCache) this.mainCache = this.nodes.filter((n) => n.kind === 'clip' && !n.gone).sort((x, y) => x.a - y.a);
    return this.mainCache;
  }
  /** Call after moving, adding or removing clips. */
  touchMain(): void { this.mainCache = null; }
  mainEnd(): number { const m = this.main(); return m.length ? endOf(m[m.length - 1]) : 0; }

  get(id: string): Node | undefined { const n = this.byId.get(id); return n && !n.gone ? n : undefined; }
  isLocked(n: Node): boolean { return !!this.tracks[trackKey(n.kind, n.track)]?.locked; }
  /** The live, unlocked nodes among `ids`, from left to right. */
  pick(ids: Iterable<string>): Node[] {
    const out = new Set<Node>();
    for (const id of ids) { const n = this.get(id); if (n && !this.isLocked(n)) out.add(n); }
    return [...out].sort((x, y) => x.a - y.a);
  }

  mediaOf(n: Node) { const id = (n.it as Clip).mediaId; return id ? this.ctx.media(id) : undefined; }
  /** No source time: pictures, shapes, titles. */
  isStill(n: Node): boolean {
    if (n.kind === 'title') return true;
    if (n.kind === 'overlay' && (n.it as Overlay).kind !== 'media') return true;
    return this.mediaOf(n)?.type === 'image';
  }
  private duration(n: Node): number { return this.mediaOf(n)?.duration ?? (n.it as Clip).out; }
  /** Source seconds that `frames` of this item take, on average if its speed changes. */
  source(n: Node, frames: number): number { return (frames / this.r) * averageSpeed(n.it as Clip); }
  /** Whole frames in `seconds` of source. */
  framesIn(seconds: number, speed = 1): number { return Math.floor((seconds / speed) * this.r + FIT); }

  /** How many frames the item could still grow at its start and end before the file runs out, at the speed it has there or at `speed`. */
  room(n: Node, speed?: number): { head: number; tail: number } {
    if (this.isStill(n)) return { head: Infinity, tail: Infinity };
    const it = n.it as Clip, before = it.in, after = this.duration(n) - it.out;
    const frames = (seconds: number, at: number) => Math.max(0, this.framesIn(seconds, speed ?? speedAt(it, at)));
    return { head: frames(it.reverse ? after : before, 0), tail: frames(it.reverse ? before : after, itemLength(it)) };
  }

  /** Neighbours on the same track (for upper tracks: overlays and titles alike). */
  neighbours(n: Node): { before: Node | null; after: Node | null } {
    let before: Node | null = null, after: Node | null = null;
    for (const o of this.nodes) {
      if (o === n || o.gone || o.track !== n.track || !sameLane(o.kind, n.kind)) continue;
      if (o.a < n.a) { if (!before || o.a > before.a) before = o; } else if (!after || o.a < after.a) after = o;
    }
    return { before, after };
  }

  /** Items cut from the same recording that still run in step with `n`: a clip and its detached sound, or the separate one it was lined up with. */
  partners(n: Node): Node[] {
    const it = n.it as Clip, recording = recordingOf(it);
    if (!it.group || n.kind === 'title' || !it.mediaId || this.isStill(n)) return [];
    return this.nodes.filter((o) => {
      const x = o.it as Clip;
      return o !== n && !o.gone && x.group === it.group && recordingOf(x) === recording && !this.isLocked(o)
        && (o.kind !== n.kind || o.track !== n.track) && o.a < endOf(n) && endOf(o) > n.a
        && !!x.reverse === !!it.reverse && this.inStep(n, o);
    });
  }
  /** Whether two items show the same moment of their file at the same speed, give or take a frame, wherever both of them play. */
  private inStep(n: Node, o: Node): boolean {
    const a = n.it as Clip, b = o.it as Clip, from = Math.max(n.a, o.a), to = Math.min(endOf(n), endOf(o));
    return [from, (from + to) / 2, to].every((f) => {
      const x = this.time(f - n.a), y = this.time(f - o.a), speed = speedAt(a, x);
      return Math.abs(speedAt(b, y) - speed) < 0.01 * speed && Math.abs(sourceAt(a, x) + lagOf(b, a) - sourceAt(b, y)) * this.r < 1.5 * speed;
    });
  }
  /** The item with everything cut from the same recording, the clip on the main track first. There is never more than one clip. */
  ensemble(n: Node): Node[] {
    const lead = n.kind === 'clip' ? n : this.partners(n).find((o) => o.kind === 'clip') ?? n;
    return [lead, ...this.partners(lead)];
  }

  /** The start or end of a clip, or one of the `other` places, nearest to frame `f`; 0 when there are none. */
  cutNear(f: number, other: number[] = []): number {
    let best = 0;
    for (const e of [...this.main().flatMap((m) => [m.a, endOf(m)]), ...other]) if (Math.abs(e - f) < Math.abs(best - f)) best = e;
    return best;
  }

  /** Highest upper track in use between two frames, and the lowest one that carries a title there. */
  stackAt(a: number, b: number): { top: number; title: number } {
    let top = 0, title = Infinity;
    for (const n of this.nodes) {
      if (n.gone || !isUpper(n.kind) || n.a >= b || endOf(n) <= a) continue;
      if (n.kind === 'title') title = Math.min(title, n.track);
      top = Math.max(top, n.track);
    }
    return { top, title };
  }

  // -------------------------------------------------------------- changing one item

  /** Moves the item's start by d frames (its end stays). */
  moveHead(n: Node, d: number): void {
    if (!d) return;
    n.a += d; n.n -= d;
    if (n.kind === 'clip') this.touchMain();
    const it = n.it as Clip;
    let next = { ...it };
    if (it.keyframes) next.keyframes = mapKeyframes(it.keyframes, (t) => t - d / this.r);
    if (n.kind === 'title') next = withTimes(next as Partial<Title>, shiftTimes((n.it as Title).wordTimes, d / this.r)) as Clip;
    else {
      if (this.isStill(n)) next = { ...next, in: 0, out: this.source(n, n.n) };
      else if (hasCurve(it)) next = this.cut(n, next, this.time(d), itemLength(it));
      else if (it.reverse) next.out = Math.min(this.duration(n), it.in + this.source(n, n.n));
      else next.in = Math.max(0, it.in + this.source(n, d));
    }
    n.it = next;
    this.clampTimes(n);
  }

  /** Moves the item's end by d frames. */
  moveTail(n: Node, d: number): void {
    if (!d) return;
    n.n += d;
    const it = n.it as Clip;
    if (n.kind !== 'title') {
      const src = this.source(n, n.n);
      if (this.isStill(n)) n.it = { ...it, in: 0, out: src };
      else if (hasCurve(it)) n.it = this.cut(n, it, 0, this.time(n.n));
      else if (it.reverse) n.it = { ...it, in: Math.max(0, it.out - src) };
      else n.it = { ...it, out: Math.min(this.duration(n), it.in + src) };
    }
    this.clampTimes(n);
  }

  /** `it` with what the item plays between two moments after its start, as far as its file reaches. The motion there stays as it is. */
  private cut(n: Node, it: Clip, from: number, to: number): Clip {
    const now = n.it as Clip, max = this.duration(n), begin = localOf(now, now.reverse ? max : 0), end = localOf(now, now.reverse ? 0 : max);
    const part = partOf(now, Math.max(from, begin), Math.min(to, end)), { speed: _s, speedCurve: _c, ...rest } = it;
    const pace = { ...(part.speed && part.speed !== 1 ? { speed: part.speed } : {}), ...(part.speedCurve ? { speedCurve: part.speedCurve } : {}) };
    return { ...rest, ...pace, in: Math.max(0, part.in), out: Math.min(max, part.out) };
  }

  /** Fades and animations never last longer than the item. */
  clampTimes(n: Node): void {
    const it = n.it as Clip, len = n.kind === 'title' ? this.time(n.n) : Math.min(this.time(n.n), itemLength(it));
    const patch: Partial<Clip> = {};
    if (it.fadeIn > len) patch.fadeIn = len;
    if (it.fadeOut > 0 && it.fadeOut > len - Math.min(it.fadeIn ?? 0, len)) patch.fadeOut = len - Math.min(it.fadeIn ?? 0, len);
    if (it.animIn && it.animIn.duration > len) patch.animIn = { ...it.animIn, duration: len };
    if (it.animOut && it.animOut.duration > len) patch.animOut = { ...it.animOut, duration: len };
    if (Object.keys(patch).length) n.it = { ...it, ...patch };
  }

  add(kind: Kind, it: AnyItem, a: number, n: number, track: number, origin = it.id): Node {
    const node: Node = { kind, it, a, n, track, placed: true, gone: false, loose: false, pinned: isPinned(it), origin, was: null };
    this.nodes.push(node);
    this.byId.set(it.id, node);
    if (kind === 'clip') this.touchMain();
    return node;
  }

  /** Adds an item whose times are given in seconds, for instance from another project. */
  adopt(kind: Kind, it: AnyItem, track: number): Node {
    const m = this.measure(kind, it, track);
    return this.add(kind, m.it, m.a, m.n, track);
  }

  remove(n: Node): void { n.gone = true; if (n.kind === 'clip') this.touchMain(); }
  /** Puts a removed item (back) at frame `a`. */
  restore(n: Node, a: number): void { n.gone = false; n.a = a; n.placed = true; if (n.kind === 'clip') this.touchMain(); }

  /** Copies items; links between them are kept, links to anything else are not. */
  clone(nodes: Node[]): Node[] {
    const count = new Map<string, number>(), names = new Map<string, string>();
    for (const n of nodes) if (n.it.group) count.set(n.it.group, (count.get(n.it.group) ?? 0) + 1);
    return nodes.map((n) => {
      const { group, ...it } = n.it as Clip;
      const copy = { ...it, id: newId() } as Clip;
      if (group && count.get(group)! > 1) {
        if (!names.has(group)) names.set(group, newId());
        copy.group = names.get(group);
      }
      return this.add(n.kind, copy, n.a, n.n, n.track, n.origin);
    });
  }

  /** Makes sure `total` frames are free from the edit point `f` on; an empty stretch there is used up first. */
  makeRoom(f: number, total: number, skip?: Set<Node>, whole = false): void {
    const next = this.main().find((m) => m.a >= f);
    if (next) this.openAt(f, total - (next.a - f), skip, whole);
  }

  /** Makes room at `f` like `makeRoom`, but with the magnet off: the clip there moves on, and the empty stretch behind it is used up before others have to move. */
  pushIn(f: number, total: number): void {
    const next = this.main().find((m) => m.a >= f);
    if (!next || next.a - f >= total) return;
    const d = total - (next.a - f);
    this.openAt(f, d);
    const main = this.main(), after = main[main.indexOf(next) + 1];
    if (after) this.closeRanges([[after.a - Math.min(d, after.a - endOf(next)), after.a]], { whole: true, empty: true });
    if (after) this.tellMoved(after);
  }
  /** Says so if a clip had to move although the magnet is off. */
  tellMoved(n: Node): void {
    if (this.ctx.magnet || !n.was || n.a === n.was.a) return;
    const by = Math.round(this.time(Math.abs(n.a - n.was.a)) * 10) / 10;
    this.ctx.tell?.(`There was not enough room, so later clips moved by ${by < 0.1 ? 'a few frames' : by === 1 ? '1 second' : `${by} seconds`}.`);
  }

  /** Empties frames a..b of the main track; nothing moves. */
  clearMain(a: number, b: number): void {
    for (const m of [...this.main()]) if (m.a < b && endOf(m) > a) this.punch(m, a, b);
  }

  /** Nearest usable track from `want` on. */
  usableTrack(lane: 'v' | 'a', want: number): number {
    let t = Math.max(1, want);
    while (this.tracks[lane + t]?.locked || this.tracks[lane + t]?.hidden) t++;
    return t;
  }

  /** Halves of linked items that are cut at the same frame stay linked to each other, and with what begins behind the cut. */
  private groupAfter(group: string, f: number): string {
    const key = `${group}@${f}`;
    let g = this.groups.get(key);
    if (!g) this.groups.set(key, (g = newId()));
    return g;
  }

  /** What is linked to an item that is cut and begins behind the cut goes with the right half, unless both belong to a clip that goes on there. */
  private linkBehind(n: Node, group: string, f: number): void {
    const linked = this.nodes.filter((o) => o !== n && !o.gone && o.it.group === group);
    if (linked.some((o) => leads(o, n) && o.a < f && endOf(o) > f)) return;
    for (const o of linked) if (o.a >= f && !this.isLocked(o)) o.it = { ...o.it, group: this.groupAfter(group, f) } as AnyItem;
  }

  /** Cuts the item at frame `f`, which must lie inside it. Returns the right half; the left one keeps the id. */
  split(n: Node, f: number): Node {
    const it = n.it as Clip;
    const right: Partial<Clip> & { id: string } = { ...it, id: newId() };
    const left: Partial<Clip> = { ...it };
    if (it.group) { right.group = this.groupAfter(it.group, f); this.linkBehind(n, it.group, f); }
    if (right.fadeIn) right.fadeIn = 0;
    if (left.fadeOut) left.fadeOut = 0;
    delete right.transition; delete right.animIn; delete left.animOut;
    if (n.kind === 'title' && (n.it as Title).caption) {
      const [a, b] = divideCaption(n.it as Title, (f - n.a) / this.r, this.time(n.n));
      Object.assign(left, a); Object.assign(right, b);
    }
    const twin = this.add(n.kind, right as AnyItem, n.a, n.n, n.track, n.origin);
    twin.placed = n.placed; twin.loose = n.loose; twin.pinned = n.pinned;
    n.it = left as AnyItem;
    this.moveHead(twin, f - n.a);
    this.moveTail(n, f - endOf(n));
    for (const half of [n, twin]) {
      const k = (half.it as Clip).keyframes;
      if (k) half.it = { ...half.it, keyframes: pruneKeyframes(k, this.time(half.n)) } as AnyItem;
    }
    return twin;
  }

  /** Which words of a caption are said where `keep` is true. The last one may go on after the caption. null: nobody knows. */
  wordsHeard(n: Node, keep: (frame: number) => boolean): boolean[] | null {
    return heardWords(n.it as Title, Infinity, (time) => keep(n.a + time * this.r));
  }
  /** Takes the words out of a caption that are said where `keep` is false. Returns false when none is left. */
  dropWords(n: Node, keep: (frame: number) => boolean): boolean {
    const t = n.it as Title, stay = this.wordsHeard(n, keep);
    if (!stay || stay.every(Boolean)) return true;
    const times = t.wordTimes!.filter((_, i) => stay[i]);
    if (!times.length) return false;
    n.it = withTimes({ ...t, text: onlyWords(t.text, stay) }, times);
    return true;
  }

  /** Cuts frames x..y out of the item. Nothing moves; the rest may be two pieces, one or none. */
  punch(n: Node, x: number, y: number): Node[] {
    const end = endOf(n);
    if (y <= n.a || x >= end) return [n];
    if (isCaption(n) && !this.dropWords(n, (f) => f < x || f >= y)) { this.remove(n); return []; }
    if (x <= n.a && y >= end) { this.remove(n); return []; }
    if (x <= n.a) { this.moveHead(n, y - n.a); n.rest = 'end'; return [n]; }
    if (y >= end) { this.moveTail(n, x - end); n.rest = 'start'; return [n]; }
    const right = this.split(n, y);
    this.moveTail(n, x - y);
    n.rest = 'start'; right.rest = 'end';
    return [n, right];
  }

  /**
   * `d` frames are put in at frame `f` of a caption. Returns what is said behind it and has to move on with the voice;
   * null when nothing has to, because all of it is said before, or the caption simply lasts over the short pause.
   */
  private partCaption(n: Node, f: number, d: number): Node | null {
    const at = f - n.a, rest = endOf(n) - f, before = this.wordsHeard(n, (x) => x < f), least = (before ? BRIEF : PAUSE) * this.r - OFF_GRID;
    if (before?.every(Boolean) || rest < least) return null;
    if (before && !before.some(Boolean) || at < least) { this.moveHead(n, at); return n; }
    if (d >= PAUSE * this.r - OFF_GRID) return this.split(n, f);
    const t = n.it as Title;
    n.it = withTimes(t, before && t.wordTimes!.map((s, i) => (before[i] ? s : s + d / this.r)));
    n.n += d;
    return null;
  }

  // -------------------------------------------------------------- rippling

  /** Linked clips decide where their sound goes, even if the sound starts a little earlier or later. */
  private anchors(): (n: Node) => number {
    const byGroup = new Map<string, Node[]>();
    for (const m of this.main()) {
      const g = m.it.group;
      if (g) { const list = byGroup.get(g); if (list) list.push(m); else byGroup.set(g, [m]); }
    }
    if (!byGroup.size) return (n) => n.a;
    return (n) => {
      const list = n.it.group ? byGroup.get(n.it.group) : undefined;
      if (!list) return n.a;
      let best = list[0];
      for (const m of list) if (Math.abs(m.a - n.a) < Math.abs(best.a - n.a)) best = m;
      return best.a <= n.a && endOf(best) > n.a ? n.a : best.a;
    };
  }

  /**
   * Makes room: every clip from frame `f` on moves right by `d`, with everything that belongs to it. A caption that is
   * said there is divided. `whole`: it is not, because what was said there comes back.
   */
  openAt(f: number, d: number, skip?: Set<Node>, whole = false): void {
    if (d <= 0) return;
    const anchor = this.anchors();
    for (const n of [...this.nodes]) {
      if (n.gone || n.kind === 'clip' || skip?.has(n) || n.loose || n.pinned || this.isLocked(n)) continue;
      const behind = anchor(n) >= f ? n : !whole && isCaption(n) && n.a < f && endOf(n) > f ? this.partCaption(n, f, d) : null;
      if (behind) behind.a += d;
    }
    for (const n of this.nodes) if (n.kind === 'clip' && !n.gone && n.a >= f) n.a += d;
    for (const m of this.marks) if (!m.held && m.f >= f && m.f0 <= this.end0) m.f += d;
    this.touchMain();
  }

  /**
   * Puts `d` frames of time in at frame `f` of the whole video, the opposite of cutting them out: what runs there is
   * divided, and everything after it moves on. Only what stays in place is left alone.
   */
  insertTime(f: number, d: number): void {
    for (const n of [...this.nodes]) {
      if (n.gone || n.pinned || this.isLocked(n) || endOf(n) <= f) continue;
      const behind = n.a >= f ? n : isCaption(n) ? this.partCaption(n, f, d) : this.split(n, f);
      if (behind) behind.a += d;
    }
    for (const m of this.marks) if (m.f >= f) m.f += d;
    this.touchMain();
  }

  /**
   * Closes stretches of the main track that are empty now. Later clips move left with everything that belongs to
   * them; other items that start inside a stretch stay where they are, captions lose the removed time.
   * `all`: also move what starts after the last clip. `whole`: captions keep their length; with `words` only those
   * of which nobody knows when each word is said. `empty`: there was nothing in the stretches, so no marker goes with it.
   */
  closeRanges(ranges: [number, number][], opts: { all?: boolean; skip?: Set<Node>; whole?: boolean; words?: boolean; empty?: boolean } = {}): void {
    const cuts = ranges.filter(([x, y]) => y > x).sort((p, q) => p[0] - q[0]);
    if (!cuts.length) return;
    /** Removed frames before `f`; for a frame inside a stretch, `inside` says whether its part counts. */
    const before = (f: number, inside: boolean) => {
      let d = 0;
      for (const [x, y] of cuts) { if (f >= y) d += y - x; else { if (inside && f > x) d += f - x; break; } }
      return d;
    };
    const marks = this.marks.filter((m) => !m.gone && !m.held && (opts.all || m.f0 <= this.end0));
    if (!opts.empty) this.dropMarks(marks, cuts);
    const anchor = this.anchors();
    for (const n of this.nodes) {
      if (n.gone || n.kind === 'clip' || n.pinned || opts.skip?.has(n) || this.isLocked(n)) continue;
      if (!opts.all && n.loose) continue;
      if (isCaption(n) && (!opts.whole || opts.words && timesOf(n.it as Title))) {
        const from = n.a, a = from - before(from, true), end = endOf(n) - before(endOf(n), true);
        const gone = (f: number) => cuts.some(([x, y]) => f >= x && f < y);
        if (end <= a || !this.dropWords(n, (f) => !gone(f))) { this.remove(n); continue; }
        const t = n.it as Title;
        n.it = withTimes(t, t.wordTimes?.map((s) => { const f = from + s * this.r; return (f - before(f, true) - a) / this.r; }));
        if (end - a < n.n) n.rest = gone(from) ? 'end' : 'start';
        n.a = a; n.n = end - a;
        this.clampTimes(n);
        continue;
      }
      n.a -= before(anchor(n), false);
      if (n.a < 0) { const cut = -n.a; if (cut < n.n) this.moveHead(n, cut); else n.a = 0; }
    }
    for (const n of this.nodes) if (n.kind === 'clip' && !n.gone) n.a -= before(n.a, false);
    for (const m of marks) m.f -= before(m.f, true);
    this.touchMain();
  }

  /** Markers inside a part that is removed go with it. Where the part of a chapter goes on behind the cut, that chapter stays there. */
  private dropMarks(marks: Mark[], cuts: [number, number][]): void {
    if (!marks.length) return;
    const chapters = marks.filter((m) => m.m.chapter).sort((x, y) => x.f - y.f);
    const end = this.nodes.reduce((last, n) => (n.gone || n.pinned ? last : Math.max(last, endOf(n))), 0);
    for (const [x, y] of cuts) {
      const last = chapters.findLast((m) => m.f < y);
      const stays = last && last.f >= x && end > y && !chapters.some((m) => m.f === y) ? last : null;
      for (const m of marks) if (m.f >= x && m.f < y && m !== stays) m.gone = true;
    }
  }

  /**
   * Keeps the markers on frames `from`..`to` with what lies there, whatever happens in between. Call the result with
   * the new place of each of these frames.
   */
  holdMarks(from: number, to: number): (place: (frame: number, id: string) => number) => void {
    const held = this.marks.filter((m) => !m.gone && !m.held && m.f >= from && m.f < to);
    for (const m of held) m.held = true;
    return (place) => { for (const m of held) { m.f = Math.max(0, Math.round(place(m.f, m.m.id))); m.held = false; } };
  }

  /** Takes the markers on frames `from`..`to` out. */
  takeMarks(from: number, to: number): Marker[] {
    const taken = this.marks.filter((m) => !m.gone && m.f >= from && m.f < to);
    return taken.map((m) => { m.gone = true; return { ...m.m, t: this.time(m.f) }; });
  }

  /** Moves everything on the track of `like` (not the main one) from frame `f` on. */
  shiftTrack(like: Node, f: number, d: number): void {
    for (const n of this.nodes) if (!n.gone && n.track === like.track && sameLane(n.kind, like.kind) && n.a >= f && (!n.pinned || n.origin === like.origin)) n.a += d;
  }

  /** Renumbers tracks so that number `at` is free. */
  insertTrack(lane: 'v' | 'a', at: number): void {
    for (const n of this.nodes) if (!n.gone && n.kind !== 'clip' && (n.kind === 'audio') === (lane === 'a') && n.track >= at) n.track++;
    const next: Record<string, TrackMeta> = {};
    for (const [k, v] of Object.entries(this.tracks)) {
      const num = k[0] === lane ? Number(k.slice(1)) : NaN;
      next[num >= at ? `${lane}${num + 1}` : k] = v;
    }
    if (Object.keys(this.tracks).length) this.tracks = next;
  }

  // -------------------------------------------------------------- finishing

  /**
   * What a cut left of a caption can be too short to read. Without word times it goes away. Words that are still said
   * are never lost: they stay a little longer where there is room, or join the caption that goes on beside them.
   */
  private settleRests(): void {
    const long = Math.ceil(PAUSE * this.r - OFF_GRID);
    for (const n of this.nodes) {
      if (n.gone || !n.rest || !isCaption(n) || n.n >= BRIEF * this.r - OFF_GRID) continue;
      if (!timesOf(n.it as Title)) { this.remove(n); continue; }
      const { before, after } = this.neighbours(n), more = long - n.n, last = this.mainEnd() || Infinity;
      const goOn = () => { if (Math.min(after?.a ?? last, last) - endOf(n) >= more) this.moveTail(n, more); else if (after && isCaption(after)) this.joinCaption(n, after); else return false; return true; };
      const beginEarlier = () => { if (n.a - (before ? endOf(before) : 0) >= more) this.moveHead(n, -more); else if (before && isCaption(before)) this.joinCaption(n, before); else return false; return true; };
      // The end of a sentence belongs to what is said next, its beginning to what was said before.
      const [first, second] = n.rest === 'end' ? [goOn, beginEarlier] : [beginEarlier, goOn];
      if (!first()) second();
    }
  }
  /** `into` also says the words of `n`, which goes. */
  private joinCaption(n: Node, into: Node): void {
    const both = n.a < into.a ? [n, into] : [into, n];
    if (n.a < into.a) this.moveHead(into, n.a - into.a);
    if (endOf(n) > endOf(into)) this.moveTail(into, endOf(n) - endOf(into));
    const times = both.map((x) => timesOf(x.it as Title)?.map((t) => t + this.time(x.a - into.a)));
    into.it = withTimes({ ...into.it as Title, text: both.map((x) => (x.it as Title).text.trim()).join(' ') }, times.every((t) => t !== undefined) ? times.flat() : null);
    this.remove(n);
    n.joined = into;
  }

  /**
   * Captions of one layer never overlap: they often last a little longer than their words, so the earlier one gets
   * shorter. Copies that cover the captions there are a second version; settle() finds a layer of their own for them.
   */
  private settleCaptions(): void {
    const layers = new Map<number, Node[]>();
    for (const n of this.nodes) {
      if (n.gone || !isCaption(n) || this.isLocked(n)) continue;
      const list = layers.get(n.track);
      if (list) list.push(n); else layers.set(n.track, [n]);
    }
    const isCopy = (n: Node) => n.placed && !n.was;
    for (const list of layers.values()) {
      const order = (x: Node, y: Node) => x.a - y.a || x.n - y.n;
      list.sort(order);
      let before: Node | null = null;
      for (let i = 0; i < list.length; i++) {
        const n = list[i], over: number = before ? Math.min(endOf(before), endOf(n)) - n.a : 0;
        if (before && over > 0) {
          if (isCopy(before) !== isCopy(n) && over * 2 >= Math.min(before.n, n.n)) { if (isCopy(before)) before = n; continue; }
          if (before.a < n.a) this.moveTail(before, n.a - endOf(before));
          else if (n.n > 1) {
            // Both begin at once: the shorter one first, and the other one goes on after it.
            const share = Math.min(before.n, n.n >> 1);
            this.moveTail(before, share - before.n);
            this.moveHead(n, share);
            // It may begin after the next ones now.
            list.splice(i, list.length - i, ...list.slice(i).sort(order));
            i--;
            continue;
          }
        }
        before = n;
      }
    }
  }

  /** Items on one track never overlap: whatever was put on top of something moves to the nearest free track. */
  private settle(): void {
    /** Of two that collide, the one with the higher number gives way. */
    const yields = (n: Node) => (n.placed ? 2 : n.pinned || isCaption(n) ? 0 : 1);
    const lanes = new Map<string, Node[]>();
    const top = { v: 0, a: 0 };
    for (const n of this.nodes) {
      if (n.gone || n.kind === 'clip') continue;
      const lane = n.kind === 'audio' ? 'a' : 'v', key = lane + n.track;
      top[lane] = Math.max(top[lane], n.track);
      const list = lanes.get(key);
      if (list) list.push(n); else lanes.set(key, [n]);
    }
    const homeless: Node[] = [];
    for (const [key, list] of lanes) {
      list.sort((x, y) => x.a - y.a || yields(x) - yields(y));
      const kept: Node[] = [];
      for (const n of list) {
        let ok = true;
        while (kept.length && endOf(kept[kept.length - 1]) > n.a) {
          if (yields(kept[kept.length - 1]) > yields(n)) homeless.push(kept.pop()!);
          else { ok = false; break; }
        }
        if (ok) kept.push(n); else homeless.push(n);
      }
      lanes.set(key, kept);
    }
    const fits = (key: string, n: Node): number => {
      const list = lanes.get(key) ?? [];
      let lo = 0, hi = list.length;
      while (lo < hi) { const m = (lo + hi) >> 1; if (list[m].a < n.a) lo = m + 1; else hi = m; }
      const free = (lo === 0 || endOf(list[lo - 1]) <= n.a) && (lo === list.length || list[lo].a >= endOf(n));
      return free ? lo : -1;
    };
    for (const n of homeless.sort((x, y) => x.a - y.a)) {
      const lane = n.kind === 'audio' ? 'a' : 'v', want = n.track;
      for (let step = 1; ; step++) {
        // Pictures only ever move to the front: further back they could vanish behind something.
        const tries = lane === 'a' && want - step >= 1 ? [want + step, want - step] : [want + step];
        const found = tries.find((t) => t <= top[lane] + 1 && !this.tracks[lane + t]?.locked && !this.tracks[lane + t]?.hidden && fits(lane + t, n) >= 0)
          ?? (want + step > top[lane] + 1 ? this.usableTrack(lane, top[lane] + 1) : undefined);
        if (found === undefined) continue;
        n.track = found;
        top[lane] = Math.max(top[lane], found);
        const key = lane + found, list = lanes.get(key) ?? [];
        list.splice(fits(key, n), 0, n);
        lanes.set(key, list);
        break;
      }
    }
  }

  /** A transition belongs to the pair of clips it was made for. */
  private settleTransitions(): void {
    let prev: Node | null = null;
    for (const m of this.main()) {
      const it = m.it as Clip, pair = this.pairs.get(m.origin);
      if (it.transition && pair !== undefined) {
        const from: string | null = prev && endOf(prev) === m.a ? prev.origin : null;
        if (from !== pair) { const { transition: _, ...rest } = it; m.it = rest as Clip; }
      }
      prev = m;
    }
  }

  /**
   * A piece of a sound or title that was cut alone stays linked to the clip that goes on beside it. Any other half that
   * has nothing of its own any more is free, so whatever happens to the first half leaves it alone.
   */
  private settleGroups(): void {
    if (!this.groups.size) return;
    const members = new Map<string, Node[]>(), from = new Map([...this.groups].map(([key, g]) => [g, key.slice(0, key.lastIndexOf('@'))]));
    for (const n of this.nodes) {
      if (n.gone || !n.it.group) continue;
      const list = members.get(n.it.group);
      if (list) list.push(n); else members.set(n.it.group, [n]);
    }
    const isAlone = (g: string) => members.get(g)?.length === 1;
    for (const g of [...from.keys()].reverse()) {
      if (!isAlone(g)) continue;
      const [n] = members.get(g)!, isBeside = (o: Node) => leads(o, n) && o.a < endOf(n) && endOf(o) > n.a;
      let to = from.get(g);
      while (to && !members.get(to)?.some(isBeside)) to = from.get(to);
      if (!to) continue;
      members.delete(g);
      members.get(to)!.push(n);
      n.it = { ...n.it, group: to } as AnyItem;
    }
    for (const g of new Set([...from.keys(), ...from.values()])) {
      if (!isAlone(g)) continue;
      const [n] = members.get(g)!, { group: _, ...it } = n.it as Clip;
      n.it = it as AnyItem;
    }
  }

  private changed(): boolean {
    if (this.tracks !== this.tracks0 || this.marks.some((m) => m.gone || m.f !== m.f0)) return true;
    return this.nodes.some((n) => !n.was || n.gone || n.it !== n.was.it || n.a !== n.was.a || n.n !== n.was.n || n.track !== n.was.track);
  }

  /**
   * The new project; the very same object when nothing changed. Untouched items keep their identity.
   * `always`: also write what was only moved onto the frame grid.
   */
  finish(always = false): Project {
    this.settleRests();
    this.settleCaptions();
    this.settle();
    this.settleTransitions();
    this.settleGroups();
    if (!always && !this.changed()) return this.p;
    const p = this.p;
    const lists: { overlay: Overlay[]; title: Title[]; audio: AudioItem[] } = { overlay: [], title: [], audio: [] };
    for (const n of this.nodes) {
      if (n.gone) continue;
      if (n.it !== n.was?.it) n.it = withoutOldPart(n.it);
      if (!n.was || n.a !== n.was.a || n.track !== n.was.track || (n.kind === 'title' && n.n !== n.was.n)) this.write(n);
      if (n.kind !== 'clip') (lists[n.kind] as AnyItem[]).push(n.it);
    }
    const out: Project = {
      ...p,
      clips: keep(p.clips, this.main().map((m) => m.it as Clip)),
      audio: keep(p.audio, lists.audio),
      titles: keep(p.titles, lists.title),
    };
    if (p.overlays || lists.overlay.length) out.overlays = keep(p.overlays ?? [], lists.overlay);
    if (this.marks.some((m) => m.gone || m.f !== m.f0)) {
      out.markers = oneChapterEach(this.marks.filter((m) => !m.gone).map((m) => (m.f === m.f0 ? m.m : { ...m.m, t: this.time(m.f) })), p.fps);
    }
    if (p.tracks || Object.keys(this.tracks).length) out.tracks = this.tracks;
    return markTidy(out);
  }
}

/** What an item was before its speed changed says nothing any more once another part of the file is used. */
function withoutOldPart<T extends AnyItem>(it: T): T {
  const { beforeSpeed: before, ...rest } = it as Clip;
  return !before || (Math.abs(before.now[0] - rest.in) < 1e-6 && Math.abs(before.now[1] - rest.out) < 1e-6) ? it : rest as AnyItem as T;
}

/** Markers in the order of time, never two chapters on one frame: the one that came later names what follows. */
export function oneChapterEach(markers: Marker[], fps: number): Marker[] {
  const sorted = [...markers].sort((x, y) => x.t - y.t), last = new Map<number, Marker>();
  for (const m of sorted) if (m.chapter) last.set(timeToFrame(m.t, fps), m);
  return sorted.filter((m) => !m.chapter || last.get(timeToFrame(m.t, fps)) === m);
}

/** Frame ranges in order, without overlaps. Empty ones are left out. */
export function mergeRanges(ranges: [number, number][]): [number, number][] {
  const out: [number, number][] = [];
  for (const [a, b] of ranges.filter(([x, y]) => y > x).sort((x, y) => x[0] - y[0])) {
    const last = out[out.length - 1];
    if (last && a <= last[1]) last[1] = Math.max(last[1], b); else out.push([a, b]);
  }
  return out;
}

const keep = <T>(before: T[], after: T[]): T[] => (before.length === after.length && before.every((x, i) => x === after[i]) ? before : after);

type Words = Pick<Title, 'text' | 'wordTimes'>;
/** Text and word times of both halves of a caption that is cut `at` seconds after its start. */
function divideCaption(t: Title, at: number, length: number): [Words, Words] {
  const times = timesOf(t);
  if (!times) { const [a, b] = divideText(t.text, at / length); return [{ text: a }, { text: b }]; }
  // Each half needs a word; a single one stays on both sides.
  const stay = heardWords(t, length, (time) => time < at)!, count = Math.min(times.length - 1, Math.max(1, stay.filter(Boolean).length));
  if (!count) return [t, t].map(({ text, wordTimes }) => ({ text, wordTimes })) as [Words, Words];
  const half = (first: boolean): Words => ({ text: onlyWords(t.text, times.map((_, i) => i < count === first)), wordTimes: first ? times.slice(0, count) : times.slice(count) });
  return [half(true), half(false)];
}

/** Divides a caption where its time is divided, between two words. One word stays on both sides. */
export function divideText(text: string, ratio: number): [string, string] {
  const words = text.trim().split(/\s+/);
  if (words.length < 2) return [text, text];
  const total = words.join(' ').length;
  let at = 1, seen = words[0].length, best = Math.abs(seen / total - ratio);
  for (let i = 1; i < words.length - 1; i++) {
    seen += words[i].length + 1;
    const d = Math.abs(seen / total - ratio);
    if (d < best) { best = d; at = i + 1; }
  }
  return [words.slice(0, at).join(' '), words.slice(at).join(' ')];
}
