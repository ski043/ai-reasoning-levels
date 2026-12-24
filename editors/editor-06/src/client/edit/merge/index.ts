// Two people changed the same project at the same time. Both started from `base`, so what each of them did can be told
// and put together, item by item and field by field. Only where both changed the same thing in different ways somebody
// has to decide; `contradictions` names these, and the project has them the way `mine` has them.
import { itemLength, localOf, rateValue, timeToFrame, type MediaLookup } from '@shared/timing';
import type { AnimProp, AnyItem, Clip, Effect, Keyframes, Marker, Overlay, Project, Title, TrackMeta } from '@shared/types';
import { wordsOf } from '@shared/words';
import { markTidy, normaliseProject } from '../normalise';
import { setProjectSize } from '../project';
import { itemName } from '../select';
import { timesOf, withTimes } from '../word-times';
import { Work, type Kind } from '../work';
import { mergeKeyframes, type Version } from './keyframes';
import { mergeRows, type Row } from './order';
import { cutTo, isSameEdge, joinedPace, lengthOf, near, outerPart, partsOf, piecesOf, rangeOf, stillPiecesOf, usedPart, type Entry, type Items, type Part, type Range, type StillPiece } from './pieces';
import { goesOn, Ground, isSamePlace, type Root, type Thing } from './places';
import { alike, mergeFields, mergeList, mergeValue, type Clash } from './values';

export interface Merged {
  project: Project;
  /** For people: "Volume of “beach.mp4”". Empty when nothing is in the way of each other. */
  contradictions: string[];
}

/** One of the three versions. */
interface Side { p: Project; items: Items; ground: Ground; row: Row; /** Items cut from ones of the base, and from which. */ pieces: Map<string, string>; stills: Map<string, StillPiece> }

const NAMES: Record<string, string> = {
  volume: 'Volume', pan: 'Balance', fadeIn: 'Fades', fadeOut: 'Fades', muted: 'Sound', audioFx: 'Sound', keepPitch: 'Sound', duck: 'Sound', synced: 'Sound', beats: 'Beats', x: 'Position', y: 'Position', scale: 'Size', size: 'Size', width: 'Width', height: 'Height',
  rotation: 'Rotation', crop: 'Crop', fit: 'Size', opacity: 'Opacity', color: 'Colour', look: 'Look', lut: 'Look', effects: 'Effects', in: 'Length', out: 'Length', length: 'Length', speed: 'Speed', speedCurve: 'Speed', slowMotion: 'Smooth slow motion',
  reverse: 'Direction', text: 'Text', wordTimes: 'Text', broken: 'Text', font: 'Font', mediaId: 'File', transition: 'Transition', keyframes: 'Animation', place: 'Place on the timeline', name: 'Name', mask: 'Mask', background: 'Background', fps: 'Frame rate', master: 'Overall volume',
};
/** Placed by the timeline, or merged on their own. */
const APART = new Set(['id', 'start', 'end', 'track', 'keyframes', 'effects', 'group', 'text', 'wordTimes', 'in', 'out', 'speed', 'speedCurve', 'reverse', 'beforeSpeed']);
/** How it runs is one thing: half of it from one person and half from the other is what nobody wanted. */
const paceOf = (x: AnyItem) => { const { speed, speedCurve, reverse } = x as Clip; return { speed, speedCurve, reverse }; };
/** Found out from the sound of the file, so not true for the one it was replaced with. */
const HEARD = ['beats', 'synced'];
/** Changing only these does not stand against somebody else's removing the item. */
const SLIGHT = new Set(['start', 'end', 'track', 'group', 'in', 'out', 'transition', 'backdrop', 'kind', 'pinned', 'beforeSpeed']);

function sideOf(p: Project, root: Root, isStill: (x: AnyItem) => boolean, base?: Side): Side {
  const items: Items = new Map(), clips = [...p.clips].sort((a, b) => a.start - b.start);
  for (const item of p.clips) items.set(item.id, { kind: 'clip', item });
  for (const item of p.overlays ?? []) items.set(item.id, { kind: 'overlay', item });
  for (const item of p.titles) items.set(item.id, { kind: 'title', item });
  for (const item of p.audio) items.set(item.id, { kind: 'audio', item });
  const row: Row = { ids: clips.map((c) => c.id), gap: new Map(), length: new Map() };
  let end = 0;
  for (const c of clips) { row.gap.set(c.id, Math.max(0, c.start - end)); row.length.set(c.id, itemLength(c)); end = c.start + itemLength(c); }
  return { p, items, ground: new Ground(p, root), row, pieces: base ? piecesOf(base.items, items, base.p.fps) : new Map(), stills: base ? stillPiecesOf(base.items, items, isStill) : new Map() };
}

/** `now` with the very objects of `known` where nothing is different, so that equal states share their items. */
export function sharing(known: Project, now: Project): Project {
  const all = new Map<string, AnyItem>([...known.clips, ...(known.overlays ?? []), ...known.titles, ...known.audio].map((x) => [x.id, x]));
  const kept = <T extends AnyItem>(list: T[]): T[] => list.map((x) => { const old = all.get(x.id); return old && alike(old, x) ? old as T : x; });
  return { ...now, clips: kept(now.clips), titles: kept(now.titles), audio: kept(now.audio), ...(now.overlays ? { overlays: kept(now.overlays) } : {}) };
}

/** `undoing`: `theirs` is an own state from before `base`. What only one of them has is gone, whatever was done to it since; pieces of what is whole in `theirs` are joined again. */
export function mergeProjects(baseIn: Project, mineIn: Project, theirsIn: Project, media: MediaLookup, { undoing = false } = {}): Merged {
  if (theirsIn === baseIn) return { project: mineIn, contradictions: [] };
  if (mineIn === baseIn) return { project: theirsIn, contradictions: [] };
  const found = new Set<string>(), size = sizeOf(baseIn, mineIn, theirsIn, () => found.add('Size of the video'));
  const isStill = (x: AnyItem) => !(x as Clip).mediaId || media((x as Clip).mediaId)?.type === 'image';
  const joining = new Map<string, string>(), stillJoining = new Map<string, StillPiece>();
  const root: Root = (id) => { const from = mine.pieces.get(id) ?? theirs.pieces.get(id) ?? id; return joining.get(from) ?? stillJoining.get(from)?.origin ?? from; };
  const load = (p: Project, from?: Side) => sideOf(normaliseProject(resized(p, size, media)), root, isStill, from);
  const base = load(baseIn), mine = load(mineIn, base);
  let theirs = load(sized(theirsIn, baseIn, base.p, media), base);
  const twins = twinsOf(base, mine, theirs, isStill);
  if (twins.size) theirs = load(renamed(theirs.p, twins), base);
  if (undoing) {
    for (const [id, from] of piecesOf(theirs.items, base.items, base.p.fps)) joining.set(id, from);
    for (const [id, from] of stillPiecesOf(theirs.items, base.items, isStill)) stillJoining.set(id, from);
  }
  const nameOf = (x: AnyItem) => `“${itemName(x, (id) => media(id) as { name: string } | undefined)}”`;
  const clashAt = (x: AnyItem): Clash => (field) => found.add(`${NAMES[field] ?? 'Look'} of ${nameOf(x)}`);

  const fps = mergeValue(base.p.fps, mine.p.fps, theirs.p.fps, 'fps', () => found.add('Frame rate')) as number;
  const version = (side: Side, item: AnyItem): Version => ({ item, still: isStill(item), fps: side.p.fps });

  // -------------------------------------------------------------- what is there, and how it looks

  const items: Items = new Map();
  const clashOver = (x: AnyItem) => found.add(`${nameOf(x)} was removed by one and changed by the other`);
  const both = (id: string): Entry | null => {
    const b = base.items.get(id), m = mine.items.get(id), t = theirs.items.get(id);
    if (!m || !t) {
      const x = (m ?? t)!;
      if (!b) return x;
      // One of them removed it. That counts, unless the other one worked on it meanwhile.
      if (undoing || !hasNews(b.item, x.item)) return null;
      clashOver(x.item);
      return m ?? null;
    }
    if (b && t.item === b.item) return m;
    if (b && m.item === b.item) return t;
    const kind = b && m.kind === b.kind ? t.kind : m.kind;
    return { kind, item: mergeItem(b?.item ?? m.item, m.item, t.item, kind) };
  };
  /** Items whose part of the file was put together here, and what may say how they were before. */
  const exact = new Map<string, { part: Range; from: Clip[] }>();
  /** `mine`, `theirs`: the part of the file that they have, where it is known better than from the item. `all`: the part that comes out, and how it runs. */
  const mergeItem = (b: AnyItem, m: AnyItem, t: AnyItem, kind: Kind, known: { mine?: Range; theirs?: Range; all?: Range; pace?: Pick<Clip, 'speed' | 'speedCurve'> | null } = {}): AnyItem => {
    const isPlayed = kind !== 'title' && !isStill(m), note = (part: Range) => { if (isPlayed) exact.set(m.id, { part, from: [m, t, b] as Clip[] }); };
    if (!known.all) for (const [x, y, z] of [[m, t, b], [t, m, b]]) if (alike(y, z) || alike(x, y)) { note(usedPart(x)); return x; }
    const clash = clashAt(m), key = (o: AnyItem, k: string) => (o as unknown as Record<string, unknown>)[k];
    const out = mergeFields(b, m, t, (k) => (APART.has(k) ? null : k), clash);
    out.id = m.id;
    if (out.mediaId !== key(b, 'mediaId')) for (const k of HEARD) { const of = key(out.mediaId === key(m, 'mediaId') ? m : t, k); if (of) out[k] = of; else delete out[k]; }
    if (kind === 'title') {
      const words = (o: AnyItem) => ({ text: key(o, 'text'), times: key(o, 'wordTimes') }), from = alike(words(m), words(b)) ? t : m;
      if (from === m && !alike(words(t), words(b)) && !alike(words(m), words(t))) clash('text');
      out.text = key(from, 'text');
      if (key(from, 'wordTimes')) out.wordTimes = key(from, 'wordTimes');
      const long = (o: AnyItem) => Math.round(((o as Title).end - o.start) * 1e6) / 1e6;
      out.start = 0;
      out.end = known.all ? known.all[1] - known.all[0] : mergeValue(long(b), long(m), long(t), 'length', clash);
    } else {
      const parts = [usedPart(b), known.mine ?? usedPart(m), known.theirs ?? usedPart(t)], owner = alike(paceOf(m), paceOf(b)) ? t : m, other = owner === m ? t : m;
      if (owner === m && !alike(paceOf(t), paceOf(b)) && !alike(paceOf(m), paceOf(t))) clash(alike({ ...paceOf(m), reverse: 0 }, { ...paceOf(t), reverse: 0 }) ? 'reverse' : 'speed');
      // What only rounding did to the present state must not stand in the way of an undo.
      if (undoing) parts[1] = parts[1].map((v, i) => (isSameEdge(v, parts[0][i], m, b, fps) ? parts[0][i] : v)) as Range;
      let [from, to] = known.all ?? ([0, 1] as const).map((i) => mergeValue(parts[0][i], parts[1][i], parts[2][i], 'length', clash) as number);
      if (to - from < 1e-3) { clash('length'); [from, to] = parts[1]; }
      // As long as it uses what it used before, it stays rounded to whole frames as it was.
      const pace = { ...paceOf(owner), ...(known.pace ? { speed: undefined, speedCurve: undefined, ...known.pace } : {}) };
      const whole = [owner, other].find((o) => alike(paceOf(o), pace) && alike(usedPart(o), [from, to])) as Clip | undefined;
      Object.assign(out, pace, { in: whole?.in ?? from, out: whole?.out ?? to }, whole?.beforeSpeed ? { beforeSpeed: whole.beforeSpeed } : {});
      for (const k of Object.keys(pace)) if (out[k] === undefined) delete out[k];
      if (!whole?.beforeSpeed) note([from, to]);
    }
    const track = (o: AnyItem) => key(o, 'track') as number | undefined, tracks = [track(m), track(t)];
    if (kind !== 'clip') out.track = track(m) === track(b) ? track(t) : track(t) === track(b) ? track(m) : Math.max(...tracks.map((x) => x ?? 1));
    const groups = [key(m, 'group'), key(t, 'group')] as (string | undefined)[];
    const group = groups[0] === key(b, 'group') ? groups[1] : groups[1] === key(b, 'group') ? groups[0] : groups.map((g) => g ?? '').sort()[1];
    if (group) out.group = group;
    const effects = mergeList((b as Clip).effects ?? [], (m as Clip).effects ?? [], (t as Clip).effects ?? [], (x, y, z) => mergeValue(x, y, z, 'effects', clash) as Effect);
    if (effects.length) out.effects = effects;
    const curves = curvesOf(b, m, t, out as unknown as AnyItem, () => clash('keyframes'));
    if (Object.keys(curves).length) out.keyframes = curves;
    return out as unknown as AnyItem;
  };
  const curvesOf = (b: AnyItem, m: AnyItem, t: AnyItem, into: AnyItem, clash: () => void): Keyframes => {
    const all = [b, m, t].flatMap((x) => Object.keys((x as Clip).keyframes ?? {})) as AnimProp[], out: Keyframes = {};
    for (const prop of new Set(all)) {
      const list = mergeKeyframes(prop, version(base, b), version(mine, m), version(theirs, t), { item: into, still: isStill(into), fps }, clash);
      if (list.length) out[prop] = list;
    }
    return out;
  };

  // -------------------------------------------------------------- what one of them divided

  /** Pieces that lie on tracks of their own, where the other one changed the whole. */
  const chains: { side: Side; parts: Part[]; was: AnyItem; whole: AnyItem }[] = [];
  const partOf = (b: AnyItem, whole: AnyItem, fps: number, x: Part, parts: Part[]) => cutTo(whole, x.item, outerPart(b, whole, isStill(b), x, parts), isStill(b), fps);
  /** Worked on after the cut, not only cut. */
  const isWorkedOn = (whole: AnyItem, x: Part, parts: Part[]): boolean => {
    const was = partOf(whole, whole, base.p.fps, x, parts) as Title, now = x.item as Title, words = (s: string) => s.trim().replace(/\s+/g, ' ');
    const isOnlyCut = was.caption && [now.text, parts.map((y) => (y.item as Title).text).join(' ')].some((s) => words(s) === words(was.text));
    return hasNews(isOnlyCut ? { ...was, text: now.text, wordTimes: now.wordTimes } : was, now);
  };
  const cutBy = (side: Side, id: string) => partsOf(id, base.items.get(id)!.item, side.items, side.pieces, side.stills, isStill(base.items.get(id)!.item), base.p.fps);
  const known = (x: Part): Range | undefined => (isStill(x.item) ? undefined : rangeOf(x));
  /** A piece of an item whose length had been rounded has its curve from that length. When that is all, it runs like `was`. */
  const asCut = (b: Entry, was: AnyItem, x: Part, parts: Part[]): AnyItem => {
    const { beforeSpeed, ...rounded } = b.item as Clip;
    return beforeSpeed && (x.item as Clip).speedCurve && alike(paceOf(partOf(rounded, rounded, base.p.fps, x, parts)), paceOf(x.item)) ? { ...x.item, ...paceOf(was) } : x.item;
  };
  /** All that comes of an item that at least one of them divided. null: it is gone. */
  const divide = (id: string, out: Map<string, Entry | null>): void => {
    const b = base.items.get(id)!, [byMine, byTheirs] = [cutBy(mine, id), cutBy(theirs, id)];
    if (!byMine.length && !byTheirs.length) return;
    for (const x of [b, ...byMine, ...byTheirs]) out.set(x.item.id, null);
    const keep = (x: Part, item = x.item) => out.set(x.item.id, { kind: x.kind, item });
    if (byMine.length && byTheirs.length) {
      const same = sameParts(id, byMine, byTheirs);
      if (!same) { clashAt(b.item)('length'); for (const x of byMine) keep(x); return; }
      const lost = [...byMine.filter((x) => !same.has(x)), ...byTheirs.filter((y) => ![...same.values()].includes(y))];
      for (const [x, y] of same) { const was = partOf(b.item, b.item, base.p.fps, x, byMine); keep(x, mergeItem(was, asCut(b, was, x, byMine), asCut(b, was, y, byTheirs), x.kind, { mine: known(x), theirs: known(y) })); }
      for (const x of lost) if (!undoing && isWorkedOn(b.item, x, byMine.includes(x) ? byMine : byTheirs)) { clashOver(b.item); if (byMine.includes(x)) keep(x); }
      return;
    }
    const isMine = byMine.length > 0, [side, other, parts] = isMine ? [mine, theirs, byMine] : [theirs, mine, byTheirs];
    let o = other.items.get(id);
    if (!o) {
      if (undoing || !parts.some((x) => isWorkedOn(b.item, x, parts))) return;
      clashOver(b.item);
      if (isMine) for (const x of parts) keep(x);
      return;
    }
    if (o.kind === b.kind && alike(o.item, b.item)) { for (const x of parts) keep(x); return; }
    const problem = doubt(b, o, parts, isStill(b.item), undoing);
    if (problem) {
      clashAt(b.item)(problem);
      const left = side.items.get(id);
      if (!isMine) { out.set(id, left ? { kind: o.kind, item: mergeItem(b.item, o.item, withFrom(left.item, b.item, [...WHOLE, ...EDGES]), o.kind) } : o); return; }
      o = { kind: b.kind, item: withFrom(o.item, b.item, WHOLE) };
    }
    for (const x of parts) {
      const was = partOf(b.item, b.item, base.p.fps, x, parts), now = partOf(b.item, o.item, other.p.fps, x, parts);
      const own = asCut(b, was, x, parts);
      keep(x, isMine ? mergeItem(was, own, now, x.kind, { mine: known(x) }) : mergeItem(was, now, own, x.kind, { theirs: known(x) }));
    }
    if (b.kind !== 'clip') chains.push({ side, parts, was: b.item, whole: o.item });
  };
  /**
   * Undoing a cut makes the item whole again, as far as its pieces are still there. What somebody else took out since then
   * stays out, and what they kept stays, also when that is not the piece with the id of the whole.
   */
  const rejoin = (id: string, out: Map<string, Entry | null>): void => {
    const { kind, item: whole } = theirs.items.get(id)!, still = isStill(whole), cut = partsOf(id, whole, base.items, joining, stillJoining, still, base.p.fps);
    if (!cut.length || cut.some((p) => p.kind !== kind)) return;
    const [first, last]: Range = still ? [0, lengthOf(whole)] : usedPart(whole), back = !!(whole as Clip).reverse && !still;
    const left = cut.flatMap((p, i) => {
      const pieces = cutBy(mine, p.item.id), now = mine.items.get(p.item.id), at = still ? p.from : 0;
      const all: Part[] = pieces.length ? pieces.map((x) => ({ ...x, from: x.from + at, to: x.to + at })) : now ? [{ ...now, from: at + (still ? 0 : usedPart(now.item)[0]), to: at + (still ? lengthOf(now.item) : usedPart(now.item)[1]) }] : [];
      return all.map((x, k) => {
        const it = x.item as Clip, old = p.item as Clip, isSame = x.kind === kind && it.mediaId === old.mediaId && !!it.reverse === !!old.reverse, edge = (a: number, b: number) => isSame && isSameEdge(a, b, it, old, fps);
        return { x, i, p, isSame, opens: !k && edge(x.from, p.from), closes: k === all.length - 1 && edge(x.to, p.to) };
      });
    });
    for (const { item } of [...cut, ...left.map((s) => s.x)]) out.set(item.id, null);
    const runs: (typeof left)[] = [];
    for (const s of left) { const before = runs.at(-1)?.at(-1); if (before?.closes && s.opens && s.i === before.i + 1) runs.at(-1)!.push(s); else runs.push([s]); }
    for (const run of runs) {
      const [a, z] = [run[0], run.at(-1)!], lead = run.find((s) => s.x.item.id === id) ?? (back ? z : a), { x, p } = lead;
      if (!lead.isSame) { out.set(x.item.id, x); continue; }
      // What the undone step itself took out comes back, too. Beside a piece that was removed or trimmed since then there is certain to be room for it only on the main track.
      const isFree = kind === 'clip';
      const from = !a.opens ? a.x.from : !a.i ? first : isFree ? cut[a.i - 1].to : a.p.from;
      const to = !z.closes ? z.x.to : z.i === cut.length - 1 ? last : isFree ? cut[z.i + 1].from : z.p.to;
      const range: Range = [Math.max(from, first), Math.min(to, last)], pieces = cutBy(mine, p.item.id);
      const was = pieces.length ? partOf(p.item, p.item, base.p.fps, still ? { ...x, from: x.from - p.from, to: x.to - p.from } : x, pieces) : p.item;
      const before = alike(range, [first, last]) ? { ...whole, id: x.item.id } : cutTo(whole, x.item, range, still, theirs.p.fps);
      const isRepaced = !still && run.length > 1 && run.some((s) => !alike(paceOf(s.p.item), paceOf(s.x.item)));
      const item = mergeItem(was, x.item, before, kind, { all: still ? [0, to - from] : [from, to], pace: isRepaced ? joinedPace(run.map((s) => s.x), [from, to]) : null });
      out.set(x.item.id, { kind, item: (whole as Title).caption ? asSaid(item as Title, whole as Title, run.map((s) => s.x), from) : item });
    }
  };
  const divided = new Map<string, Entry | null>();
  for (const id of new Set([...joining.values(), ...[...stillJoining.values()].map((p) => p.origin)])) rejoin(id, divided);
  for (const id of new Set([mine, theirs].flatMap(originsOf))) if (!divided.has(id)) divide(id, divided);

  for (const id of new Set([...base.items.keys(), ...mine.items.keys(), ...theirs.items.keys()])) {
    const x = divided.has(id) ? divided.get(id) : mine.items.has(id) || theirs.items.has(id) ? both(id) : null;
    if (x) items.set(id, x);
  }
  // -------------------------------------------------------------- the main track

  const clips = layClips(base, mine, theirs, items, fps, (id) => clashAt(items.get(id)!.item)('place'));

  // -------------------------------------------------------------- what lies over and under it

  const ground = new Ground({ clips, fps }, root), same = [mine, theirs].map((s) => alike(rowText(s), rowText(base)));
  const snap = (t: number) => timeToFrame(Math.max(0, t), fps) / rateValue(fps);
  const place = (b: Thing | undefined, m: Thing | undefined, t: Thing | undefined, clash: () => void): number => {
    const pick = (side: Side, x: Thing) => {
      // The clips are where this side has them, so it knows best.
      if (same[side === mine ? 1 : side === theirs ? 0 : 2] ?? (same[0] && same[1])) return x.start;
      const at = side.ground.placeOf(x);
      return ground.timeOf(at, x.start) ?? side.ground.beside(x, ground);
    };
    if (!m || !t) return pick(m ? mine : theirs, (m ?? t)!);
    const was = b && base.ground.placeOf(b), stayed = (x: Thing) => !!b && Math.abs(x.start - b.start) < 1e-4 && !x.pinned === !b.pinned;
    const moved = (side: Side, x: Thing) => !was || !(isSamePlace(was, side.ground.placeOf(x), root, undoing ? 0.55 : undefined) || (was.at === 'time' && stayed(x)));
    // Where its picture was cut away it could only stay at its time. Nobody put it there.
    const left = (side: Side, x: Thing) => !!was && stayed(x) && side.ground.timeOf(was, x.start) === null;
    const byMine = moved(mine, m), byTheirs = moved(theirs, t);
    if (byMine && byTheirs && !isSamePlace(mine.ground.placeOf(m), theirs.ground.placeOf(t), root)) {
      if (left(mine, m)) return pick(theirs, t);
      if (!left(theirs, t)) clash();
    }
    if (byMine) return pick(mine, m);
    if (byTheirs) return pick(theirs, t);
    // Nobody touched it: it follows its clip, exactly as with the one who moved that.
    return same[1] ? m.start : same[0] ? t.start : pick(base, b!);
  };
  for (const [id, x] of items) {
    if (x.kind === 'clip') continue;
    const [b, m, t] = [base, mine, theirs].map((s) => { const e = s.items.get(id); return e && e.kind !== 'clip' ? (e.item as Thing) : undefined; });
    const start = m || t ? place(b, m, t, () => clashAt(x.item)('place')) : x.item.start;
    if (x.kind !== 'title') { items.set(id, { kind: x.kind, item: at(x.item, snap(start)) }); continue; }
    const title = x.item as Title;
    const moved = at(title, snap(start));
    items.set(id, { kind: 'title', item: moved === title ? title : { ...moved, end: moved.start + (title.end - title.start) } });
  }
  // Pieces that lie where the cut left them follow each other also when the other one moved the whole or changed how fast it runs.
  for (const { side, parts, was, whole } of chains) {
    if (near(whole.start, was.start) && alike(paceOf(whole), paceOf(was))) continue;
    const inTime = [...parts].sort((x, y) => x.item.start - y.item.start), isLinked = (x: AnyItem) => !!x.group && side.p.clips.some((c) => c.group === x.group);
    const since = (item: AnyItem, x: Part) => (isStill(item) ? x.from : localOf(item as Clip, (item as Clip).reverse ? x.to : x.from));
    inTime.forEach((x, i) => {
      const before = inTime[i - 1], now = items.get(x.item.id), last = before && items.get(before.item.id);
      if (!now || isLinked(x.item) || !near(x.item.start - (before?.item ?? was).start, since(was, x) - (before ? since(was, before) : 0))) return;
      // The first one is where the item was, or, when the beginning was removed, as far behind that as it always was.
      if (!last && x.item.id === was.id) return;
      const start = last ? Math.max(snap(last.item.start + since(whole, x) - since(whole, before)), snap(last.item.start + lengthOf(last.item)))
        : snap(place(was as Thing, was as Thing, whole as Thing, () => undefined) + since(whole, x));
      const item = at(now.item, start);
      items.set(x.item.id, { kind: now.kind, item: 'end' in item ? { ...item, end: start + lengthOf(now.item) } : item });
    });
  }
  const markers = mergeList<Marker>(base.p.markers ?? [], mine.p.markers ?? [], theirs.p.markers ?? [], (b, m, t) => (
    { ...mergeFields(b ?? {}, m, t, (k) => (k === 't' ? null : k), () => found.add(`Marker “${m.name || 'without a name'}”`)), t: 0 } as Marker
  )).map((x) => {
    const [b, m, t] = [base, mine, theirs].map((s) => { const e = s.p.markers?.find((y) => y.id === x.id); return e && { id: e.id, start: e.t }; });
    return { ...x, t: snap(place(b, m, t, () => found.add(`Marker “${x.name || 'without a name'}”`))) };
  }).sort((a, b) => a.t - b.t);

  // -------------------------------------------------------------- the project itself

  const rest = mergeFields(base.p, mine.p, theirs.p, (k) => (['id', 'version', 'clips', 'overlays', 'titles', 'audio', 'markers', 'tracks', 'fps', 'width', 'height'].includes(k) ? null : k), (k) => found.add(NAMES[k] === 'Name' ? 'Name of the project' : NAMES[k] ?? 'Project settings'));
  const tracks = mergeFields(base.p.tracks ?? {}, mine.p.tracks ?? {}, theirs.p.tracks ?? {}, (k) => k, () => found.add('Track settings')) as Record<string, TrackMeta>;
  const listed = <T extends AnyItem>(kind: Kind): T[] => [...items.values()].filter((x) => x.kind === kind).map((x) => x.item as T);
  const joined: Project = {
    ...(rest as unknown as Project), ...size, fps, id: mine.p.id, version: theirs.p.version,
    clips, titles: listed<Title>('title'), audio: listed('audio'), overlays: listed<Overlay>('overlay'), markers, tracks,
  };
  for (const key of ['overlays', 'markers', 'tracks'] as const) if (!mine.p[key] && !theirs.p[key]) delete joined[key];
  const project = tidy(joined, media, new Set([...items.keys()].filter((id) => !base.items.has(id))));
  return { project: noteRounding(project, exact), contradictions: [...found] };
}

/** Items last whole frames. What that changed in a part that was put together is written down like after a change of speed, so the next speed, and the next merge, start from the part that was meant. */
function noteRounding(p: Project, exact: Map<string, { part: Range; from: Clip[] }>): Project {
  if (!exact.size) return p;
  const isWhole = (n: number) => Math.abs(n - Math.round(n)) < 1e-3;
  const note = <T extends AnyItem>(x: T): T => {
    const it = x as Clip, made = exact.get(x.id);
    if (!made || alike(usedPart(x), made.part)) return x;
    const [from, to] = made.part, pace = ({ speed, speedCurve }: Pick<Clip, 'speed' | 'speedCurve'>) => ({ ...(speed ? { speed } : {}), ...(speedCurve ? { speedCurve } : {}) });
    // A state before counts only if this part had whole frames in it.
    const before = made.from.flatMap((s): Pick<Clip, 'in' | 'out' | 'speed' | 'speedCurve'>[] => (s.beforeSpeed ? [s, s.beforeSpeed] : [s]))
      .find((s) => !alike(pace(s), pace(it)) && (!s.speedCurve || (near(s.in, from) && near(s.out, to))) && isWhole(itemLength({ ...pace(s), in: from, out: to }) * rateValue(p.fps)));
    return before ? { ...x, beforeSpeed: { in: from, out: to, ...pace(before), now: [it.in, it.out] } } : x;
  };
  return markTidy({ ...p, clips: p.clips.map(note), audio: p.audio.map(note), ...(p.overlays ? { overlays: p.overlays.map(note) } : {}) });
}

const rowText = (s: Side) => [s.row.ids, ...s.row.ids.map((id) => [Math.round(s.row.gap.get(id)! * 1e4), Math.round(s.row.length.get(id)! * 1e4), Math.round((s.items.get(id)!.item as Clip).in * 1e4)])];

/** More than another place or other edges. */
const hasNews = (before: AnyItem, after: AnyItem): boolean => before !== after
  && [...new Set([...Object.keys(before), ...Object.keys(after)])].some((k) => !SLIGHT.has(k) && k !== 'keyframes' && !alike((before as unknown as Record<string, unknown>)[k], (after as unknown as Record<string, unknown>)[k]));

// ---------------------------------------------------------------- items that were divided

const originsOf = (s: Side): string[] => [...s.pieces.values(), ...[...s.stills.values()].map((p) => p.origin)];

/** The pieces of both that are the same part of the item, or null when they cut it in different ways. */
function sameParts(id: string, mine: Part[], theirs: Part[]): Map<Part, Part> | null {
  const out = new Map<Part, Part>(), overlap = (x: Part, y: Part) => Math.min(x.to, y.to) - Math.max(x.from, y.from) > 1e-3;
  for (const x of mine) {
    const [y, more] = theirs.filter((z) => overlap(x, z));
    if (!y) continue;
    const isSame = (near(x.from, y.from) || (x === mine[0] && y === theirs[0])) && (near(x.to, y.to) || (x === mine.at(-1) && y === theirs.at(-1)));
    if (more || !isSame || (x.item.id === id) !== (y.item.id === id) || [...out.values()].includes(y)) return null;
    out.set(x, y);
  }
  return out;
}
/** Both cut an item at the same place: their right halves are one and the same thing. Ids of theirs, and what mine are called. */
function twinsOf(base: Side, mine: Side, theirs: Side, isStill: (x: AnyItem) => boolean): Map<string, string> {
  const out = new Map<string, string>(), other = new Set(originsOf(theirs));
  for (const id of new Set(originsOf(mine).filter((x) => other.has(x)))) {
    const { item } = base.items.get(id)!, [a, b] = [mine, theirs].map((s) => partsOf(id, item, s.items, s.pieces, s.stills, isStill(item), base.p.fps));
    for (const [x, y] of sameParts(id, a, b) ?? []) if (x.item.id !== y.item.id) out.set(y.item.id, x.item.id);
  }
  return out;
}
function renamed(p: Project, names: Map<string, string>): Project {
  const as = <T extends AnyItem>(list: T[]) => list.map((x) => (names.has(x.id) ? { ...x, id: names.get(x.id)! } : x));
  return { ...p, clips: as(p.clips), titles: as(p.titles), audio: as(p.audio), ...(p.overlays ? { overlays: as(p.overlays) } : {}) };
}

/** A caption with the words of its `parts`; its first second is `from` of `whole`. */
function asSaid(x: Title, whole: Title, parts: Part[], from: number): Title {
  const titles = parts.map((p) => p.item as Title), text = titles.map((t) => t.text.trim()).filter(Boolean).join(' '), times = titles.map(timesOf);
  if (near(from, 0) && wordsOf(text).join(' ') === wordsOf(whole.text).join(' ')) return withTimes({ ...x, text: whole.text }, whole.wordTimes);
  return withTimes({ ...x, text }, times.every((t) => t) ? times.flatMap((t, i) => t!.map((at) => at + parts[i].from - from)) : null);
}

/** What makes it another item, and so nothing that could be said of a piece. */
const WHOLE = ['kind', 'track', 'pinned', 'mediaId', 'in', 'out', 'end', 'start', 'speed', 'speedCurve', 'reverse', 'beforeSpeed'];
/** What belongs to an edge of an item, or to a part of it. */
const EDGES = ['fadeIn', 'fadeOut', 'animIn', 'animOut', 'transition', 'keyframes', 'group', 'text', 'wordTimes'];
function withFrom(x: AnyItem, source: AnyItem, keys: string[]): AnyItem {
  const out = { ...x } as unknown as Record<string, unknown>, from = source as unknown as Record<string, unknown>;
  for (const k of keys) if (from[k] === undefined) delete out[k]; else out[k] = from[k];
  return out as unknown as AnyItem;
}
/** Why it is not clear what a change to the whole item means for its pieces: the field that somebody has to decide about. */
function doubt(before: Entry, after: Entry, parts: Part[], isStill: boolean, undoing: boolean): string | null {
  const b = before.item as Clip, a = after.item as Clip;
  if (after.kind !== before.kind) return 'place';
  if (a.mediaId !== b.mediaId) return 'mediaId';
  if (isStill) return near(lengthOf(a), lengthOf(b)) ? null : 'length';
  if (!!a.reverse !== !!b.reverse) return 'reverse';
  const [from, to] = usedPart(b), [start, end] = usedPart(a), isFirst = near(start, from), isLast = near(end, to);
  // An edge may move as long as every piece keeps something, and not further out where a piece was removed. With both it plays another part of the file.
  const [head, tail] = [parts[0], parts.at(-1)!], isFirstClear = isFirst || (start < head.to - 1e-3 && (start > from || near(head.from, from))), isLastClear = isLast || (end > tail.from + 1e-3 && (end < to || near(tail.to, to)));
  return isFirstClear && isLastClear && (isFirst || isLast || (undoing && start < from && end > to)) ? null : 'length';
}

/** The size that all versions are brought to, so that what is new in one of them fits the others. */
function sizeOf(base: Project, mine: Project, theirs: Project, clash: () => void): Pick<Project, 'width' | 'height'> {
  const [b, m, t] = [base, mine, theirs].map(({ width, height }) => ({ width, height }));
  if (!alike(m, b) && !alike(t, b) && !alike(m, t)) clash();
  return alike(m, b) ? t : m;
}
const resized = (p: Project, { width, height }: Pick<Project, 'width' | 'height'>, media: MediaLookup): Project =>
  (p.width === width && p.height === height ? p : { ...setProjectSize(p, width, height, media), width, height });
/** `p` in the size of `goal`, which is `base` in that size. Fields that only follow from a change of size by `p` itself are those of `goal`: the way through a third size leaves traces. */
function sized(p: Project, base: Project, goal: Project, media: MediaLookup): Project {
  const before = resized(base, p, media), out = resized(p, goal, media);
  if (before === base || out === p) return out;
  const all = (x: Project) => new Map<string, AnyItem>([...x.clips, ...(x.overlays ?? []), ...x.titles, ...x.audio].map((i) => [i.id, i]));
  const [own, was, is] = [p, before, goal].map(all), key = (x: AnyItem | undefined, k: string) => (x as unknown as Record<string, unknown> | undefined)?.[k];
  const as = <T extends AnyItem>(list: T[]): T[] => list.map((x) => {
    const a = own.get(x.id), b = was.get(x.id), c = is.get(x.id);
    return b && c ? withFrom(x, c, [...new Set([...Object.keys(x), ...Object.keys(c)])].filter((k) => alike(key(a, k), key(b, k)))) as T : x;
  });
  return { ...out, clips: as(out.clips), titles: as(out.titles), audio: as(out.audio), ...(out.overlays ? { overlays: as(out.overlays) } : {}) };
}

/** The clips of the main track one behind the other. */
function layClips(base: Side, mine: Side, theirs: Side, items: Items, fps: number, clash: (id: string) => void): Clip[] {
  const r = rateValue(fps), clipOf = (side: Side, id: string) => side.items.get(id)!.item as Clip;
  const sideWith = (row: Row) => (row === mine.row ? mine : theirs);
  const continues = (row: Row, before: string, id: string) => !base.items.has(id) && (sideWith(row).stills.get(id)?.after === before || goesOn(clipOf(sideWith(row), before), clipOf(sideWith(row), id)));
  let end = 0;
  return mergeRows(base.row, mine.row, theirs.row, (id) => items.get(id)?.kind === 'clip', { continues, origin: (row, id) => sideWith(row).pieces.get(id) ?? sideWith(row).stills.get(id)?.origin }, clash).map(({ id, gap }) => {
    const item = items.get(id)!.item as Clip, start = end + Math.round(gap * r);
    end = start + Math.max(1, Math.round(itemLength(item) * r));
    return at(item, start / r);
  });
}

/** The same object if it is there already. */
const at = <T extends { start: number }>(item: T, start: number): T => (Math.abs(item.start - start) < 1e-9 ? item : { ...item, start });

/** Brings everything onto the frame grid and things that landed on top of each other to tracks of their own. New ones give way. */
function tidy(p: Project, media: MediaLookup, fresh: Set<string>): Project {
  const w = new Work(normaliseProject(p), { media, magnet: false });
  for (const n of w.nodes) { n.placed = fresh.has(n.it.id); w.clampTimes(n); }
  return w.finish(true);
}
