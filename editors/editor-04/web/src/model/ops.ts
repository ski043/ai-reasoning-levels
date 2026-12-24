import { clamp, durationOf, endOf, EPS, exactFps, sliceCurve, sourceTime, speedOf } from '../../../shared/time.ts'
import type { AudioClip, Caption, Clip, Effect, Keys, Marker, MediaItem, Overlay, Project, Shape, Title, TrackMeta } from '../../../shared/types.ts'

// Every edit is a function from one project to the next. Nothing here changes its input.

export type Kind = 'clip' | 'overlay' | 'audio' | 'title' | 'shape' | 'effect' | 'caption'
export type AnyItem = Clip | Overlay | AudioClip | Title | Shape | Effect | Caption
export interface Found { kind: Kind; item: AnyItem }
export type MediaMap = Record<string, MediaItem>

export const uid = (): string => { const a = new Uint8Array(9); crypto.getRandomValues(a); return Array.from(a, (x) => (x % 36).toString(36)).join('') + Date.now().toString(36).slice(-3) }

export const quant = (p: { fps: number }, t: number) => { const f = exactFps(p.fps); return Math.round(t * f) / f }
export const frameLen = (p: { fps: number }) => 1 / exactFps(p.fps)

export function lists(p: Project): [Kind, AnyItem[]][] {
  return [['clip', p.clips], ['overlay', p.overlays ?? []], ['audio', p.audio], ['title', p.titles], ['shape', p.shapes ?? []], ['effect', p.effects ?? []], ['caption', p.captions?.items ?? []]]
}
export function find(p: Project, id: string): Found | null {
  for (const [kind, l] of lists(p)) for (const item of l) if (item.id === id) return { kind, item }
  return null
}
export const isTimed = (k: Kind) => k === 'clip' || k === 'overlay' || k === 'audio'
export const hasPicture = (k: Kind) => k === 'clip' || k === 'overlay'
export function spanOf(kind: Kind, i: AnyItem): [number, number] { return isTimed(kind) ? [i.start, endOf(i as Clip)] : [i.start, (i as Title).end] }
/** "main", "v1"…, "a0"…, or "captions". */
export function laneOf(kind: Kind, i: AnyItem): string {
  return kind === 'clip' ? 'main' : kind === 'caption' ? 'captions' : kind === 'audio' ? `a${(i as AudioClip).track ?? 0}` : `v${(i as Overlay).track ?? 1}`
}
export const isLocked = (p: Project, kind: Kind, i: AnyItem) => !!p.tracks?.[laneOf(kind, i)]?.locked

/** Changes the items with these ids. */
export function patch(p: Project, ids: Iterable<string>, f: (i: any, kind: Kind) => any): Project {
  const s = new Set(ids)
  const m = (l: any[] | undefined, kind: Kind) => { if (!l?.some((x) => s.has(x.id))) return l; return l.map((x) => (s.has(x.id) ? f(x, kind) : x)) }
  return withLists(p, m)
}
function withLists(p: Project, m: (l: any[] | undefined, kind: Kind) => any[] | undefined): Project {
  const n: Project = { ...p, clips: m(p.clips, 'clip') as Clip[], audio: m(p.audio, 'audio') as AudioClip[], titles: m(p.titles, 'title') as Title[] }
  if (p.overlays) n.overlays = m(p.overlays, 'overlay')
  if (p.shapes) n.shapes = m(p.shapes, 'shape')
  if (p.effects) n.effects = m(p.effects, 'effect')
  if (p.captions) { const items = m(p.captions.items, 'caption') as Caption[]; if (items !== p.captions.items) n.captions = { ...p.captions, items } }
  return n
}
export function append(p: Project, kind: Kind, item: any): Project {
  switch (kind) {
    case 'clip': return { ...p, clips: [...p.clips, item].sort((a, b) => a.start - b.start) }
    case 'overlay': return { ...p, overlays: [...(p.overlays ?? []), item] }
    case 'audio': return { ...p, audio: [...p.audio, item] }
    case 'title': return { ...p, titles: [...p.titles, item] }
    case 'shape': return { ...p, shapes: [...(p.shapes ?? []), item] }
    case 'effect': return { ...p, effects: [...(p.effects ?? []), item] }
    case 'caption': return { ...p, captions: { style: p.captions?.style ?? {}, hidden: p.captions?.hidden, items: [...(p.captions?.items ?? []), item].sort((a, b) => a.start - b.start) } }
  }
}
export const drop = (p: Project, ids: Iterable<string>): Project => { const s = new Set(ids); return withLists(p, (l) => (l?.some((x) => s.has(x.id)) ? l.filter((x) => !s.has(x.id)) : l)) }

// ---------------------------------------------------------------- lanes

type LaneItem = { id: string; start: number; end: number; lane: number; kind: Kind }
export function laneItems(p: Project, side: 'v' | 'a'): LaneItem[] {
  const out: LaneItem[] = []
  for (const [kind, l] of lists(p)) {
    if (kind === 'clip' || kind === 'caption' || (kind === 'audio') !== (side === 'a')) continue
    for (const i of l) { const [start, end] = spanOf(kind, i); out.push({ id: i.id, start, end, lane: (i as Overlay).track ?? (side === 'a' ? 0 : 1), kind }) }
  }
  return out
}
const hits = (a: { start: number; end: number }, b: { start: number; end: number }) => a.start < b.end - EPS && b.start < a.end - EPS
/** The first lane from `from` upwards that is empty between start and end. */
export function freeLane(p: Project, side: 'v' | 'a', start: number, end: number, from: number, skip: Set<string> = new Set()): number {
  const all = laneItems(p, side).filter((x) => !skip.has(x.id))
  for (let k = from; ; k++) if (!p.tracks?.[side + k]?.locked && !all.some((x) => x.lane === k && hits(x, { start, end }))) return k
}
export const topLane = (p: Project, side: 'v' | 'a') => laneItems(p, side).reduce((m, x) => Math.max(m, x.lane), side === 'a' ? -1 : 0)

const setTracks = (p: Project, moves: Map<string, number>) => (moves.size ? patch(p, moves.keys(), (i) => ({ ...i, track: moves.get(i.id) })) : p)

/** Moves items that share a lane and a time to a free lane, and removes empty lanes. */
export function tidy(p: Project): Project {
  for (const side of ['v', 'a'] as const) {
    const items = laneItems(p, side).sort((a, b) => a.lane - b.lane || a.start - b.start), moves = new Map<string, number>()
    const done: LaneItem[] = []
    for (const x of items) { let k = x.lane; while (done.some((y) => y.lane === k && hits(x, y))) k++; if (k !== x.lane) moves.set(x.id, k); done.push({ ...x, lane: k }) }
    const base = side === 'a' ? 0 : 1, used = [...new Set(done.map((x) => x.lane))].sort((a, b) => a - b), to = new Map(used.map((l, i) => [l, i + base]))
    let changed = false
    for (const x of done) { const n = to.get(x.lane) as number; const now = items.find((y) => y.id === x.id)?.lane; if (n !== now) { moves.set(x.id, n); changed = true } else moves.delete(x.id) }
    p = setTracks(p, moves)
    if (changed && p.tracks) {
      const t: Record<string, TrackMeta> = {}
      for (const [k, v] of Object.entries(p.tracks)) { if (k[0] !== side || !/^[va]\d+$/.test(k)) t[k] = v; else { const n = to.get(Number(k.slice(1))); if (n !== undefined) t[side + n] = v } }
      p = { ...p, tracks: t }
    }
  }
  return p
}

/** Gives every item of a project from outside a lane, without changing what is seen. */
export function normalize(p: Project): Project {
  let n = { ...p, clips: [...p.clips].sort((a, b) => a.start - b.start) }
  const loose = p.titles.filter((t) => t.track === undefined)
  let top = laneItems({ ...p, titles: p.titles.filter((t) => t.track !== undefined) }, 'v').reduce((m, x) => Math.max(m, x.lane), 0) + 1
  const placed: LaneItem[] = [], moves = new Map<string, number>()
  for (const t of loose) { let k = top; for (const x of placed) if (hits(x, t)) k = Math.max(k, x.lane + 1); placed.push({ id: t.id, start: t.start, end: t.end, lane: k, kind: 'title' }); moves.set(t.id, k) }
  n = setTracks(n, moves)
  const au = new Map<string, number>(), lanes: LaneItem[] = laneItems({ ...p, audio: p.audio.filter((a) => a.track !== undefined) }, 'a')
  for (const a of p.audio) if (a.track === undefined) { const x = { id: a.id, start: a.start, end: endOf(a), lane: 0, kind: 'audio' as Kind }; while (lanes.some((y) => y.lane === x.lane && hits(x, y))) x.lane++; lanes.push(x); au.set(a.id, x.lane) }
  return tidy(setTracks(n, au))
}

// ---------------------------------------------------------------- time

/** Moves the start of everything that is not on the main track. */
export function mapTimes(p: Project, f: (t: number) => number, skip: Set<string> = new Set(), gone?: (a: number, b: number) => boolean): Project {
  const m = (l: any[] | undefined, kind: Kind) => {
    if (kind === 'clip' || !l?.length) return l
    let ch = false
    const out: any[] = []
    for (const i of l) {
      if (skip.has(i.id)) { out.push(i); continue }
      const [a, b] = spanOf(kind, i)
      if (gone?.(a, b)) { ch = true; continue }
      const s = Math.max(0, f(a))
      if (Math.abs(s - a) < 1e-9) { out.push(i); continue }
      ch = true
      out.push(isTimed(kind) ? { ...i, start: s } : { ...i, start: s, end: s + (b - a) })
    }
    return ch ? out : l
  }
  const n = withLists(p, m)
  if (p.markers?.length) n.markers = p.markers.filter((k) => !gone?.(k.time, k.time)).map((k) => { const t = Math.max(0, f(k.time)); return t === k.time ? k : { ...k, time: t } })
  return n
}
const shiftClips = (l: Clip[], from: number, d: number, skip?: Set<string>) => l.map((c) => (c.start >= from - EPS && !skip?.has(c.id) ? { ...c, start: c.start + d } : c))

/** Takes the time [a, b) out of the edit. Items that lie completely inside go too. */
export function cutTime(p: Project, a: number, b: number, linked: boolean, remove = true): Project {
  const d = b - a
  if (d <= EPS) return p
  const n = { ...p, clips: shiftClips(p.clips, b, -d) }
  return linked ? mapTimes(n, (t) => (t < a - EPS ? t : t < b - EPS ? a : t - d), undefined, remove ? (x, y) => x >= a - EPS && y <= b + EPS && y > x : undefined) : n
}
export function openTime(p: Project, at: number, d: number, linked: boolean): Project {
  if (d <= 0) return p
  const n = { ...p, clips: shiftClips(p.clips, at, d) }
  return linked ? mapTimes(n, (t) => (t >= at - EPS ? t + d : t)) : n
}

export interface EditOptions { magnetic: boolean; linked: boolean }

/** Where a clip lands on the main track, and whether it pushes others away. */
export function mainSlot(p: Project, t: number, dur: number, magnetic: boolean): { at: number; push: boolean } {
  const c = p.clips
  if (!magnetic) {
    if (!c.some((x) => hits({ start: t, end: t + dur }, { start: x.start, end: endOf(x) }))) return { at: Math.max(0, t), push: false }
  }
  if (!c.length) return { at: magnetic ? 0 : Math.max(0, t), push: false }
  const edges = c.flatMap((x) => [x.start, endOf(x)])
  let best = edges[0]
  for (const e of edges) if (Math.abs(e - t) < Math.abs(best - t) - EPS) best = e
  return { at: best, push: true }
}
export function insertMain(p: Project, clip: Clip, t: number, o: EditOptions): Project {
  const dur = durationOf(clip), { at, push } = mainSlot(p, t, dur, o.magnetic)
  const fits = !push || !p.clips.some((x) => hits({ start: at, end: at + dur }, { start: x.start, end: endOf(x) }))
  // Dropping into a gap that is large enough does not push anything, except at the end where nothing follows.
  const n = fits ? p : openTime(p, at, dur, o.linked)
  return append(n, 'clip', { ...clip, start: at })
}

/** Removes items. On the main track the hole closes if `ripple` is on. */
export function removeItems(p: Project, ids: string[], ripple: boolean, linked: boolean): Project {
  const s = new Set(ids), main = p.clips.filter((c) => s.has(c.id)).sort((a, b) => b.start - a.start)
  let n = drop(p, ids)
  if (ripple) for (const c of main) n = cutTime(n, c.start, endOf(c), linked)
  return tidy(n)
}
export function closeGap(p: Project, t: number, linked: boolean): Project {
  let a = 0, b = Infinity
  for (const c of p.clips) { if (endOf(c) <= t + EPS) a = Math.max(a, endOf(c)); if (c.start >= t - EPS) b = Math.min(b, c.start) }
  return Number.isFinite(b) && b > a ? tidy(cutTime(p, a, b, linked, false)) : p
}

// ---------------------------------------------------------------- split and trim

const shiftKeys = (k: Keys | undefined, d: number): Keys | undefined => k && Object.fromEntries(Object.entries(k).map(([n, l]) => [n, l.map((x) => ({ ...x, t: x.t + d }))]))

function cutTimed<T extends Clip | AudioClip>(i: T, local: number): [T, T] {
  const dur = durationOf(i), mid = sourceTime(i, local), len = i.out - i.in, x = (i.reverse ? i.out - mid : mid - i.in) / len
  const a = { ...i, fadeOut: 0, ...(i.reverse ? { in: mid } : { out: mid }) } as T, b = { ...i, id: uid(), start: i.start + local, fadeIn: 0, keys: shiftKeys(i.keys, -local), ...(i.reverse ? { out: mid } : { in: mid }) } as T
  a.fadeIn = Math.min(i.fadeIn, local); b.fadeOut = Math.min(i.fadeOut, dur - local)
  if (i.speedCurve && i.speedCurve.length >= 2) { a.speedCurve = sliceCurve(i.speedCurve, 0, x); b.speedCurve = sliceCurve(i.speedCurve, x, 1) }
  delete (a as Clip).animOut; delete (b as Clip).animIn; delete (b as Clip).transition
  if (!b.keys) delete b.keys
  return [a, b]
}
export function cutItem(kind: Kind, i: AnyItem, t: number): [AnyItem, AnyItem] | null {
  const [s, e] = spanOf(kind, i), local = t - s
  if (local < 0.001 || e - t < 0.001) return null
  if (isTimed(kind)) return cutTimed(i as Clip, local)
  const a: any = { ...i, end: t }, b: any = { ...i, id: uid(), start: t }
  if (kind === 'caption') {
    const c = i as Caption, w = c.words
    if (w) { const x = w.filter((q) => q.t < local), y = w.filter((q) => q.t >= local).map((q) => ({ ...q, t: q.t - local })); a.words = x; b.words = y; a.text = x.map((q) => q.w).join(' '); b.text = y.map((q) => q.w).join(' ') } else {
      const q = c.text.split(/\s+/), k = Math.max(1, Math.round((q.length * local) / (e - s))); a.text = q.slice(0, k).join(' '); b.text = q.slice(k).join(' ')
    }
    if (!a.text || !b.text) return null
    return [a, b]
  }
  if (b.keys) b.keys = shiftKeys(b.keys, -local)
  delete a.animOut; delete b.animIn
  if (kind === 'effect') { a.fadeOut = 0; b.fadeIn = 0 }
  return [a, b]
}
/** Splits items at t. Without ids it splits everything there. Returns the ids of the right parts. */
export function split(p: Project, t: number, ids: string[] | null): { project: Project; right: string[] } {
  t = quant(p, t)
  const s = ids && new Set(ids), right: string[] = []
  const project = withLists(p, (l, kind) => {
    if (!l) return l
    const out: any[] = []
    for (const i of l) {
      const c = (s ? s.has(i.id) : kind !== 'caption') && !isLocked(p, kind, i) ? cutItem(kind, i, t) : null
      if (c) { out.push(...c); right.push(c[1].id) } else out.push(i)
    }
    return out.length === l.length ? l : out
  })
  return { project, right }
}

/** How far the edges of an item can go: [earliest start, latest end]. */
export function trimRoom(p: Project, kind: Kind, i: AnyItem, media: MediaMap): [number, number] {
  if (!isTimed(kind)) return [0, Infinity]
  const c = i as Clip, m = media[c.mediaId], [s, e] = spanOf(kind, c)
  if (m?.type === 'image' || !m?.duration) return [0, Infinity]
  const k = c.speedCurve?.length ? (c.out - c.in) / (e - s) : speedOf(c)
  const before = (c.reverse ? m.duration - c.out : c.in) / k, after = (c.reverse ? c.in : m.duration - c.out) / k
  return [Math.max(0, s - before), e + after]
}

/** Moves one edge of an item to time t. The rest of the edit stays where it is. */
export function trimEdge(p: Project, id: string, edge: 'start' | 'end', t: number, media: MediaMap): Project {
  const f = find(p, id)
  if (!f) return p
  const [s, e] = spanOf(f.kind, f.item), [lo, hi] = trimRoom(p, f.kind, f.item, media), min = frameLen(p)
  t = quant(p, t)
  const v = edge === 'start' ? clamp(t, Math.min(s, Math.ceil(lo * exactFps(p.fps) - 0.01) * min), e - min) : clamp(t, s + min, Math.max(e, hi))
  const d = edge === 'start' ? v - s : v - e
  if (Math.abs(d) < 1e-9) return p
  return patch(p, [id], (i) => {
    const keys = edge === 'start' && i.keys ? { keys: shiftKeys(i.keys, -d) } : {}
    if (!isTimed(f.kind)) return edge === 'start' ? { ...i, start: v, ...keys, ...(i.words ? { words: i.words.map((w: any) => ({ ...w, t: Math.max(0, w.t - d) })) } : {}) } : { ...i, end: v }
    const m = media[i.mediaId]
    if (m?.type === 'image') return edge === 'start' ? { ...i, start: v, out: i.out - d * speedOf(i), ...keys } : { ...i, out: i.out + d * speedOf(i) }
    const k = i.speedCurve?.length ? (i.out - i.in) / (e - s) : speedOf(i), x = d * k, max = m?.duration ?? Infinity
    const near = (n: number) => (Math.abs(n - max) < 0.0005 ? max : Math.max(0, Math.min(max, n)))
    if (edge === 'start') return i.reverse ? { ...i, start: v, out: near(i.out - x), ...keys } : { ...i, start: v, in: near(i.in + x), ...keys }
    return i.reverse ? { ...i, in: near(i.in - x) } : { ...i, out: near(i.out + x) }
  })
}
/** Trims like the main track does: what follows moves along. */
export function trimRipple(p: Project, id: string, edge: 'start' | 'end', t: number, media: MediaMap, o: EditOptions): Project {
  const a = p.clips.find((c) => c.id === id)
  if (!a) return trimEdge(p, id, edge, t, media)
  if (!o.magnetic) {
    const i = p.clips.indexOf(a), prev = p.clips[i - 1], next = p.clips[i + 1]
    return trimEdge(p, id, edge, edge === 'start' ? Math.max(t, prev ? endOf(prev) : 0) : Math.min(t, next ? next.start : Infinity), media)
  }
  const n = trimEdge(p, id, edge, t, media), b = n.clips.find((c) => c.id === id) as Clip, s0 = a.start, e0 = endOf(a), s1 = b.start, e1 = endOf(b)
  const only = (q: Project) => ({ ...q, clips: q.clips.map((c) => (c.id === id ? { ...b, start: s0 } : c)) })
  if (edge === 'end') return e1 < e0 ? only(cutTime(p, e1, e0, o.linked, false)) : only(openTime(p, e0, e1 - e0, o.linked))
  if (s1 > s0) return only(cutTime(p, s0, s1, o.linked, false))
  const g = openTime(p, s0, s0 - s1, o.linked)
  return only(g)
}
/** Moves the cut between a clip and the one before it. */
export function roll(p: Project, nextId: string, t: number, media: MediaMap): Project {
  const i = p.clips.findIndex((c) => c.id === nextId)
  if (i < 1) return p
  const a = p.clips[i - 1], b = p.clips[i], min = frameLen(p)
  const hi = Math.min(trimRoom(p, 'clip', a, media)[1], endOf(b) - min), lo = Math.max(trimRoom(p, 'clip', b, media)[0], a.start + min)
  t = clamp(t, lo, hi)
  return trimEdge(trimEdge(p, a.id, 'end', t, media), b.id, 'start', t, media)
}
/** Shows another part of the file without moving the clip. */
export function slip(p: Project, id: string, d: number, media: MediaMap): Project {
  return patch(p, [id], (i, kind) => {
    const m = media[i.mediaId]
    if (!isTimed(kind) || m?.type === 'image' || !m?.duration) return i
    const x = clamp(-d * speedOf(i) * (i.reverse ? -1 : 1), -i.in, m.duration - i.out)
    return { ...i, in: i.in + x, out: i.out + x }
  })
}

// ---------------------------------------------------------------- moving

/** `pointer` is the time under the mouse. It decides between which clips of the main track something lands. */
export interface MoveTarget { dt: number; lane: string | null; newLane?: number; pointer?: number }

/** Moves items by dt. The grabbed one can also change its lane. */
export function moveItems(p: Project, ids: string[], grabbed: string, to: MoveTarget, o: EditOptions, media: MediaMap): Project {
  const g = find(p, grabbed)
  if (!g) return p
  const s = new Set(ids), from = laneOf(g.kind, g.item)
  const min = Math.min(...ids.map((id) => find(p, id)?.item.start ?? Infinity))
  const dt = Math.max(-min, quant(p, g.item.start + to.dt) - g.item.start)
  const main = p.clips.filter((c) => s.has(c.id))
  let lane = to.lane ?? from
  const up = hasPicture(g.kind)

  // From another lane to the main track.
  if (lane === 'main' && g.kind === 'overlay') {
    const { track, ...c } = g.item as Overlay
    void track
    const n = drop(p, [grabbed])
    return insertMain(n, { ...c, start: 0, ...(c.scale === 1 ? { scale: undefined } : {}) }, (o.magnetic ? to.pointer : undefined) ?? g.item.start + dt, o)
  }
  // From the main track to a lane above it.
  if (g.kind === 'clip' && lane[0] === 'v') {
    const k = to.newLane ?? Number(lane.slice(1)), { transition, ...c } = g.item as Clip
    void transition
    let n = drop(p, [grabbed])
    const at = quant(p, g.item.start + dt)
    if (o.magnetic) n = cutTime(n, g.item.start, endOf(g.item as Clip), o.linked, false)
    n = to.newLane !== undefined ? openLane(n, 'v', k) : n
    return append(n, 'overlay', { ...c, start: at, track: freeLane(n, 'v', at, at + durationOf(c as Clip), k) })
  }

  let n = p
  if (main.length && (g.kind === 'clip' || ids.length > 1)) {
    if (o.magnetic) {
      // Take the clips out with what belongs to them, and put them in as one block.
      const attached = new Map<string, number>()
      if (o.linked) for (const [kind, l] of lists(p)) if (kind !== 'clip') for (const i of l) if (!s.has(i.id)) { const h = main.find((c) => i.start >= c.start - EPS && i.start < endOf(c) - EPS && spanOf(kind, i)[1] <= endOf(c) + 0.5); if (h) attached.set(i.id, i.start - h.start) }
      const owner = new Map<string, string>()
      for (const id of attached.keys()) { const f = find(p, id) as Found; owner.set(id, (main.find((c) => f.item.start >= c.start - EPS && f.item.start < endOf(c) - EPS) as Clip).id) }
      const side = new Set([...attached.keys(), ...ids])
      const pointer = g.item.start + dt, lead = g.kind === 'clip' ? main.filter((c) => c.start < g.item.start).reduce((a, c) => a + durationOf(c), 0) : 0
      const rest = [...main].sort((a, b) => b.start - a.start)
      let q: Project = { ...p, clips: p.clips.filter((c) => !s.has(c.id)) }
      const keep = (r: Project, f: (r: Project) => Project) => { const back = new Map<string, AnyItem>(); for (const id of side) { const x = find(p, id); if (x && x.kind !== 'clip') back.set(id, x.item) } const z = f(r); return patch(z, back.keys(), (i) => back.get(i.id)) }
      q = keep(q, (r) => { for (const c of rest) r = cutTime(r, c.start, endOf(c), o.linked, false); return r })
      const total = main.reduce((a, c) => a + durationOf(c), 0)
      // The place is chosen where the middle of the grabbed clip is.
      const mid = pointer - lead + total / 2
      let at = 0, bestD = Infinity
      for (const e of [0, ...q.clips.flatMap((c) => [c.start, endOf(c)])]) {
        const d = Math.abs(blockMiddle(q, e, total) - mid)
        if (d < bestD - EPS) { bestD = d; at = e }
      }
      if (to.pointer !== undefined) {
        const before = p.clips.filter((c) => !s.has(c.id) && c.start + durationOf(c) / 2 < (to.pointer as number)).map((c) => c.id)
        at = q.clips.reduce((a, c) => (before.includes(c.id) ? Math.max(a, endOf(c)) : a), 0)
      }
      const room = !q.clips.some((x) => hits({ start: at, end: at + total }, { start: x.start, end: endOf(x) }))
      if (!room) q = keep(q, (r) => openTime(r, at, total, o.linked))
      let t = at
      const placed = new Map<string, number>()
      for (const c of [...main].sort((a, b) => a.start - b.start)) { q = append(q, 'clip', { ...c, start: t }); placed.set(c.id, t); t += durationOf(c) }
      q = patch(q, attached.keys(), (i) => { const v = (placed.get(owner.get(i.id) as string) as number) + (attached.get(i.id) as number); return i.end !== undefined ? { ...i, start: v, end: v + (i.end - i.start) } : { ...i, start: v } })
      n = q
    } else {
      const moved = main.map((c) => ({ ...c, start: c.start + dt })), others = p.clips.filter((c) => !s.has(c.id))
      if (!moved.some((a) => others.some((b) => hits({ start: a.start, end: endOf(a) }, { start: b.start, end: endOf(b) })))) n = { ...p, clips: [...others, ...moved].sort((a, b) => a.start - b.start) }
      else if (main.length === 1) n = insertMain({ ...p, clips: others }, main[0], main[0].start + dt, o)
    }
  }

  const rest = ids.filter((id) => !main.some((c) => c.id === id))
  if (!rest.length) return n
  if (!up && lane === 'main') lane = from
  const side = from[0] === 'a' ? 'a' : 'v'
  let dl = lane !== 'captions' && from !== 'captions' && lane !== 'main' && from !== 'main' && lane[0] === from[0] ? Number(lane.slice(1)) - Number(from.slice(1)) : 0
  if (to.newLane !== undefined && from !== 'captions' && from !== 'main') { n = openLane(n, side, to.newLane); const now = find(n, grabbed); dl = to.newLane - Number(laneOf((now as Found).kind, (now as Found).item).slice(1)) }
  n = patch(n, rest, (i, kind) => {
    const a = i.start + dt, base = isTimed(kind) ? { ...i, start: a } : { ...i, start: a, end: i.end + dt }
    if (kind === 'caption' || !dl) return base
    const sameSide = (kind === 'audio') === (side === 'a')
    return sameSide ? { ...base, track: Math.max(side === 'a' ? 0 : 1, (i.track ?? 0) + dl) } : base
  })
  // Whoever is in the way stays: the moved items look for a free lane.
  const skip = new Set(rest)
  for (const id of rest) {
    const f = find(n, id) as Found
    if (f.kind === 'caption') continue
    const [a, b] = spanOf(f.kind, f.item), sd = f.kind === 'audio' ? 'a' : 'v', k = (f.item as Overlay).track ?? 0
    const free = freeLane(n, sd, a, b, k, skip)
    if (free !== k) n = patch(n, [id], (i) => ({ ...i, track: free }))
  }
  void media
  return n
}
const blockMiddle = (p: Project, at: number, total: number) => { void p; return at + total / 2 }

/** Makes room for a new lane k by moving the lanes from k up by one. */
export function openLane(p: Project, side: 'v' | 'a', k: number): Project {
  const ids = laneItems(p, side).filter((x) => x.lane >= k).map((x) => x.id)
  let n = patch(p, ids, (i) => ({ ...i, track: (i.track ?? 0) + 1 }))
  if (p.tracks) { const t: Record<string, TrackMeta> = {}; for (const [q, v] of Object.entries(p.tracks)) { const m = /^([va])(\d+)$/.exec(q); t[m && m[1] === side && Number(m[2]) >= k ? side + (Number(m[2]) + 1) : q] = v } n = { ...n, tracks: t } }
  return n
}

// ---------------------------------------------------------------- bigger edits

/** Changes speed, direction, or range of an item and moves what follows on the main track. */
export function retime(p: Project, id: string, change: Partial<Clip>, o: EditOptions): Project {
  const f = find(p, id)
  if (!f || !isTimed(f.kind)) return p
  const old = f.item as Clip, d0 = durationOf(old), next = { ...old, ...change }
  for (const k of ['speed', 'speedCurve', 'reverse'] as const) if (next[k] === undefined) delete next[k]
  const d1 = durationOf(next), r = d1 / d0
  next.fadeIn = Math.min(next.fadeIn, d1); next.fadeOut = Math.min(next.fadeOut, d1)
  if (next.keys) next.keys = Object.fromEntries(Object.entries(next.keys).map(([k, l]) => [k, l.map((x) => ({ ...x, t: x.t * r }))]))
  let n = patch(p, [id], () => next)
  if (f.kind !== 'clip') return tidy(n)
  const e0 = old.start + d0, nextClip = p.clips.find((c) => c.start >= e0 - EPS && c.id !== id)
  if (!o.magnetic && (!nextClip || nextClip.start >= old.start + d1 - EPS)) return n
  n = { ...n, clips: n.clips.map((c) => (c.id !== id && c.start >= e0 - EPS ? { ...c, start: c.start + d1 - d0 } : c)) }
  return tidy(o.linked ? mapTimes(n, (t) => (t < old.start - EPS ? t : t < e0 - EPS ? old.start + (t - old.start) * r : t + d1 - d0)) : n)
}

export function detachSound(p: Project, id: string): { project: Project; id: string } | null {
  const f = find(p, id)
  if (!f || !hasPicture(f.kind)) return null
  const c = f.item as Clip, a: AudioClip = { id: uid(), mediaId: c.mediaId, start: c.start, in: c.in, out: c.out, volume: c.volume, fadeIn: c.fadeIn, fadeOut: c.fadeOut, role: 'voice' }
  for (const k of ['speed', 'reverse', 'speedCurve', 'gain', 'pan', 'eqLow', 'eqMid', 'eqHigh', 'enhance', 'denoise', 'reverb', 'pitch', 'name'] as const) if (c[k] !== undefined) (a as any)[k] = c[k]
  if (c.keys?.volume) a.keys = { volume: c.keys.volume }
  a.track = freeLane(p, 'a', a.start, endOf(a), 0)
  return { project: append(patch(p, [id], (i) => ({ ...i, muted: true })), 'audio', a), id: a.id }
}

/** Copies items to another time. Returns the ids of the copies. */
export function paste(p: Project, items: Found[], t: number, o: EditOptions): { project: Project; ids: string[] } {
  const base = Math.min(...items.map((x) => x.item.start)), ids: string[] = []
  let n = p
  const main = items.filter((x) => x.kind === 'clip').sort((a, b) => a.item.start - b.item.start)
  let at = t, shift = t - base
  main.forEach((x, k) => {
    const c = { ...structuredClone(x.item), id: uid() } as Clip
    if (k === 0) { const slot = mainSlot(n, t, durationOf(c), o.magnetic); at = slot.at; shift = at - x.item.start }
    n = insertMain(n, c, at, { ...o, magnetic: true })
    at = endOf(n.clips.find((q) => q.id === c.id) as Clip)
    ids.push(c.id)
  })
  for (const x of items) {
    if (x.kind === 'clip') continue
    const i: any = { ...structuredClone(x.item), id: uid() }
    const [a, b] = spanOf(x.kind, x.item), s = Math.max(0, quant(p, a + shift))
    i.start = s
    if (!isTimed(x.kind)) i.end = s + (b - a)
    if (x.kind !== 'caption') { const side = x.kind === 'audio' ? 'a' : 'v'; i.track = freeLane(n, side, s, s + (b - a), i.track ?? (side === 'a' ? 0 : 1)) }
    n = append(n, x.kind, i)
    ids.push(i.id)
  }
  return { project: n, ids }
}

/** Takes parts of the file out of a clip, for example its silences. `keep` holds source ranges in order. */
export function keepParts(p: Project, id: string, keep: [number, number][], o: EditOptions): Project {
  const f = find(p, id)
  if (!f || !isTimed(f.kind) || !keep.length) return p
  const c = f.item as Clip, s = speedOf(c), parts = keep.map(([a, b]) => [Math.max(c.in, a), Math.min(c.out, b)] as [number, number]).filter(([a, b]) => b - a > frameLen(p) * s)
  if (!parts.length) return p
  const at = (src: number) => c.start + (src - c.in) / s
  // From the back, so earlier times stay right.
  const holes: [number, number][] = []
  let last = c.in
  for (const [a, b] of parts) { if (a - last > 1e-6) holes.push([quant(p, at(last)), quant(p, at(a))]); last = b }
  if (c.out - last > 1e-6) holes.push([quant(p, at(last)), endOf(c)])
  let n = p
  for (const [a, b] of holes.reverse()) {
    if (b - a < frameLen(p) * 0.5) continue
    const here = (q: Project) => (f.kind === 'clip' ? q.clips : f.kind === 'overlay' ? q.overlays ?? [] : q.audio).find((x) => x.mediaId === c.mediaId && (x.id === id || made.has(x.id)) && x.start <= a + EPS && endOf(x) >= b - EPS)
    const made = madeBy
    let x = here(n)
    if (!x) continue
    if (a - x.start > 0.001) { const r = split(n, a, [x.id]); n = r.project; r.right.forEach((q) => made.add(q)); x = here(n) }
    if (!x) continue
    if (endOf(x) - b > 0.001) { const r = split(n, b, [x.id]); n = r.project; r.right.forEach((q) => made.add(q)); x = here(n) }
    if (!x) continue
    const gone = x
    if (f.kind === 'clip') n = o.magnetic ? cutTime(drop(n, [gone.id]), gone.start, endOf(gone), o.linked, false) : drop(n, [gone.id])
    else {
      const d = durationOf(gone)
      n = drop(n, [gone.id])
      n = patch(n, [...made, id], (i) => (i.start >= gone.start - EPS ? { ...i, start: i.start - d } : i))
    }
  }
  madeBy.clear()
  return tidy(n)
}
const madeBy = new Set<string>()

/** Range of source times a clip plays, as [in, out] at timeline times a..b. */
export const markerList = (p: Project): Marker[] => [...(p.markers ?? [])].sort((a, b) => a.time - b.time)

export function setKey(i: { start: number; keys?: Keys }, prop: string, t: number, v: number, fps: number): Keys {
  const l = [...(i.keys?.[prop] ?? [])], near = l.findIndex((k) => Math.abs(k.t - t) < 0.5 / fps)
  if (near >= 0) l[near] = { ...l[near], v }; else { l.push({ t, v, e: 'inOut' }); l.sort((a, b) => a.t - b.t) }
  return { ...i.keys, [prop]: l }
}
export function dropKey(keys: Keys | undefined, prop: string, t: number, fps: number): Keys | undefined {
  const l = (keys?.[prop] ?? []).filter((k) => Math.abs(k.t - t) >= 0.5 / fps), n = { ...keys }
  if (l.length) n[prop] = l; else delete n[prop]
  return Object.keys(n).length ? n : undefined
}
