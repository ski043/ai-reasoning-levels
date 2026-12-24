import { clamp, durationOf, endOf, EPS, exactFps, projectDuration, sourceTime, speedOf } from '../../../shared/time.ts'
import { SHAPES } from '../../../shared/shapes.ts'
import type { AudioClip, Clip, Effect, MediaItem, Overlay, Project, Shape, Title, Visual } from '../../../shared/types.ts'
import { usedMedia } from '../../../shared/validate.ts'
import { api, follow } from '../api.ts'
import * as ops from '../model/ops.ts'
import { flush } from './session.ts'
import { edit, get, live, select, set, setPref, toast } from './store.ts'

export const opts = (): ops.EditOptions => ({ magnetic: get().prefs.magnetic, linked: get().prefs.linked })
export const now = () => ops.quant(get().project, live.player.time)
const one = () => { const s = get(); return s.sel.length === 1 ? ops.find(s.project, s.sel[0]) : null }
export const free = (p: Project, ids: string[]) => ids.filter((id) => { const f = ops.find(p, id); return f && !ops.isLocked(p, f.kind, f.item) })

// ---------------------------------------------------------------- adding

export const lengthOf = (m: MediaItem) => (m.type === 'image' ? get().prefs.stillTime : m.duration ?? 0)
/** A whole file as a clip. The length is a whole number of frames, so later clips stay on the grid. */
export function clipOf(m: MediaItem, from = 0, to = lengthOf(m), fps = get().project.fps): Clip {
  const f = exactFps(fps), n = Math.max(1, Math.floor((to - from) * f + 0.02))
  return { id: ops.uid(), mediaId: m.id, start: 0, in: from, out: Math.min(from + n / f, m.type === 'image' ? Infinity : m.duration ?? Infinity), volume: 1, fadeIn: 0, fadeOut: 0 }
}
/** The first video decides the frame, unless the project was set up by hand. */
function adopt(p: Project, m: MediaItem): Project {
  if (m.type !== 'video' || p.clips.length || p.overlays?.length || p.titles.length || p.editorRev === 'fixed' || !m.width || !m.height) return p
  const custom = p.width !== 1920 || p.height !== 1080 || p.fps !== 30
  if (custom) return p
  const tall = m.height > m.width * 1.2, wide = m.width >= m.height
  const [width, height] = tall ? [1080, 1920] : wide ? (m.width >= 3000 && m.width / m.height < 1.9 ? [1920, 1080] : [1920, 1080]) : [1080, 1080]
  const r = m.fps ?? 30, fps = [23.976, 24, 25, 29.97, 30, 50, 59.94, 60].reduce((a, b) => (Math.abs(b - r) < Math.abs(a - r) ? b : a))
  if (width !== p.width || height !== p.height || fps !== p.fps) toast(`The project is now ${width} × ${height} at ${fps} frames a second, like your video.`)
  return { ...p, width, height, fps }
}

export type Place = { how: 'append' | 'insert' | 'overlay' | 'replace' } | { how: 'at'; t: number; lane: string; newLane?: number }
/** Puts files on the timeline. */
export function addToTimeline(list: { m: MediaItem; from?: number; to?: number }[], place: Place) {
  if (!list.length) return
  const ids: string[] = []
  let after = -1
  edit(list.length > 1 ? `Add ${list.length} files` : `Add ${list[0].m.name}`, (p0) => {
    let p = adopt(p0, list[0].m)
    let t = place.how === 'at' ? Math.max(0, ops.quant(p, place.t)) : place.how === 'append' ? p.clips.reduce((a, c) => Math.max(a, endOf(c)), 0) : ops.quant(p, live.player.time)
    let made = false
    for (const { m, from, to } of list) {
      const c = clipOf(m, from, to, p.fps), d = durationOf(c)
      ids.push(c.id)
      if (m.type === 'audio' || (place.how === 'at' && place.lane[0] === 'a' && m.hasAudio)) {
        const { id, mediaId, volume, fadeIn, fadeOut } = c, long = d > 25
        const start = place.how === 'append' ? ops.quant(p, live.player.time) : t
        const a: AudioClip = { id, mediaId, start, in: c.in, out: c.out, volume: long ? 0.6 : volume, fadeIn, fadeOut, role: long ? 'music' : 'voice' }
        if (place.how === 'at' && place.newLane !== undefined && !made) { p = ops.openLane(p, 'a', place.newLane); made = true }
        const want = place.how === 'at' && place.lane[0] === 'a' ? Number(place.lane.slice(1)) : 0
        a.track = ops.freeLane(p, 'a', start, start + d, want)
        p = ops.append(p, 'audio', a)
        if (place.how === 'at') t = start + d
        continue
      }
      const lane = place.how === 'overlay' ? 'v1' : place.how === 'at' && place.lane[0] === 'v' ? place.lane : 'main'
      if (lane === 'main') {
        if (place.how === 'insert' && !get().prefs.magnetic) p = insertAt(p, c, t); else p = ops.insertMain(p, c, t, opts())
        const at = p.clips.find((x) => x.id === c.id) as Clip
        t = endOf(at)
        if (place.how === 'insert') after = t
      } else {
        const k = Number(lane.slice(1))
        if (place.how === 'at' && place.newLane !== undefined && !made) { p = ops.openLane(p, 'v', place.newLane); made = true }
        const o: Overlay = { ...c, start: t, track: ops.freeLane(p, 'v', t, t + d, k) }
        p = ops.append(p, 'overlay', o)
        t += d
      }
    }
    return p
  }, { select: ids })
  if (after >= 0) live.player.seek(after, true)
}
/** Makes room exactly at the playhead: the clip there is split. */
function insertAt(p: Project, c: Clip, t: number): Project {
  const under = p.clips.find((x) => t > x.start + EPS && t < endOf(x) - EPS)
  if (under) p = ops.split(p, t, [under.id]).project
  const d = durationOf(c), clash = p.clips.some((x) => x.start < t + d - EPS && endOf(x) > t + EPS)
  return ops.append(clash ? ops.openTime(p, t, d, get().prefs.linked) : p, 'clip', { ...c, start: t })
}
/** W: splits the main track at the playhead and puts the file there. */
export function insertAtPlayhead(list: { m: MediaItem; from?: number; to?: number }[]) {
  const pics = list.filter((x) => x.m.type !== 'audio')
  if (!pics.length) { addToTimeline(list, { how: 'insert' }); return }
  const ids: string[] = []
  let end = 0
  edit('Insert', (p0) => {
    let p = adopt(p0, pics[0].m), t = ops.quant(p, live.player.time)
    const last = p.clips.reduce((a, c) => Math.max(a, endOf(c)), 0)
    if (get().prefs.magnetic) t = Math.min(t, last)
    for (const x of pics) { const c = clipOf(x.m, x.from, x.to, p.fps); ids.push(c.id); p = insertAt(p, c, t); t += durationOf(c) }
    end = t
    return p
  }, { select: ids })
  live.player.seek(end, true)
}

function put(label: string, kind: ops.Kind, make: (t: number, end: number, p: Project) => any, dur: number, at?: { t: number; lane?: number }) {
  let id = ''
  edit(label, (p) => {
    const t = Math.max(0, ops.quant(p, at?.t ?? live.player.time)), end = ops.quant(p, t + dur), i = make(t, end, p)
    i.id = id = ops.uid()
    i.track = ops.freeLane(p, 'v', t, end, at?.lane ?? Math.max(1, kind === 'effect' ? 1 : ops.topLane(p, 'v')))
    // A new text belongs on top of what is there already.
    const cover = ops.laneItems(p, 'v').filter((x) => x.start < end && x.end > t && (kind !== 'effect' || x.kind === 'overlay'))
    if (!at?.lane && cover.length) i.track = ops.freeLane(p, 'v', t, end, Math.max(...cover.map((x) => x.lane)) + 1)
    return ops.append(p, kind, i)
  }, { select: id ? [id] : undefined })
  select([id])
  return id
}
export const addTitle = (t: Partial<Title> = {}, dur = 3, at?: { t: number; lane?: number }) => put('Add text', 'title', (start, end) => ({ text: 'Your text', x: 0.5, y: 0.5, size: 0.1, color: '#ffffff', ...structuredClone(t), start, end }), dur, at)
export const addShape = (kind: string, s: Partial<Shape> = {}, at?: { t: number; lane?: number }) => put('Add shape', 'shape', (start, end, p) => {
  const d = SHAPES.find((x) => x.id === kind) ?? SHAPES[0], ar = p.width / p.height
  const whole = kind === 'progress'
  return { kind, x: 0.5, y: whole ? 0.985 : 0.5, w: whole ? 1 : d.w / ar, h: whole ? 0.022 : d.h, fill: '#ff5a36', stroke: '#ffffff', ...(d.stroke ? { strokeWidth: 0.012, stroke: '#ff5a36' } : {}), ...structuredClone(s), start: whole ? 0 : start, end: whole ? Math.max(end, projectDuration(p)) : end }
}, 4, kind === 'progress' ? { t: 0, lane: ops.topLane(get().project, 'v') + 1 } : at)
export const addEffect = (e: Partial<Effect>, at?: { t: number; lane?: number }) => put('Add effect', 'effect', (start, end) => ({ ...structuredClone(e), start, end }), 4, at)

// ---------------------------------------------------------------- editing

export function splitHere(all = false) {
  const s = get(), t = now()
  let ids: string[] | null = null
  if (!all) {
    const sel = s.sel.filter((id) => { const f = ops.find(s.project, id); if (!f) return false; const [a, b] = ops.spanOf(f.kind, f.item); return t > a + EPS && t < b - EPS })
    const main = s.project.clips.find((c) => t > c.start + EPS && t < endOf(c) - EPS)
    ids = sel.length ? sel : main ? [main.id] : ops.lists(s.project).flatMap(([k, l]) => l.filter((i) => { const [a, b] = ops.spanOf(k, i); return k !== 'caption' && t > a + EPS && t < b - EPS }).map((i) => i.id)).slice(0, 1)
    if (!ids.length) { toast('Move the playhead over a clip to split it.'); return }
  }
  let right: string[] = []
  if (edit('Split', (p) => { const r = ops.split(p, t, ids); right = r.right; return r.project })) { if (!all && s.sel.length) select(right) }
}
export function splitItem(id: string, t: number) { edit('Split', (p) => ops.split(p, t, [id]).project) }

export function removeSelected(ripple = get().prefs.magnetic) {
  const s = get()
  if (s.cut) { edit('Remove transition', (p) => ops.patch(p, [s.cut as string], ({ transition, ...c }) => { void transition; return c })); set({ cut: null }); return }
  if (s.gap !== null) { const g = s.gap; edit('Close gap', (p) => ops.closeGap(p, g, true)); return }
  const ids = free(s.project, s.sel)
  if (!ids.length) { if (s.sel.length) toast('This track is locked.'); return }
  edit(ids.length > 1 ? `Delete ${ids.length} items` : 'Delete', (p) => ops.removeItems(p, ids, ripple, s.prefs.linked), { select: [] })
}

const CLIP = 'kerf:clipboard'
interface Clipboard { items: ops.Found[]; w: number; h: number }
export function copy(): boolean {
  const s = get(), items = s.sel.map((id) => ops.find(s.project, id)).filter((x): x is ops.Found => !!x)
  if (!items.length) return false
  const data = JSON.stringify({ items, w: s.project.width, h: s.project.height } satisfies Clipboard)
  try { localStorage.setItem(CLIP, data) } catch { return false }
  navigator.clipboard?.writeText(items.map((x) => ('text' in x.item ? x.item.text : x.kind)).join('\n')).catch(() => {})
  return true
}
const clipboard = (): Clipboard | null => { try { return JSON.parse(localStorage.getItem(CLIP) ?? 'null') } catch { return null } }
export function cut() { if (copy()) removeSelected() }
export async function paste() {
  const c = clipboard()
  if (!c) return
  const lack = c.items.filter((x) => 'mediaId' in x.item && !get().media[(x.item as Clip).mediaId])
  if (lack.length) { toast('The copied clips use files that no longer exist.', 'error'); return }
  let ids: string[] = []
  edit('Paste', (p) => { const r = ops.paste(p, c.items, now(), opts()); ids = r.ids; return r.project })
  if (ids.length) { select(ids); const p = get().project; live.player.seek(Math.max(...ids.map((id) => { const f = ops.find(p, id) as ops.Found; return ops.spanOf(f.kind, f.item)[1] })), true) }
}
export function duplicate() {
  const s = get(), items = s.sel.map((id) => ops.find(s.project, id)).filter((x): x is ops.Found => !!x)
  if (!items.length) return
  const end = Math.max(...items.map((x) => ops.spanOf(x.kind, x.item)[1]))
  let ids: string[] = []
  edit('Duplicate', (p) => { const r = ops.paste(p, items, end, opts()); ids = r.ids; return r.project })
  if (ids.length) select(ids)
}
const LOOK_KEYS = ['x', 'y', 'scale', 'rotation', 'opacity', 'flipX', 'flipY', 'fit', 'backdrop', 'backdropColor', 'crop', 'blend', 'radius', 'borderWidth', 'borderColor', 'shadow', 'mask', 'grade', 'look', 'chroma', 'fx', 'animIn', 'animOut', 'animLoop'] as const
const SOUND_KEYS = ['volume', 'gain', 'pan', 'eqLow', 'eqMid', 'eqHigh', 'enhance', 'denoise', 'reverb', 'duck'] as const
const TEXT_KEYS = ['font', 'weight', 'italic', 'align', 'upper', 'letterSpacing', 'lineHeight', 'strokeWidth', 'strokeColor', 'shadowColor', 'shadowOpacity', 'shadowBlur', 'shadowX', 'shadowY', 'glow', 'color2', 'bgColor', 'bgOpacity', 'bgPad', 'bgRadius', 'bgMode', 'width', 'size', 'color', 'x', 'y', 'rotation', 'opacity', 'scale', 'animIn', 'animOut', 'animLoop'] as const
/** Gives the look and sound of the copied item to everything that is selected. */
export function pasteStyle() {
  const c = clipboard(), src = c?.items[0], s = get()
  if (!src || !s.sel.length) { toast('Copy a clip first, then select the clips that should get its look.'); return }
  edit('Paste look', (p) => ops.patch(p, free(p, s.sel), (i, kind) => {
    const keys: readonly string[] = kind === 'title' && src.kind === 'title' ? TEXT_KEYS : ops.hasPicture(kind) && ops.hasPicture(src.kind) ? [...LOOK_KEYS, ...SOUND_KEYS] : ops.isTimed(kind) && ops.isTimed(src.kind) ? SOUND_KEYS : kind === src.kind ? ['fill', 'stroke', 'strokeWidth', 'radius', 'shadow', 'opacity', 'rotation', 'animIn', 'animOut', 'animLoop', 'grade', 'look', 'fx'] : []
    const n = { ...i }, from = src.item as any
    for (const k of keys) if (from[k] === undefined) delete n[k]; else n[k] = structuredClone(from[k])
    return n
  }))
}

export function selectAll() { const p = get().project; select(ops.lists(p).filter(([k]) => k !== 'caption').flatMap(([, l]) => l.map((x) => x.id))) }
export function selectFrom(dir: 1 | -1) { const p = get().project, t = now(); select(ops.lists(p).filter(([k]) => k !== 'caption').flatMap(([k, l]) => l.filter((i) => (dir > 0 ? ops.spanOf(k, i)[1] > t + EPS : i.start < t - EPS)).map((x) => x.id))) }

/** Sets one thing on every selected item. */
export function setAll(label: string, change: (i: any, kind: ops.Kind) => any, key?: string) {
  const ids = free(get().project, get().sel)
  if (!ids.length) { if (get().sel.length) toast('This track is locked.'); return }
  edit(label, (p) => ops.patch(p, ids, change), { key: key && `${key}:${ids.join()}` })
}

export function nudge(frames: number) {
  const s = get(), ids = free(s.project, s.sel)
  if (!ids.length) { live.player.step(frames); return }
  const d = frames * ops.frameLen(s.project)
  const first = ops.find(s.project, ids[0]) as ops.Found
  if (first.kind === 'clip' && s.prefs.magnetic) { reorder(frames > 0 ? 1 : -1); return }
  edit('Move', (p) => ops.moveItems(p, ids, ids[0], { dt: d, lane: null }, opts(), s.media), { key: `nudge:${ids.join()}` })
}
/** Moves the selected main clip one place to the left or right. */
export function reorder(dir: 1 | -1) {
  const s = get(), c = s.project.clips.find((x) => s.sel.includes(x.id))
  if (!c) return
  const i = s.project.clips.indexOf(c), n = s.project.clips[i + dir]
  if (!n) return
  edit('Reorder', (p) => ops.moveItems(p, [c.id], c.id, { dt: dir * (durationOf(n) + 0.001), lane: 'main' }, { ...opts(), magnetic: true }, s.media))
}

/** Q and W: cuts away everything before or after the playhead in the clip there. */
export function trimToPlayhead(edge: 'start' | 'end') {
  const s = get(), t = now()
  const hit = (id: string) => { const f = ops.find(s.project, id); if (!f) return false; const [a, b] = ops.spanOf(f.kind, f.item); return t > a + EPS && t < b - EPS }
  let ids = s.sel.filter(hit)
  if (!ids.length) { const c = s.project.clips.find((x) => hit(x.id)); if (c) ids = [c.id] }
  ids = free(s.project, ids)
  if (!ids.length) { toast('Move the playhead over a clip first.'); return }
  const main = ids.find((id) => s.project.clips.some((c) => c.id === id)), start = main && s.project.clips.find((c) => c.id === main)?.start
  edit(edge === 'start' ? 'Trim start' : 'Trim end', (p) => ids.reduce((q, id) => (id === main ? ops.trimRipple(q, id, edge, t, s.media, opts()) : ops.trimEdge(q, id, edge, t, s.media)), p))
  if (edge === 'start' && typeof start === 'number' && s.prefs.magnetic) live.player.seek(start, true)
}

export function toggleOff() { const f = one(); const off = !(f?.item as Clip | undefined)?.off; setAll(off ? 'Disable' : 'Enable', (i) => ({ ...i, off: off || undefined })) }
export function group() {
  const s = get()
  if (s.sel.length < 2) return
  const items = s.sel.map((id) => ops.find(s.project, id)?.item as Clip), g = items[0]?.group && items.every((x) => x.group === items[0].group) ? undefined : ops.uid()
  edit(g ? 'Group' : 'Ungroup', (p) => ops.patch(p, s.sel, (i) => { const n = { ...i, group: g }; if (!g) delete n.group; return n }))
  toast(g ? 'Grouped. These items now move together.' : 'Group taken apart.')
}
export function detach() { const s = get(), id = s.sel[0]; if (!id) return; let made = ''; edit('Detach sound', (p) => { const r = ops.detachSound(p, id); if (!r) return p; made = r.id; return r.project }); if (made) select([made]) }

// ---------------------------------------------------------------- transitions

export function setTransition(ids: string[], type: string | null, duration = get().prefs.transitionTime) {
  edit(type ? 'Transition' : 'Remove transition', (p) => ops.patch(p, ids, (c) => { const n = { ...c }; if (type) n.transition = { type, duration: c.transition?.duration ?? duration }; else delete n.transition; return n }))
}
/** Picks the cuts a transition is meant for: the selected one, those of selected clips, or the nearest. */
export function applyTransition(type: string) {
  const s = get(), { clips } = s.project
  setPref('transition', type)
  if (s.cut) { setTransition([s.cut], type); return }
  const sel = clips.filter((c) => s.sel.includes(c.id))
  if (sel.length) { setTransition(sel.map((c) => c.id), type); if (sel.length === 1) set({ cut: sel[0].id, sel: [] }); return }
  if (!clips.length) { toast('Add clips to the main track first.'); return }
  const t = now(), c = clips.slice(clips.length > 1 ? 1 : 0).reduce((a, b) => (Math.abs(b.start - t) < Math.abs(a.start - t) ? b : a))
  setTransition([c.id], type)
  set({ cut: c.id, sel: [] })
}
export const transitionEverywhere = (type: string, duration: number) => { edit('Transition on every cut', (p) => ({ ...p, clips: p.clips.map((c, i) => (i ? { ...c, transition: { type, duration } } : c)) })); toast('Every cut now has this transition.') }

// ---------------------------------------------------------------- longer work

async function working<T>(text: string, f: (signal: AbortSignal, report: (p: number) => void) => Promise<T>): Promise<T | null> {
  const stop = new AbortController()
  set({ busy: { text, progress: null, stop: () => stop.abort() } })
  try { return await f(stop.signal, (progress) => { const b = get().busy; if (b) set({ busy: { ...b, progress } }) }) } catch (e) { if ((e as Error).name !== 'AbortError') toast((e as Error).message, 'error'); return null } finally { set({ busy: null }) }
}
export { working }

/** Stops the picture at the playhead for a while. */
export async function freeze(seconds = 2) {
  const s = get(), t = now(), pick = one()
  const c = pick && ops.hasPicture(pick.kind) ? (pick.item as Clip) : s.project.clips.find((x) => t >= x.start - EPS && t < endOf(x) - EPS)
  const m = c && s.media[c.mediaId]
  if (!c || m?.type !== 'video') { toast('Move the playhead over a video first.'); return }
  const at = clamp(t, c.start, endOf(c) - ops.frameLen(s.project))
  const still = await working('Taking the picture…', () => api.still(m.id, sourceTime(c, at - c.start)))
  if (!still) return
  set({ media: { ...get().media, [still.id]: still } })
  edit('Freeze frame', (p) => {
    const f = ops.find(p, c.id)
    if (!f) return p
    const look: Partial<Visual> = {}
    for (const k of LOOK_KEYS) if (!k.startsWith('anim') && c[k] !== undefined) (look as any)[k] = c[k]
    const n: any = { ...look, id: ops.uid(), mediaId: still.id, start: at, in: 0, out: seconds, volume: 1, fadeIn: 0, fadeOut: 0 }
    if (f.kind === 'overlay') return ops.append(p, 'overlay', { ...n, track: ops.freeLane(p, 'v', at, at + seconds, ((f.item as Overlay).track ?? 1) + 1) })
    return insertAt(p, n, at)
  })
}

/** Cuts pauses out of speech. Works on the sound wave: quiet for long enough counts as a pause. */
export async function removeSilence(o: { level: number; shortest: number; keep: number }, dry = false): Promise<number> {
  const s = get(), ids = free(s.project, s.sel).filter((id) => { const f = ops.find(s.project, id); return f && ops.isTimed(f.kind) && s.media[(f.item as Clip).mediaId]?.hasAudio && !(f.item as Clip).speedCurve && !(f.item as Clip).reverse })
  let found = 0
  const plan: [string, [number, number][]][] = []
  for (const id of ids) {
    const c = (ops.find(s.project, id) as ops.Found).item as Clip, pk = await peaksOf(c.mediaId)
    if (!pk) continue
    const parts: [number, number][] = [], lim = (o.level / 100) * 255, i0 = Math.floor(c.in * 100), i1 = Math.min(pk.length / 2, Math.ceil(c.out * 100))
    let from = c.in, quiet = -1
    for (let i = i0; i <= i1; i++) {
      const loud = i < i1 && pk[i * 2 + 1] > lim
      if (!loud && quiet < 0) quiet = i
      if ((loud || i === i1) && quiet >= 0) {
        const a = quiet / 100, b = i / 100
        if ((b - a) / speedOf(c) >= o.shortest) { const x = quiet === i0 ? a : a + o.keep, y = i === i1 ? b : b - o.keep; if (y - x > 0.05) { if (x > from) parts.push([from, x]); from = y; found++ } }
        quiet = -1
      }
    }
    if (from < c.out) parts.push([from, c.out])
    plan.push([id, parts])
  }
  if (dry || !found) return found
  edit('Remove pauses', (p) => [...plan].reverse().reduce((q, [id, parts]) => (parts.length ? ops.keepParts(q, id, parts, opts()) : ops.removeItems(q, [id], opts().magnetic, opts().linked)), p), { select: [] })
  return found
}

const peaks = new Map<string, Promise<Uint8Array | null>>()
const peakData = new Map<string, Uint8Array>()
export function peaksOf(id: string): Promise<Uint8Array | null> {
  let p = peaks.get(id)
  if (!p) {
    p = fetch(`/api/media/${id}/peaks`).then((r) => { if (!r.ok) throw new Error(); return r.arrayBuffer() }).then((b) => { const v = new Uint8Array(b); peakData.set(id, v); return v }, () => { peaks.delete(id); return null })
    peaks.set(id, p)
  }
  return p
}
export const peaksNow = (id: string) => peakData.get(id)

/** Brings clips to the same loudness (−16 LUFS, usual for online video). */
export async function matchLoudness(target = -16) {
  const s = get(), ids = free(s.project, s.sel).filter((id) => { const f = ops.find(s.project, id); return f && ops.isTimed(f.kind) && s.media[(f.item as Clip).mediaId]?.hasAudio })
  if (!ids.length) return
  const gains = await working('Measuring the loudness…', () => Promise.all(ids.map(async (id) => { const c = (ops.find(s.project, id) as ops.Found).item as Clip, { lufs } = await api.loudness(c.mediaId, c.in, c.out); return [id, Number.isFinite(lufs) && lufs > -70 ? clamp(target - lufs, -24, 24) : 0] as const })))
  if (!gains) return
  const g = new Map(gains)
  edit('Match loudness', (p) => ops.patch(p, ids, (i) => ({ ...i, gain: Math.round((g.get(i.id) ?? 0) * 10) / 10 })))
  toast(ids.length > 1 ? 'All of them are now equally loud.' : `Changed by ${(gains[0][1] > 0 ? '+' : '') + gains[0][1].toFixed(1)} dB.`)
}

export async function findScenes() {
  const s = get(), f = one(), c = f?.item as Clip | undefined, m = c && s.media[c.mediaId]
  if (!f || !c || !ops.hasPicture(f.kind) || m?.type !== 'video') { toast('Select a video first.'); return }
  const cuts = await working('Looking for cuts in the video…', async (sig, rep) => follow(await api.scenes(m.id, 10), rep, sig))
  if (!cuts) return
  const inside = cuts.filter((t) => t > c.in + 0.1 && t < c.out - 0.1)
  if (!inside.length || c.speedCurve || c.reverse) { toast('No cuts found in this clip.'); return }
  edit('Split at cuts', (p) => { let q = p, id = c.id; for (const t of inside) { const r = ops.split(q, c.start + (t - c.in) / speedOf(c), [id]); q = r.project; if (r.right[0]) id = r.right[0] } return q })
  toast(`Split into ${inside.length + 1} clips.`, 'good')
}
export async function markBeats() {
  const s = get(), f = one(), c = f?.item as Clip | undefined
  if (!f || !c || !ops.isTimed(f.kind) || !s.media[c.mediaId]?.hasAudio) { toast('Select a piece of music first.'); return }
  const r = await working('Listening for the beat…', () => api.beats(c.mediaId))
  if (!r) return
  const at = r.beats.filter((t) => t >= c.in && t <= c.out).map((t) => ops.quant(s.project, c.start + (c.reverse ? c.out - t : t - c.in) / speedOf(c)))
  if (!at.length) { toast('No clear beat found.'); return }
  edit('Mark beats', (p) => ({ ...p, markers: [...(p.markers ?? []).filter((k) => k.label !== 'Beat' || k.time < c.start || k.time > endOf(c)), ...at.map((time) => ({ id: ops.uid(), time, label: 'Beat', color: '#3aa06b' }))] }))
  toast(`${at.length} beats marked, ${Math.round(r.bpm)} a minute. Clips now snap to them.`, 'good')
}

// ---------------------------------------------------------------- markers and range

export function addMarker(t = now(), o: { label?: string; chapter?: boolean } = {}) {
  const have = get().project.markers?.find((m) => Math.abs(m.time - t) < 0.5 / get().project.fps)
  if (have) { edit('Remove marker', (p) => ({ ...p, markers: p.markers?.filter((m) => m.id !== have.id) })); return }
  edit('Add marker', (p) => ({ ...p, markers: [...(p.markers ?? []), { id: ops.uid(), time: t, label: o.label ?? '', ...(o.chapter ? { chapter: true } : {}) }].sort((a, b) => a.time - b.time) }))
}
export function setRange(edge: 'from' | 'to' | 'clear') {
  const s = get(), t = now()
  if (s.source) { const m = s.media[s.source.id], d = m.duration ?? 5, x = { ...s.source }; if (edge === 'from') { x.from = Math.min(t, d); if (x.to <= x.from) x.to = d } else if (edge === 'to') { x.to = Math.max(t, 0.05); if (x.from >= x.to) x.from = 0 } else { x.from = 0; x.to = d } set({ source: x }); return }
  if (edge === 'clear') { set({ range: { from: null, to: null } }); return }
  const r = { ...s.range, [edge]: t }, end = projectDuration(s.project)
  if (edge === 'from' && (r.to === null || r.to <= t)) r.to = end
  if (edge === 'to' && (r.from === null || r.from >= t)) r.from = 0
  set({ range: r })
}
/** Takes the marked range out of the whole edit. */
export function deleteRange(ripple: boolean) {
  const { range } = get()
  if (range.from === null || range.to === null || range.to <= range.from) return
  const a = range.from, b = range.to
  edit('Delete range', (p) => {
    let n = ops.split(p, a, null).project
    n = ops.split(n, b, null).project
    const gone = ops.lists(n).flatMap(([k, l]) => l.filter((i) => { const [x, y] = ops.spanOf(k, i); return x >= a - EPS && y <= b + EPS }).map((i) => i.id))
    n = ops.drop(n, gone)
    return ripple ? ops.cutTime(n, a, b, true) : n
  }, { select: [] })
  set({ range: { from: null, to: null } })
  live.player.seek(a, true)
}

/** All points where something starts or ends. */
export function edges(p: Project): number[] {
  const out = new Set<number>([0, projectDuration(p)])
  for (const c of p.clips) { out.add(c.start); out.add(endOf(c)) }
  if (!p.clips.length) for (const [k, l] of ops.lists(p)) for (const i of l) for (const t of ops.spanOf(k, i)) out.add(t)
  return [...out].sort((a, b) => a - b)
}
export function jump(dir: 1 | -1, what: 'edit' | 'marker' = 'edit') {
  const p = get().project, t = live.player.time, l = what === 'edit' ? edges(p) : (p.markers ?? []).map((m) => m.time).sort((a, b) => a - b)
  const n = dir > 0 ? l.find((x) => x > t + 0.001) : l.findLast((x) => x < t - 0.001)
  if (n !== undefined) live.player.seek(n)
}

// ---------------------------------------------------------------- files

export function openSource(id: string | null) {
  if (!id) { set({ source: null }); return }
  const m = get().media[id]
  if (m) set({ source: { id, from: 0, to: m.type === 'image' ? get().prefs.stillTime : m.duration ?? 0 }, editing: null, cropping: null })
}
export async function deleteFile(ids: string[]) {
  let gone = 0
  for (const id of ids) {
    const s = get()
    if (usedMedia(s.project).has(id)) { toast(`“${s.media[id]?.name}” is used in this video. Remove it from the timeline first.`, 'error'); continue }
    try {
      await flush()
      await api.removeMedia(id)
      const n = get(), { [id]: old, ...media } = n.media, ok = (x: { project: Project }) => !usedMedia(x.project).has(id)
      void old
      // Steps in the history that still show the file cannot be brought back.
      set({ media, past: n.past.filter(ok), future: n.future.filter(ok), project: { ...n.project, bin: n.project.bin?.filter((x) => x !== id) }, source: n.source?.id === id ? null : n.source })
      gone++
    } catch (e) { toast((e as Error).message, 'error') }
  }
  if (gone) toast(gone === 1 ? 'The file was deleted.' : `${gone} files were deleted.`)
}
/** Exchanges the file of a clip and keeps everything else. */
export function replaceMedia(id: string, m: MediaItem) {
  edit('Replace file', (p) => {
    const f = ops.find(p, id)
    if (!f || !ops.isTimed(f.kind) || (f.kind === 'audio' ? !m.hasAudio : m.type === 'audio')) return p
    const c = f.item as Clip, len = c.out - c.in, d = m.type === 'image' ? Infinity : m.duration ?? 0, from = m.type === 'image' ? 0 : Math.min(c.in, Math.max(0, d - len))
    return ops.retime(p, id, { mediaId: m.id, in: from, out: Math.min(d, from + len) }, opts())
  })
}
