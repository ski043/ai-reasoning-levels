import { AudioLines, Blend, Eye, EyeOff, Flag, Headphones, Image, Link2, Lock, LockOpen, Magnet, Maximize2, Mic, MousePointer2, FoldHorizontal, Plus, Scissors, ScanLine, SeparatorVertical, Shapes, Slice, Snowflake, Sparkles, Trash2, Type, Unlink2, Volume2, VolumeX } from 'lucide-react'
import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { clamp, durationOf, endOf, exactFps, keyValue, projectDuration, speedOf, timecode, transitionWindow } from '../../../shared/time.ts'
import { TRANSITIONS } from '../../../shared/transitions.ts'
import type { AudioClip, Caption, Clip, Effect, Marker, MediaItem, Overlay, Project, Shape, Title } from '../../../shared/types.ts'
import * as ops from '../model/ops.ts'
import * as act from '../state/actions.ts'
import { importFiles } from '../state/session.ts'
import { edit, gesture, get, live, select, set, setPref, toast, useStore, withGroup } from '../state/store.ts'
import { Btn, Drop, showMenu, type MenuItem } from './controls.tsx'
import { drag } from './dnd.ts'
import { Strip } from './strips.tsx'

const HEAD = 118, PAD = 14, SNAP = 9
export const COLORS: Record<string, string> = { clip: '#5b84a8', overlay: '#7f73b8', title: '#c9932f', shape: '#6d9a4e', effect: '#b0608f', voice: '#2f9c8c', music: '#3fa35f', sfx: '#a0a03c', caption: '#b97a4d' }
const LABELS: Record<ops.Kind, string> = { clip: 'Clip', overlay: 'Overlay', audio: 'Sound', title: 'Text', shape: 'Shape', effect: 'Effect', caption: 'Caption' }

// ---------------------------------------------------------------- zoom, shared with the toolbar

export const zoom: { set: (pps: number, at?: number) => void; fit: () => void; pps: number; reveal: (t: number) => void } = { set: () => {}, fit: () => {}, pps: 60, reveal: () => {} }
const MIN = 0.4, MAX = 1800
const toSlider = (p: number) => Math.log(p / MIN) / Math.log(MAX / MIN), fromSlider = (v: number) => MIN * (MAX / MIN) ** v

interface Row { key: string; y: number; h: number; side: 'v' | 'a' | 'main' | 'cap' }
function rowsOf(p: Project, k: number): Row[] {
  const out: Row[] = []
  let y = 0
  const add = (key: string, side: Row['side'], h: number, gap = 3) => { out.push({ key, side, y, h: Math.round(h) }); y += Math.round(h) + gap }
  if (p.captions?.items.length) add('captions', 'cap', 24)
  const v = ops.laneItems(p, 'v'), top = ops.topLane(p, 'v')
  for (let i = top; i >= 1; i--) add(`v${i}`, 'v', v.some((x) => x.lane === i && x.kind === 'overlay') ? 46 * k : 26)
  add('main', 'main', 78 * k, 5)
  const a = ops.topLane(p, 'a')
  for (let i = 0; i <= a; i++) add(`a${i}`, 'a', 44 * k)
  return out
}
const titleOf = (p: Project, kind: ops.Kind, i: ops.AnyItem, media: Record<string, MediaItem>): string => {
  if (kind === 'title') return (i as Title).name || (i as Title).text.replace(/\n/g, ' ') || 'Text'
  if (kind === 'caption') return (i as Caption).text
  if (kind === 'shape') return (i as Shape).name || (i as Shape).kind[0].toUpperCase() + (i as Shape).kind.slice(1)
  if (kind === 'effect') return (i as Effect).name || 'Effect layer'
  void p
  return (i as Clip).name || media[(i as Clip).mediaId]?.name || LABELS[kind]
}
const colorOf = (kind: ops.Kind, i: ops.AnyItem) => (ops.isTimed(kind) ? (i as Clip).color : undefined) ?? (kind === 'audio' ? COLORS[(i as AudioClip).role ?? 'voice'] : COLORS[kind])

function snapPoints(p: Project, skip: Set<string>, playhead = true): number[] {
  const out = [0]
  for (const [k, l] of ops.lists(p)) if (k !== 'caption') for (const i of l) if (!skip.has(i.id)) out.push(...ops.spanOf(k, i))
  for (const m of p.markers ?? []) out.push(m.time)
  const { range } = get()
  if (range.from !== null) out.push(range.from)
  if (range.to !== null) out.push(range.to)
  if (playhead) out.push(live.player.time)
  return out
}
/** The snap point closest to one of the times, as a correction. */
function snapTo(times: number[], points: number[], pps: number): { d: number; at: number } | null {
  if (!get().prefs.snapping) return null
  let best: { d: number; at: number } | null = null
  for (const t of times) for (const q of points) { const d = q - t; if (Math.abs(d) * pps < SNAP && (!best || Math.abs(d) < Math.abs(best.d))) best = { d, at: q } }
  return best
}

interface Hint { left: number; top: number; width: number; height: number; label: string }
interface Local { ghost: Hint | null; line: number | null; lane: { y: number } | null; tip: { x: number; y: number; text: string } | null; box: { l: number; t: number; w: number; h: number } | null; dropAt: { x: number; y: number; h: number; w: number; label: string } | null; frozen: Row[] | null; cutHot: string | null }
const NONE: Local = { ghost: null, line: null, lane: null, tip: null, box: null, dropAt: null, frozen: null, cutHot: null }

export function Timeline() {
  const project = useStore((s) => s.project), media = useStore((s) => s.media), sel = useStore((s) => s.sel), cut = useStore((s) => s.cut), gap = useStore((s) => s.gap)
  const range = useStore((s) => s.range), tool = useStore((s) => s.tool), prefs = useStore((s) => s.prefs), source = useStore((s) => s.source)
  const [pps, setPps] = useState(60), [view, setView] = useState({ a: 0, b: 1600 }), [ui, setUi] = useState<Local>(NONE), [width, setWidth] = useState(1000)
  const scroller = useRef<HTMLDivElement>(null), lanesEl = useRef<HTMLDivElement>(null), headEl = useRef<HTMLDivElement>(null), headLine = useRef<HTMLDivElement>(null), skimEl = useRef<HTMLDivElement>(null)
  const ppsRef = useRef(pps); ppsRef.current = pps
  const keep = useRef<{ t: number; x: number } | null>(null), own = useRef(false)
  const dur = projectDuration(project), fps = exactFps(project.fps)
  const show = (x: Partial<Local>) => setUi((u) => ({ ...u, ...x }))

  const rows = useMemo(() => {
    const now = rowsOf(project, prefs.lanes)
    if (!ui.frozen) return now
    // While something is dragged the lanes stay where they are.
    const extra = now.filter((r) => !ui.frozen?.some((f) => f.key === r.key))
    let y = 0
    const above = extra.filter((r) => r.side === 'v').map((r) => { const q = { ...r, y: y - 0 }; y += r.h + 3; return q })
    const last = ui.frozen[ui.frozen.length - 1]
    let below = last.y + last.h + 3
    return [...above.map((r) => ({ ...r, y: r.y - y })), ...ui.frozen, ...extra.filter((r) => r.side === 'a').map((r) => { const q = { ...r, y: below }; below += r.h + 3; return q })]
  }, [project, prefs.lanes, ui.frozen])
  const rowsRef = useRef(rows); rowsRef.current = rows
  const total = rows.length ? Math.max(...rows.map((r) => r.y + r.h)) : 0
  const rowAt = useMemo(() => new Map(rows.map((r) => [r.key, r])), [rows])

  // -------------------------------------------------- zoom and scroll

  const measure = useCallback(() => {
    const el = scroller.current
    if (!el) return
    const a = Math.floor((el.scrollLeft - 600) / 512) * 512, b = Math.ceil((el.scrollLeft + el.clientWidth + 600) / 512) * 512
    setView((v) => (v.a === a && v.b === b ? v : { a, b }))
  }, [])
  const zoomTo = useCallback((v: number, at?: number) => {
    own.current = true
    const el = scroller.current as HTMLDivElement, old = ppsRef.current, n = clamp(v, MIN, MAX)
    const head = live.player.time * old + HEAD + PAD - el.scrollLeft
    const x = at ?? (head > HEAD && head < el.clientWidth ? head : (el.clientWidth + HEAD) / 2)
    keep.current = { t: (el.scrollLeft + x - HEAD - PAD) / old, x }
    setPps(n)
  }, [])
  useLayoutEffect(() => { const k = keep.current, el = scroller.current; if (k && el) { el.scrollLeft = k.t * pps + HEAD + PAD - k.x; keep.current = null } place(live.player.time); measure() }, [pps, measure])
  useEffect(() => {
    zoom.pps = pps
    zoom.set = zoomTo
    zoom.fit = () => { const el = scroller.current as HTMLDivElement, d = projectDuration(get().project); keep.current = { t: 0, x: HEAD + PAD }; setPps(clamp((el.clientWidth - HEAD - PAD - 60) / Math.max(1, d), MIN, 400)) }
    zoom.reveal = (t) => { const el = scroller.current as HTMLDivElement, x = t * ppsRef.current; if (x < el.scrollLeft || x > el.scrollLeft + el.clientWidth - HEAD - PAD - 40) el.scrollLeft = Math.max(0, x - (el.clientWidth - HEAD) * 0.3) }
  }, [pps, zoomTo])
  useEffect(() => {
    const el = scroller.current as HTMLDivElement
    const wheel = (e: WheelEvent) => { if (e.ctrlKey || e.metaKey || e.altKey) { e.preventDefault(); zoomTo(ppsRef.current * Math.exp(-e.deltaY * (e.ctrlKey && Math.abs(e.deltaY) < 50 ? 0.012 : 0.0035)), e.clientX - el.getBoundingClientRect().left) } }
    el.addEventListener('wheel', wheel, { passive: false })
    const ro = new ResizeObserver(() => { setWidth(el.clientWidth); measure() }); ro.observe(el)
    return () => { el.removeEventListener('wheel', wheel); ro.disconnect() }
  }, [zoomTo, measure])
  // Until somebody zooms by hand, everything stays in view while the video grows.
  const was = useRef(0)
  useEffect(() => { const grown = dur > was.current; was.current = dur; if (!own.current && grown && !live.player.playing) { const el = scroller.current as HTMLDivElement, room = el.clientWidth - HEAD - PAD - 60; if (dur * ppsRef.current > room || dur * ppsRef.current < room * 0.3) zoom.fit() } }, [dur])

  function place(t: number) { const x = `translateX(${t * ppsRef.current}px)`; if (headEl.current) headEl.current.style.transform = x; if (headLine.current) headLine.current.style.transform = x }
  useEffect(() => {
    const f = (t: number) => {
      if (get().source) return
      place(t)
      const el = scroller.current
      if (el && live.player.playing) { const x = t * ppsRef.current - el.scrollLeft, w = el.clientWidth - HEAD - PAD; if (x > w - 30 || x < 0) el.scrollLeft = Math.max(0, t * ppsRef.current - (live.player.rate > 0 ? 40 : w - 60)) }
    }
    f(live.player.time)
    return live.player.onTime(f)
  }, [])
  useEffect(() => { if (!source) requestAnimationFrame(() => place(live.player.time)) }, [source])

  const timeAt = (clientX: number) => { const el = scroller.current as HTMLDivElement; return Math.max(0, (clientX - el.getBoundingClientRect().left + el.scrollLeft - HEAD - PAD) / ppsRef.current) }
  const yAt = (clientY: number) => clientY - (lanesEl.current as HTMLDivElement).getBoundingClientRect().top
  /** Runs f again and again while the mouse is near the border, so a drag can go on past it. */
  const edgeScroll = (last: { e: PointerEvent | null }, f: (e: PointerEvent) => void) => {
    const el = scroller.current as HTMLDivElement
    const t = setInterval(() => {
      const e = last.e
      if (!e) return
      const r = el.getBoundingClientRect(), dx = e.clientX > r.right - 28 ? e.clientX - r.right + 28 : e.clientX < r.left + HEAD + 12 ? e.clientX - r.left - HEAD - 12 : 0
      if (dx) { const old = el.scrollLeft; el.scrollLeft += clamp(dx, -40, 40) * 0.7; if (el.scrollLeft !== old) f(e) }
    }, 16)
    return () => clearInterval(t)
  }

  /** Which lane the mouse is over. `open` is set between two lanes, where a new one would go. */
  const laneAt = (y: number, side: 'v' | 'a', rs: Row[], mainOk: boolean): { lane: string | null; open?: number; y: number; h: number } => {
    const l = rs.filter((r) => r.side === side), main = rs.find((r) => r.side === 'main') as Row
    if (mainOk && y >= main.y - 2 && y <= main.y + main.h) return { lane: 'main', y: main.y, h: main.h }
    if (side === 'v' && !l.length) return { lane: 'v1', open: 1, y: main.y - 4, h: 0 }
    if (side === 'a' && !l.length) return { lane: 'a0', open: 0, y: main.y + main.h + 3, h: 0 }
    for (const r of l) {
      const k = Number(r.key.slice(1))
      if (y >= r.y + 6 && y <= r.y + r.h - 6) return { lane: r.key, y: r.y, h: r.h }
      if (y >= r.y - 4 && y < r.y + 6) return { lane: r.key, open: side === 'v' ? k + 1 : k, y: r.y - 2, h: 0 }
      if (y > r.y + r.h - 6 && y < r.y + r.h + 1) return { lane: r.key, open: side === 'v' ? k : k + 1, y: r.y + r.h + 1, h: 0 }
    }
    const f = l[0], b = l[l.length - 1]
    if (y < f.y) return side === 'v' ? { lane: f.key, open: Number(f.key.slice(1)) + 1, y: f.y - 2, h: 0 } : { lane: f.key, open: 0, y: f.y - 2, h: 0 }
    if (side === 'a') return { lane: b.key, open: Number(b.key.slice(1)) + 1, y: b.y + b.h + 1, h: 0 }
    return { lane: b.key, open: 1, y: b.y + b.h + 1, h: 0 }
  }

  // -------------------------------------------------- moving

  const move = useCallback((e: React.PointerEvent, kind: ops.Kind, id: string) => {
    if (e.button !== 0) return
    e.preventDefault(); e.stopPropagation()
    ;(document.activeElement as HTMLElement | null)?.blur?.()
    const s = get(), t0 = timeAt(e.clientX)
    if (s.source) set({ source: null })
    if (s.tool === 'blade') { const pts = snapPoints(s.project, new Set([id])), q = snapTo([t0], pts, ppsRef.current); act.splitItem(id, q ? q.at : t0); return }
    const f = ops.find(s.project, id) as ops.Found
    const add = e.shiftKey || e.metaKey || e.ctrlKey, had = s.sel.includes(id)
    if (add) select(had ? s.sel.filter((x) => x !== id) : [...s.sel, ...withGroup(s.project, [id])]); else if (!had) select(withGroup(s.project, [id]))
    if (ops.isLocked(s.project, f.kind, f.item)) return
    if (s.tool === 'trim' && ops.isTimed(kind)) { slide(e, id); return }
    const ids = act.free(s.project, get().sel)
    if (!ids.includes(id)) return
    const copy = e.altKey, x0 = e.clientX, y0 = e.clientY, el = scroller.current as HTMLDivElement, s0 = el.scrollLeft
    const [a, b] = ops.spanOf(f.kind, f.item), own = rowsRef.current.find((r) => r.key === ops.laneOf(f.kind, f.item)) as Row
    const base = rowsRef.current, skip = new Set(ids), pts = snapPoints(s.project, skip)
    const times = ids.length > 40 ? [a, b] : ids.flatMap((i) => { const q = ops.find(s.project, i) as ops.Found; return ops.spanOf(q.kind, q.item) })
    const magnetic = f.kind === 'clip' && s.prefs.magnetic
    let g: ReturnType<typeof gesture> | null = null, to: ops.MoveTarget | null = null
    const last: { e: PointerEvent | null } = { e: null }
    let stopScroll = () => {}
    const run = (q: PointerEvent) => {
      const dx = q.clientX - x0 + el.scrollLeft - s0
      let dt = dx / ppsRef.current
      const y = yAt(q.clientY), hit = f.kind === 'caption' ? null : laneAt(y, f.kind === 'audio' ? 'a' : 'v', base, ops.hasPicture(f.kind) && ids.length === 1)
      const toMain = hit?.lane === 'main'
      const sn = magnetic && toMain ? null : snapTo(times.map((x) => x + dt), pts, ppsRef.current)
      if (sn) dt += sn.d
      dt = Math.max(-Math.min(...times), dt)
      const pointer = timeAt(q.clientX)
      to = { dt, lane: hit?.lane ?? null, newLane: hit?.open, pointer }
      // From the main track upwards only when the mouse really is above it.
      if (f.kind === 'clip' && (ids.length > 1 || !hit || (hit.lane !== 'main' && y > own.y))) to = { dt, lane: 'main', pointer }
      const live1 = to.newLane !== undefined ? { dt, lane: f.kind === 'clip' ? 'main' : null, pointer } : to
      if (!copy) g?.update((p) => ops.moveItems(p, ids, id, live1 as ops.MoveTarget, act.opts(), get().media))
      const mainish = toMain || (f.kind === 'clip' && to.lane === 'main')
      const slot = mainish && (magnetic || f.kind === 'overlay')
      show({
        ghost: copy || slot || to.newLane !== undefined ? { left: (a + dt) * ppsRef.current, top: to.newLane !== undefined ? (hit?.y ?? 0) - own.h / 2 : slot ? y - own.h / 2 : hit?.y ?? own.y, width: (b - a) * ppsRef.current, height: own.h, label: titleOf(s.project, f.kind, f.item, get().media) + (ids.length > 1 ? ` +${ids.length - 1}` : '') } : null,
        line: sn && !slot ? sn.at : null, lane: to.newLane !== undefined && hit ? { y: hit.y } : null,
        tip: slot ? null : { x: q.clientX, y: q.clientY, text: timecode(Math.max(0, a + dt), s.project.fps) },
      })
    }
    const onMove = (q: PointerEvent) => {
      if (!g) { if (Math.hypot(q.clientX - x0, q.clientY - y0) < 4) return; g = gesture(); show({ frozen: base }); stopScroll = edgeScroll(last, run); document.body.classList.add('dragging') }
      last.e = q; run(q)
    }
    const done = (ok: boolean) => {
      window.removeEventListener('pointermove', onMove); window.removeEventListener('pointerup', up); window.removeEventListener('keydown', key, true); window.removeEventListener('pointercancel', cancel)
      stopScroll(); document.body.classList.remove('dragging'); setUi(NONE)
      if (!g) { if (ok && !add && had && get().sel.length > 1) select(withGroup(get().project, [id])); return }
      if (!ok || !to) { g.cancel(); return }
      const target = to
      if (copy) {
        g.cancel()
        const items = ids.map((i) => ops.find(s.project, i) as ops.Found), t = Math.max(0, Math.min(...items.map((x) => x.item.start)) + target.dt)
        let made: string[] = []
        edit('Duplicate', (p) => { const r = ops.paste(p, items, t, act.opts()); made = r.ids; return r.project })
        if (made.length) select(made)
        return
      }
      g.update((p) => ops.moveItems(p, ids, id, target, act.opts(), get().media))
      g.commit('Move')
    }
    const up = () => done(true), cancel = () => done(false), key = (k: KeyboardEvent) => { if (k.key === 'Escape') { k.stopPropagation(); done(false) } }
    window.addEventListener('pointermove', onMove); window.addEventListener('pointerup', up); window.addEventListener('keydown', key, true); window.addEventListener('pointercancel', cancel)
  }, [])

  /** One drag that changes the project: update on every move, one step in the history. */
  const pull = (e: React.PointerEvent, label: string, step: (dx: number, dy: number, q: PointerEvent, base: Project) => ((p: Project) => Project) | null, o: { cursor?: string; click?: () => void } = {}) => {
    e.preventDefault(); e.stopPropagation()
    ;(document.activeElement as HTMLElement | null)?.blur?.()
    const el = scroller.current as HTMLDivElement, x0 = e.clientX, y0 = e.clientY, s0 = el.scrollLeft, last: { e: PointerEvent | null } = { e: null }
    let g: ReturnType<typeof gesture> | null = null, stopScroll = () => {}
    const run = (q: PointerEvent) => { const f = step(q.clientX - x0 + el.scrollLeft - s0, q.clientY - y0, q, (g as NonNullable<typeof g>).base); if (f) g?.update(f) }
    const onMove = (q: PointerEvent) => { if (!g) { if (Math.hypot(q.clientX - x0, q.clientY - y0) < 2) return; g = gesture(); show({ frozen: rowsRef.current }); stopScroll = edgeScroll(last, run); if (o.cursor) document.body.style.cursor = o.cursor } last.e = q; run(q) }
    const done = (ok: boolean) => {
      window.removeEventListener('pointermove', onMove); window.removeEventListener('pointerup', up); window.removeEventListener('pointercancel', cancel); window.removeEventListener('keydown', key, true)
      stopScroll(); document.body.style.cursor = ''; setUi(NONE); live.player.peek(null)
      if (!g) { if (ok) o.click?.(); return }
      if (ok) g.commit(label); else g.cancel()
    }
    const up = () => done(true), cancel = () => done(false), key = (k: KeyboardEvent) => { if (k.key === 'Escape') { k.stopPropagation(); done(false) } }
    window.addEventListener('pointermove', onMove); window.addEventListener('pointerup', up); window.addEventListener('pointercancel', cancel); window.addEventListener('keydown', key, true)
  }

  const trim = useCallback((e: React.PointerEvent, kind: ops.Kind, id: string, edge: 'start' | 'end') => {
    if (e.button !== 0) return
    const s = get(), f = ops.find(s.project, id) as ops.Found
    if (s.tool === 'blade') { move(e, kind, id); return }
    if (!s.sel.includes(id)) select([id])
    if (ops.isLocked(s.project, f.kind, f.item)) { e.stopPropagation(); return }
    const i = s.project.clips.findIndex((c) => c.id === id), [a, b] = ops.spanOf(kind, f.item), at = edge === 'start' ? a : b
    const other = kind === 'clip' ? (edge === 'start' ? s.project.clips[i - 1] : s.project.clips[i + 1]) : undefined
    const joined = other && Math.abs((edge === 'start' ? endOf(other) : other.start) - at) < 0.002
    const rolling = joined && (s.tool === 'trim' || e.metaKey || e.ctrlKey), nextId = edge === 'start' ? id : other?.id
    const pts = snapPoints(s.project, new Set([id])), others = s.sel.filter((x) => x !== id && kind !== 'clip').map((x) => ops.find(s.project, x) as ops.Found).filter((x) => x && x.kind !== 'clip' && Math.abs(ops.spanOf(x.kind, x.item)[edge === 'start' ? 0 : 1] - at) < 0.002).map((x) => x.item.id)
    pull(e, rolling ? 'Move cut' : 'Trim', (dx, _dy, q) => {
      let t = at + dx / ppsRef.current
      const sn = snapTo([t], pts, ppsRef.current)
      if (sn) t = sn.at
      return (p) => {
        const n = rolling && nextId ? ops.roll(p, nextId, t, get().media) : kind === 'clip' ? ops.trimRipple(p, id, edge, t, get().media, act.opts()) : [id, ...others].reduce((r, x) => ops.trimEdge(r, x, edge, t, get().media), p)
        const c = (ops.find(n, id) as ops.Found), [x, y] = ops.spanOf(c.kind, c.item), d = y - x - (b - a), sh = rolling ? (edge === 'start' ? x - a : y - b) : edge === 'start' ? -d : d
        live.player.peek(edge === 'start' ? x : Math.max(x, y - ops.frameLen(p)), false)
        show({ line: sn && Math.abs((kind === 'clip' && edge === 'start' && !rolling ? at - d : edge === 'start' ? x : y) - sn.at) < 0.001 && !(kind === 'clip' && edge === 'start') ? sn.at : null, tip: { x: q.clientX, y: q.clientY, text: `${sh >= 0 ? '+' : '−'}${timecode(Math.abs(sh), p.fps).replace(/^00:/, '')}   ${timecode(y - x, p.fps).replace(/^00:/, '')}` } })
        return n
      }
    }, { cursor: rolling ? 'col-resize' : 'ew-resize' })
  }, [move])

  const slide = (e: React.PointerEvent, id: string) => pull(e, 'Slip', (dx, _d, q) => (p) => {
    const n = ops.slip(p, id, dx / ppsRef.current, get().media), c = ops.find(n, id)?.item as Clip
    live.player.peek(c.start)
    show({ tip: { x: q.clientX, y: q.clientY, text: `Shows ${timecode(c.in, p.fps).replace(/^00:/, '')} – ${timecode(c.out, p.fps).replace(/^00:/, '')} of the file` } })
    return n
  }, { cursor: 'grab' })

  const fade = useCallback((e: React.PointerEvent, id: string, edge: 'fadeIn' | 'fadeOut') => {
    const s = get(), f = ops.find(s.project, id) as ops.Found, i = f.item as Clip, [a, b] = ops.spanOf(f.kind, i), d = b - a, v0 = i[edge] ?? 0
    if (!s.sel.includes(id)) select([id])
    pull(e, 'Fade', (dx, _dy, q) => {
      const v = clamp(ops.quant(s.project, v0 + (edge === 'fadeIn' ? dx : -dx) / ppsRef.current), 0, d - ((edge === 'fadeIn' ? i.fadeOut : i.fadeIn) ?? 0))
      show({ tip: { x: q.clientX, y: q.clientY, text: `Fade ${edge === 'fadeIn' ? 'in' : 'out'} ${v.toFixed(2)} s` } })
      return (p) => ops.patch(p, [id], (x) => ({ ...x, [edge]: v }))
    }, { cursor: 'ew-resize' })
  }, [])

  const volume = useCallback((e: React.PointerEvent, id: string, h: number) => {
    const s = get(), i = ops.find(s.project, id)?.item as Clip, v0 = i.volume, keys = i.keys?.volume
    if (!s.sel.includes(id)) select([id])
    if (e.altKey) {
      e.preventDefault(); e.stopPropagation()
      const t = clamp(timeAt(e.clientX) - i.start, 0, durationOf(i))
      edit('Volume point', (p) => ops.patch(p, [id], (x) => ({ ...x, keys: ops.setKey(x, 'volume', t, keyValue(x.keys?.volume, t, x.volume), fps) })))
      return
    }
    pull(e, 'Volume', (_dx, dy, q) => {
      const d = (-dy / h) * 2, lim = (v: number) => { const x = clamp(v, 0, 2); return Math.abs(x - 1) < 0.03 ? 1 : Math.round(x * 100) / 100 }
      show({ tip: { x: q.clientX, y: q.clientY, text: `Volume ${Math.round(lim((keys ? keyValue(keys, timeAt(q.clientX) - i.start, v0) : v0) + d) * 100)} %` } })
      return (p) => ops.patch(p, [id], (x) => (keys ? { ...x, keys: { ...x.keys, volume: keys.map((k) => ({ ...k, v: clamp(k.v + d, 0, 2) })) } } : { ...x, volume: lim(v0 + d) }))
    }, { cursor: 'ns-resize' })
  }, [fps])
  const volumeKey = useCallback((e: React.PointerEvent, id: string, k: number, h: number) => {
    if (e.button !== 0) return
    const s = get(), i = ops.find(s.project, id)?.item as Clip, keys = i.keys?.volume ?? [], key = keys[k], d = durationOf(i)
    if (e.altKey) { e.stopPropagation(); edit('Remove volume point', (p) => ops.patch(p, [id], (x) => { const n = ops.dropKey(x.keys, 'volume', key.t, fps), y = { ...x, keys: n }; if (!n) delete y.keys; return y })); return }
    pull(e, 'Volume point', (dx, dy, q) => {
      const t = clamp(key.t + dx / ppsRef.current, keys[k - 1] ? keys[k - 1].t + 0.02 : 0, keys[k + 1] ? keys[k + 1].t - 0.02 : d), v = clamp(key.v - (dy / h) * 2, 0, 2)
      show({ tip: { x: q.clientX, y: q.clientY, text: `Volume ${Math.round(v * 100)} %` } })
      return (p) => ops.patch(p, [id], (x) => ({ ...x, keys: { ...x.keys, volume: keys.map((o, n) => (n === k ? { ...o, t, v } : o)) } }))
    })
  }, [fps])

  const pullTransition = (e: React.PointerEvent, c: Clip, side: 1 | -1) => {
    const w = transitionWindow(project.clips, project.clips.indexOf(c)), d0 = w ? w.to - w.from : c.transition?.duration ?? 0.5
    pull(e, 'Transition length', (dx, _dy, q) => {
      const d = clamp(ops.quant(project, d0 + (side * dx * (w?.half ? 1 : 2)) / ppsRef.current), 2 * ops.frameLen(project), 10)
      show({ tip: { x: q.clientX, y: q.clientY, text: `${d.toFixed(2)} s` } })
      return (p) => ops.patch(p, [c.id], (x) => ({ ...x, transition: { ...x.transition, duration: d } }))
    }, { cursor: 'ew-resize' })
  }

  // -------------------------------------------------- playhead, selection box, skimming

  const scrubTo = (x: number, snap: boolean) => { let t = timeAt(x); if (snap) { const q = snapTo([t], snapPoints(get().project, new Set(), false), ppsRef.current * 1.6); if (q) t = q.at } live.player.seek(Math.min(t, Math.max(projectDuration(get().project), 0) + 600)) }
  const ruler = (e: React.PointerEvent) => {
    if (e.button !== 0) return
    e.preventDefault()
    ;(document.activeElement as HTMLElement | null)?.blur?.()
    if (get().source) set({ source: null })
    const was = live.player.playing
    if (was) live.player.pause()
    scrubTo(e.clientX, e.shiftKey)
    const last: { e: PointerEvent | null } = { e: null }, run = (q: PointerEvent) => scrubTo(q.clientX, q.shiftKey), stop = edgeScroll(last, run)
    const mv = (q: PointerEvent) => { last.e = q; run(q) }, up = () => { stop(); window.removeEventListener('pointermove', mv); window.removeEventListener('pointerup', up); if (was) live.player.play(1) }
    window.addEventListener('pointermove', mv); window.addEventListener('pointerup', up)
  }
  const background = (e: React.PointerEvent) => {
    if (e.button !== 0) return
    e.preventDefault()
    ;(document.activeElement as HTMLElement | null)?.blur?.()
    if (get().source) set({ source: null })
    const x0 = e.clientX, y0 = e.clientY, s0 = (scroller.current as HTMLDivElement).scrollLeft, t0 = timeAt(x0), top = yAt(y0), add = e.shiftKey || e.metaKey, old = get().sel
    let on = false
    const mv = (q: PointerEvent) => {
      if (!on && Math.hypot(q.clientX - x0, q.clientY - y0) < 4) return
      on = true
      const t1 = timeAt(q.clientX), y1 = yAt(q.clientY), a = Math.min(t0, t1), b = Math.max(t0, t1), ya = Math.min(top, y1), yb = Math.max(top, y1)
      show({ box: { l: a * ppsRef.current, t: ya, w: (b - a) * ppsRef.current, h: yb - ya } })
      const p = get().project, ids: string[] = []
      for (const [k, l] of ops.lists(p)) for (const i of l) { const r = rowAt.get(ops.laneOf(k, i)), [x, y] = ops.spanOf(k, i); if (r && x < b && y > a && r.y < yb && r.y + r.h > ya) ids.push(i.id) }
      select(add ? [...new Set([...old, ...withGroup(p, ids)])] : withGroup(p, ids))
    }
    const up = () => { window.removeEventListener('pointermove', mv); window.removeEventListener('pointerup', up); setUi(NONE); if (!on) { if (!add) select([]); if ((scroller.current as HTMLDivElement).scrollLeft === s0) scrubTo(x0, false) } }
    window.addEventListener('pointermove', mv); window.addEventListener('pointerup', up)
  }
  const hover = (e: React.PointerEvent) => {
    if (!prefs.skimming || live.player.playing || e.buttons || source) return
    const t = timeAt(e.clientX)
    if (skimEl.current) { skimEl.current.style.opacity = '1'; skimEl.current.style.transform = `translateX(${t * pps}px)` }
    if (t <= dur) live.player.peek(t, true)
  }
  const unhover = () => { if (skimEl.current) skimEl.current.style.opacity = '0'; if (prefs.skimming) live.player.peek(null) }

  // -------------------------------------------------- dropping files and things from the panels

  const target = (e: React.DragEvent) => {
    const d = drag.now, y = yAt(e.clientY), audio = d?.kind === 'media' && d.items.every((x) => x.m.type === 'audio'), pic = !d || (d.kind === 'media' && !audio)
    let t = timeAt(e.clientX)
    const len = d?.kind === 'media' ? d.items.reduce((a, x) => a + (x.to !== undefined && x.from !== undefined ? x.to - x.from : act.lengthOf(x.m)), 0) : d?.kind === 'title' ? d.dur ?? 3 : 4
    const main = rows.find((r) => r.side === 'main') as Row
    let hit = laneAt(y, audio ? 'a' : 'v', rows, pic)
    if (pic && y > main.y) hit = { lane: 'main', y: main.y, h: main.h }
    if (hit.lane === 'main') { const s = ops.mainSlot(project, t, len, prefs.magnetic); t = s.at } else { const sn = snapTo([t, t + len], snapPoints(project, new Set()), pps); if (sn) t += sn.d }
    return { t: Math.max(0, t), len, hit }
  }
  const over = (e: React.DragEvent) => {
    const files = e.dataTransfer.types.includes('Files'), d = drag.now
    if (!files && !d) return
    e.preventDefault(); e.stopPropagation(); e.dataTransfer.dropEffect = 'copy'
    if (d?.kind === 'transition') { const c = nearCut(timeAt(e.clientX)); show({ cutHot: c?.id ?? null }); return }
    if (d?.kind === 'effect') { const id = (e.target as HTMLElement).closest('[data-id]')?.getAttribute('data-id') ?? null, f = id && ops.find(project, id); if (f && ops.hasPicture(f.kind)) { show({ cutHot: id, dropAt: null }); return } }
    const { t, len, hit } = target(e), main = hit.lane === 'main'
    show({ cutHot: null, dropAt: { x: t * pps, y: hit.y, h: hit.h, w: files && !d ? 120 : len * pps, label: main ? 'Insert here' : '' }, lane: hit.h === 0 ? { y: hit.y } : null, line: main ? t : null })
  }
  const nearCut = (t: number) => { const l = project.clips; return l.length ? l.slice(l.length > 1 ? 1 : 0).reduce((a, b) => (Math.abs(b.start - t) < Math.abs(a.start - t) ? b : a)) : null }
  const dropped = (e: React.DragEvent) => {
    const d = drag.now
    e.preventDefault(); e.stopPropagation(); setUi(NONE)
    const { t, hit } = target(e), at: act.Place = { how: 'at', t, lane: hit.lane ?? 'main', newLane: hit.open }
    if (!d) {
      const files = [...e.dataTransfer.files]
      if (files.length) importFiles(files).then((list) => act.addToTimeline(list.map((m) => ({ m })), at))
      return
    }
    drag.now = null
    if (d.kind === 'media') act.addToTimeline(d.items, at)
    else if (d.kind === 'title') act.addTitle(d.title, d.dur, { t, lane: laneNo(hit) })
    else if (d.kind === 'shape') act.addShape(d.shape, {}, { t, lane: laneNo(hit) })
    else if (d.kind === 'transition') { const c = nearCut(timeAt(e.clientX)); if (c) { act.setTransition([c.id], d.type); set({ cut: c.id, sel: [] }) } } else {
      const id = (e.target as HTMLElement).closest('[data-id]')?.getAttribute('data-id'), f = id && ops.find(project, id)
      if (f && ops.hasPicture(f.kind)) { edit('Effect', (p) => ops.patch(p, [id], (i) => ({ ...i, ...(d.effect.look ? { look: d.effect.look } : {}), ...(d.effect.fx ? { fx: [...(i.fx ?? []).filter((x: any) => x.type !== d.effect.fx?.[0].type), ...d.effect.fx] } : {}) })), { select: [id] }) } else act.addEffect(d.effect, { t, lane: laneNo(hit) })
    }
  }
  const laneNo = (h: { lane: string | null; open?: number }) => h.open ?? (h.lane?.[0] === 'v' ? Number(h.lane.slice(1)) : undefined)

  // -------------------------------------------------- menus

  const menu = useCallback((e: React.MouseEvent, kind: ops.Kind, id: string) => {
    const s = get()
    if (!s.sel.includes(id)) select(withGroup(s.project, [id]))
    showMenu(e, itemMenu(id, timeAt(e.clientX)))
  }, [])

  // -------------------------------------------------- drawing

  const a = (view.a - HEAD - PAD) / pps, b = (view.b - HEAD - PAD) / pps
  const inner = Math.max(width, HEAD + PAD + (dur + Math.max(4, 260 / pps)) * pps)
  const list: { kind: ops.Kind; item: ops.AnyItem; row: Row }[] = []
  for (const [kind, l] of ops.lists(project)) for (const item of l) { const [x, y] = ops.spanOf(kind, item); if (y >= a && x <= b) { const row = rowAt.get(ops.laneOf(kind, item)); if (row) list.push({ kind, item, row }) } }
  const selSet = useMemo(() => new Set(sel), [sel]), main = rowAt.get('main') as Row
  const gaps: { from: number; to: number }[] = []
  let end = 0
  for (const c of project.clips) { if (c.start - end > 0.5 / fps) gaps.push({ from: end, to: c.start }); end = Math.max(end, endOf(c)) }
  const empty = !dur

  return (
    <div className={`tl tool-${tool}`} onDragOver={over} onDrop={dropped} onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node)) setUi(NONE) }}>
      <Bar pps={pps} />
      <div className="tl-scroll" ref={scroller} onScroll={measure} onPointerMove={hover} onPointerLeave={unhover}>
        <div className="tl-in" style={{ width: inner }}>
          <div className="tl-top">
            <div className="tl-corner" />
            <div className="ruler" onPointerDown={ruler} onContextMenu={(e) => showMenu(e, rulerMenu(timeAt(e.clientX)))}>
              <Ticks pps={pps} fps={project.fps} a={Math.max(0, a)} b={b} />
              {range.from !== null && range.to !== null && <div className="rng" style={{ left: PAD + range.from * pps, width: (range.to - range.from) * pps }} />}
              {(project.markers ?? []).filter((m) => m.time >= a && m.time <= b).map((m) => <Flagged key={m.id} m={m} pps={pps} pull={pull} />)}
              <div className="phead" ref={headEl} style={{ left: PAD }}><i /></div>
            </div>
          </div>
          <div className="tl-body" onPointerDown={background} onContextMenu={(e) => { if (e.target === e.currentTarget || (e.target as HTMLElement).classList.contains('lane')) showMenu(e, spaceMenu(timeAt(e.clientX))) }}>
            <div className="lanes" ref={lanesEl} style={{ height: total }}>
              {rows.map((r) => <div key={r.key} className={`lane ${r.side}`} style={{ top: r.y, height: r.h }}><LaneHead row={r} project={project} /></div>)}
              <div className="items" style={{ left: HEAD + PAD }}>
                {gaps.filter((g) => g.to >= a && g.from <= b).map((g) => <button type="button" key={`g${g.from}`} className={`gap ${gap !== null && gap > g.from && gap < g.to ? 'sel' : ''}`} style={{ left: g.from * pps, width: (g.to - g.from) * pps, top: main.y, height: main.h }} onPointerDown={(e) => { e.stopPropagation(); if (e.button === 0) set({ gap: (g.from + g.to) / 2, sel: [], cut: null }) }} onContextMenu={(e) => showMenu(e, [{ label: 'Close gap', run: () => edit('Close gap', (p) => ops.closeGap(p, (g.from + g.to) / 2, true)) }, { label: 'Close all gaps', run: () => edit('Close all gaps', (p) => gaps.slice().reverse().reduce((q, x) => ops.closeGap(q, (x.from + x.to) / 2, true), p)) }])} aria-label="Gap">{(g.to - g.from) * pps > 60 && 'Gap'}</button>)}
                {list.map(({ kind, item, row }) => <Item key={item.id} kind={kind} item={item} m={'mediaId' in item ? media[(item as Clip).mediaId] : undefined} row={row.key} y={row.y} h={row.h} pps={pps} va={view.a - HEAD - PAD} vb={view.b - HEAD - PAD} on={selSet.has(item.id)} hot={ui.cutHot === item.id && drag.now?.kind === 'effect'} label={titleOf(project, kind, item, media)} locked={!!project.tracks?.[row.key]?.locked} dim={!!(item as Clip).off || !!project.tracks?.[row.key]?.hidden && kind !== 'audio' || (kind === 'audio' && !!project.tracks?.[row.key]?.muted)} move={move} trim={trim} fade={fade} volume={volume} volumeKey={volumeKey} menu={menu} fps={project.fps} />)}
                {project.clips.map((c, i) => {
                  if (c.start < a - 5 || c.start > b + 5) return null
                  const w = transitionWindow(project.clips, i), prev = project.clips[i - 1], joined = prev && Math.abs(endOf(prev) - c.start) < 0.005, hot = ui.cutHot === c.id && drag.now?.kind === 'transition'
                  if (w) return <div key={`t${c.id}`} className={`trans ${cut === c.id ? 'sel' : ''}`} style={{ left: w.from * pps, width: Math.max(4, (w.to - w.from) * pps), top: main.y, height: main.h }} title={TRANSITIONS.find((t) => t.id === w.type)?.name} onPointerDown={(e) => { if (e.button) return; e.stopPropagation(); set({ cut: c.id, sel: [], gap: null }) }} onDoubleClick={() => set({ panel: 'transitions' })} onContextMenu={(e) => { set({ cut: c.id, sel: [] }); showMenu(e, [{ label: 'Remove transition', keys: '⌫', run: () => act.setTransition([c.id], null) }, { label: 'Use on every cut', run: () => act.transitionEverywhere(w.type, w.to - w.from) }]) }}>{(w.to - w.from) * pps > 18 && <><i onPointerDown={(e) => pullTransition(e, c, -1)} /><Blend size={13} /><i onPointerDown={(e) => pullTransition(e, c, 1)} /></>}</div>
                  if (!joined && !hot) return null
                  return <button type="button" key={`t${c.id}`} className={`cutspot ${hot ? 'hot' : ''}`} style={{ left: c.start * pps, top: main.y + main.h - 11 }} onPointerDown={(e) => e.stopPropagation()} onClick={() => { act.setTransition([c.id], prefs.transition); set({ cut: c.id, sel: [], panel: 'transitions' }) }} data-tip="Add a transition" aria-label="Add a transition"><Plus size={11} /></button>
                })}
                {ui.dropAt && <div className="dropghost" style={{ left: ui.dropAt.x, width: Math.max(4, ui.dropAt.w), top: ui.dropAt.h ? ui.dropAt.y : ui.dropAt.y - 14, height: ui.dropAt.h || 28 }}>{ui.dropAt.label}</div>}
                {ui.ghost && <div className="ghost" style={{ left: ui.ghost.left, top: ui.ghost.top, width: ui.ghost.width, height: ui.ghost.height }}>{ui.ghost.label}</div>}
                {ui.lane && <div className="lanehint" style={{ top: ui.lane.y, left: view.a, width: view.b - view.a }} />}
                {ui.box && <div className="selbox" style={{ left: ui.box.l, top: ui.box.t, width: ui.box.w, height: ui.box.h }} />}
              </div>
            </div>
            <div className="overlines" style={{ left: HEAD + PAD }}>
              {range.from !== null && range.to !== null && <div className="rngfill" style={{ left: range.from * pps, width: (range.to - range.from) * pps }} />}
              {ui.line !== null && <div className="snapline" style={{ left: ui.line * pps }} />}
              <div className="skim" ref={skimEl} />
              <div className={`pline ${source ? 'away' : ''}`} ref={headLine} />
            </div>
            {empty && <div className="tl-empty"><b>Your video starts here</b><span>Drop files on the timeline, or import them on the left.</span></div>}
          </div>
        </div>
      </div>
      {ui.tip && <div className="dragtip" style={{ left: ui.tip.x + 14, top: ui.tip.y - 34 }}>{ui.tip.text}</div>}
    </div>
  )
}

// ---------------------------------------------------------------- parts

const Item = memo(function Item({ kind, item, m, row, y, h, pps, va, vb, on, hot, label, locked, dim, move, trim, fade, volume, volumeKey, menu, fps }: {
  kind: ops.Kind; item: ops.AnyItem; m: MediaItem | undefined; row: string; y: number; h: number; pps: number; va: number; vb: number; on: boolean; hot: boolean; label: string; locked: boolean; dim: boolean; fps: number
  move: (e: React.PointerEvent, k: ops.Kind, id: string) => void; trim: (e: React.PointerEvent, k: ops.Kind, id: string, edge: 'start' | 'end') => void; fade: (e: React.PointerEvent, id: string, edge: 'fadeIn' | 'fadeOut') => void
  volume: (e: React.PointerEvent, id: string, h: number) => void; volumeKey: (e: React.PointerEvent, id: string, k: number, h: number) => void; menu: (e: React.MouseEvent, k: ops.Kind, id: string) => void
}) {
  const [s, e] = ops.spanOf(kind, item), w = Math.max(2, (e - s) * pps), left = s * pps, c = item as Clip, timed = ops.isTimed(kind), pic = ops.hasPicture(kind) && !!m && m.type !== 'audio'
  const sound = timed && !!m?.hasAudio, wave = sound ? (kind === 'audio' ? h : Math.round(h * (kind === 'clip' ? 0.34 : 0.3))) : 0
  const color = colorOf(kind, item), x0 = clamp(Math.floor((va - left) / 256) * 256, 0, w), x1 = clamp(Math.ceil((vb - left) / 256) * 256, 0, w)
  const canFade = timed || kind === 'effect', fi = (c.fadeIn ?? 0) * pps, fo = (c.fadeOut ?? 0) * pps, wh = kind === 'audio' ? h : wave, keys = c.keys?.volume
  const vy = (v: number) => clamp((1 - v / 2) * wh, 1, wh - 1)
  const tags = [c.speed && c.speed !== 1 ? `${speedOf(c)}×` : c.speedCurve ? 'Speed curve' : '', c.reverse ? '⇠' : ''].filter(Boolean)
  const marks = Object.values(c.keys ?? {}).flat().map((k) => k.t)
  return (
    <div className={`it k-${kind} ${on ? 'sel' : ''} ${locked ? 'locked' : ''} ${dim ? 'dim' : ''} ${hot ? 'hot' : ''}`} data-id={item.id} data-lane={row} style={{ left, top: y, width: w, height: h, '--c': color } as React.CSSProperties}
      onPointerDown={(q) => move(q, kind, item.id)} onContextMenu={(q) => menu(q, kind, item.id)}
      onDoubleClick={() => { if (kind === 'title') { live.player.seek(clamp(live.player.time, s, e - 0.01)); set({ editing: item.id }) } else if (kind === 'caption') { live.player.seek(s); set({ panel: 'captions' }) } }}>
      {timed && m && x1 > x0 && <Strip item={c} m={m} pps={pps} h={h} x0={x0} x1={x1} pic={pic} wave={wave} color={kind === 'audio' ? '#ffffff' : '#e8eef4'} />}
      {timed && !m && <span className="lost">File missing</span>}
      {canFade && fi > 1 && <svg className="fd" style={{ left: 0, width: fi, height: h }} viewBox="0 0 1 1" preserveAspectRatio="none"><path d="M0 0H1L0 1Z" /></svg>}
      {canFade && fo > 1 && <svg className="fd" style={{ right: 0, width: fo, height: h }} viewBox="0 0 1 1" preserveAspectRatio="none"><path d="M0 0H1V1Z" /></svg>}
      {w > 44 && <span className="it-l" style={{ maxWidth: Math.max(10, w - 10) }}>{kind === 'title' ? <Type size={11} /> : kind === 'shape' ? <Shapes size={11} /> : kind === 'effect' ? <Sparkles size={11} /> : kind === 'audio' ? <AudioLines size={11} /> : null}<b>{label}</b>{tags.map((t) => <em key={t}>{t}</em>)}{timed && c.muted && sound && <VolumeX size={11} />}{((c.fx?.length ?? 0) > 0 || c.look || c.grade) && kind !== 'effect' && <Sparkles size={10} />}</span>}
      {sound && !c.muted && !locked && w > 16 && (
        <svg className="vol" style={{ height: wh }} width={w} height={wh} onPointerDown={(q) => { if (get().tool === 'select' && q.button === 0) volume(q, item.id, wh) }}>
          {keys?.length ? <><polyline className="hit" points={`0,${vy(keys[0].v)} ${keys.map((k) => `${k.t * pps},${vy(k.v)}`).join(' ')} ${w},${vy(keys[keys.length - 1].v)}`} /><polyline points={`0,${vy(keys[0].v)} ${keys.map((k) => `${k.t * pps},${vy(k.v)}`).join(' ')} ${w},${vy(keys[keys.length - 1].v)}`} />{keys.map((k, i) => <circle key={i} cx={k.t * pps} cy={vy(k.v)} r={4} onPointerDown={(q) => volumeKey(q, item.id, i, wh)} />)}</> : <><line className="hit" x1={0} x2={w} y1={vy(c.volume)} y2={vy(c.volume)} /><line x1={0} x2={w} y1={vy(c.volume)} y2={vy(c.volume)} /></>}
        </svg>
      )}
      {on && marks.length > 0 && <div className="kf">{[...new Set(marks.map((t) => Math.round(t * fps)))].map((f) => <i key={f} style={{ left: (f / fps) * pps }} onPointerDown={(q) => { q.stopPropagation(); live.player.seek(s + f / fps) }} />)}</div>}
      {!locked && <><i className="h l" onPointerDown={(q) => trim(q, kind, item.id, 'start')} /><i className="h r" onPointerDown={(q) => trim(q, kind, item.id, 'end')} /></>}
      {canFade && !locked && w > 40 && <><i className="fh" style={{ left: clamp(fi, 6, w - 8) }} onPointerDown={(q) => { if (q.button === 0) fade(q, item.id, 'fadeIn') }} /><i className="fh" style={{ left: clamp(w - fo, 8, w - 6) }} onPointerDown={(q) => { if (q.button === 0) fade(q, item.id, 'fadeOut') }} /></>}
    </div>
  )
})

function LaneHead({ row, project }: { row: Row; project: Project }) {
  const m = project.tracks?.[row.key] ?? {}
  const flip = (k: 'muted' | 'hidden' | 'locked' | 'solo') => edit(`${k === 'locked' ? 'Lock' : k === 'hidden' ? 'Hide' : k === 'solo' ? 'Solo' : 'Mute'} track`, (p) => ({ ...p, tracks: { ...p.tracks, [row.key]: { ...p.tracks?.[row.key], [k]: !p.tracks?.[row.key]?.[k] || undefined } } }))
  const own = row.side === 'main' ? 'Main' : row.side === 'cap' ? 'Captions' : row.side === 'v' ? `Layer ${row.key.slice(1)}` : `Sound ${Number(row.key.slice(1)) + 1}`
  const [name, setName] = useState<string | null>(null)
  const audible = row.side === 'main' || row.side === 'a' || (project.overlays ?? []).some((o) => `v${o.track}` === row.key)
  return (
    <div className="lh" onPointerDown={(e) => e.stopPropagation()} onContextMenu={(e) => showMenu(e, [{ label: 'Rename', run: () => setName(m.name ?? own) }, { label: m.locked ? 'Unlock' : 'Lock', run: () => flip('locked') }, { label: 'Select everything on it', run: () => select(ops.lists(project).flatMap(([k, l]) => l.filter((i) => ops.laneOf(k, i) === row.key).map((i) => i.id))) }])}>
      {name === null ? <span onDoubleClick={() => setName(m.name ?? own)} title={m.name ?? own}>{m.name ?? own}</span> : <input autoFocus value={name} onChange={(e) => setName(e.target.value)} onFocus={(e) => e.target.select()} onKeyDown={(e) => { e.stopPropagation(); if (e.key === 'Enter') e.currentTarget.blur(); if (e.key === 'Escape') setName(null) }} onBlur={() => { const v = name.trim(); setName(null); if (v !== (m.name ?? own)) edit('Rename track', (p) => ({ ...p, tracks: { ...p.tracks, [row.key]: { ...p.tracks?.[row.key], name: v && v !== own ? v : undefined } } })) }} />}
      <div>
        {row.side !== 'a' && <button type="button" className={m.hidden ? 'on' : ''} onClick={() => flip('hidden')} data-tip={m.hidden ? 'Show' : 'Hide'} aria-label={m.hidden ? 'Show' : 'Hide'}>{m.hidden ? <EyeOff size={12} /> : <Eye size={12} />}</button>}
        {audible && <button type="button" className={m.muted ? 'on' : ''} onClick={() => flip('muted')} data-tip={m.muted ? 'Unmute' : 'Mute'} aria-label="Mute">{m.muted ? <VolumeX size={12} /> : <Volume2 size={12} />}</button>}
        {row.side === 'a' && <button type="button" className={m.solo ? 'on solo' : ''} onClick={() => flip('solo')} data-tip="Hear only this" aria-label="Solo"><Headphones size={12} /></button>}
        <button type="button" className={m.locked ? 'on' : ''} onClick={() => flip('locked')} data-tip={m.locked ? 'Unlock' : 'Lock'} aria-label="Lock">{m.locked ? <Lock size={12} /> : <LockOpen size={12} />}</button>
      </div>
    </div>
  )
}

function Flagged({ m, pps, pull }: { m: Marker; pps: number; pull: any }) {
  const beat = m.label === 'Beat'
  return <div className={`flag ${beat ? 'beat' : ''} ${m.chapter ? 'chapter' : ''}`} style={{ left: PAD + m.time * pps, '--c': m.color ?? '#ffb020' } as React.CSSProperties} title={beat ? undefined : m.label || (m.chapter ? 'Chapter' : 'Marker')}
    onPointerDown={(e) => { if (e.button) return; pull(e, 'Move marker', (dx: number) => (p: Project) => ({ ...p, markers: p.markers?.map((x) => (x.id === m.id ? { ...x, time: Math.max(0, ops.quant(p, m.time + dx / pps)) } : x)) }), { click: () => { live.player.seek(m.time); if (!beat) set({ panel: 'markers' }) } }) }}
    onContextMenu={(e) => showMenu(e, [{ label: 'Go to marker', run: () => live.player.seek(m.time) }, { label: m.chapter ? 'Not a chapter' : 'Make it a chapter', run: () => edit('Marker', (p) => ({ ...p, markers: p.markers?.map((x) => (x.id === m.id ? { ...x, chapter: !m.chapter || undefined } : x)) })) }, '-', { label: 'Delete', danger: true, run: () => edit('Remove marker', (p) => ({ ...p, markers: p.markers?.filter((x) => x.id !== m.id) })) }, beat && { label: 'Delete all beats', danger: true, run: () => edit('Remove beats', (p) => ({ ...p, markers: p.markers?.filter((x) => x.label !== 'Beat') })) }])}><i />{!beat && m.label && <span>{m.label}</span>}</div>
}

const Ticks = memo(function Ticks({ pps, fps, a, b }: { pps: number; fps: number; a: number; b: number }) {
  const f = exactFps(fps), r = Math.round(f)
  const steps = [1 / f, 2 / f, 5 / f, 10 / f, 0.5, 1, 2, 5, 10, 15, 30, 60, 120, 300, 600, 1800, 3600]
  const big = steps.find((s) => s * pps >= 84) ?? 3600, i = steps.indexOf(big), small = big >= 1 ? (big === 1 ? 0.5 : big <= 5 ? 1 : big / 5) : steps[Math.max(0, i - 1)]
  const label = (t: number) => { const n = Math.round(t * f), sec = Math.floor(n / f + 1e-6), h = Math.floor(sec / 3600), m = Math.floor(sec / 60) % 60, s = sec % 60, p = (x: number) => String(x).padStart(2, '0'), base = h ? `${h}:${p(m)}:${p(s)}` : `${m}:${p(s)}`; return big < 1 && n % r ? `${n % r}f` : base }
  const out = []
  for (let k = Math.floor(a / big); k * big <= b; k++) out.push(<span key={`b${k}`} className="tk" style={{ left: PAD + k * big * pps }}>{label(k * big)}</span>)
  if (small * pps >= 5) for (let k = Math.floor(a / small); k * small <= b; k++) out.push(<i key={`s${k}`} style={{ left: PAD + k * small * pps }} />)
  return <div className="ticks">{out}</div>
})

function Bar({ pps }: { pps: number }) {
  const tool = useStore((s) => s.tool), prefs = useStore((s) => s.prefs), some = useStore((s) => s.sel.length > 0 || s.cut !== null || s.gap !== null)
  return (
    <div className="tl-bar">
      <div className="grp">
        <Btn kind="icon" title="Select" keys="A" on={tool === 'select'} onClick={() => set({ tool: 'select' })}><MousePointer2 size={15} /></Btn>
        <Btn kind="icon" title="Blade: click a clip to cut it" keys="B" on={tool === 'blade'} onClick={() => set({ tool: 'blade' })}><Slice size={15} /></Btn>
        <Btn kind="icon" title="Trim: drag a cut to move it, drag a clip to slip it" keys="T" on={tool === 'trim'} onClick={() => set({ tool: 'trim' })}><SeparatorVertical size={15} /></Btn>
      </div>
      <div className="grp">
        <Btn kind="ghost" title="Split at the playhead" keys="S" onClick={() => act.splitHere()}><Scissors size={15} />Split</Btn>
        <Btn kind="icon" title="Delete" keys="⌫" disabled={!some} onClick={() => act.removeSelected()}><Trash2 size={15} /></Btn>
        <Btn kind="icon" title="Freeze the picture at the playhead" keys="⇧F" onClick={() => act.freeze()}><Snowflake size={15} /></Btn>
        <Btn kind="icon" title="Marker" keys="M" onClick={() => act.addMarker()}><Flag size={15} /></Btn>
        <Btn kind="icon" title="Record your voice" keys="R" onClick={() => set({ dialog: 'record' })}><Mic size={15} /></Btn>
      </div>
      <div className="sp" />
      <div className="grp">
        <Btn kind="icon" title={prefs.magnetic ? 'The main track closes gaps by itself' : 'The main track leaves gaps'} keys="G" on={prefs.magnetic} onClick={() => { setPref('magnetic', !prefs.magnetic); toast(prefs.magnetic ? 'Clips on the main track now stay where you put them.' : 'The main track now closes gaps by itself.') }}><Magnet size={15} /></Btn>
        <Btn kind="icon" title={prefs.linked ? 'Text and sound move along with the clips below them' : 'Text and sound stay where they are'} keys="⇧L" on={prefs.linked} onClick={() => setPref('linked', !prefs.linked)}>{prefs.linked ? <Link2 size={15} /> : <Unlink2 size={15} />}</Btn>
        <Btn kind="icon" title="Snap to edges" keys="N" on={prefs.snapping} onClick={() => setPref('snapping', !prefs.snapping)}><FoldHorizontal size={15} /></Btn>
        <Btn kind="icon" title="Show the picture under the mouse" keys="⇧S" on={prefs.skimming} onClick={() => { setPref('skimming', !prefs.skimming); live.player.peek(null) }}><ScanLine size={15} /></Btn>
      </div>
      <div className="grp zoomer">
        <input type="range" min={0} max={1} step={0.001} value={toSlider(pps)} onChange={(e) => zoom.set(fromSlider(Number(e.target.value)))} aria-label="Zoom" onKeyDown={(e) => e.stopPropagation()} />
        <Btn kind="icon" title="Show the whole video" keys="⇧Z" onClick={() => zoom.fit()}><Maximize2 size={14} /></Btn>
        <Drop title="Track height" items={() => [0.75, 1, 1.4, 1.9].map((v, i) => ({ label: ['Low tracks', 'Normal tracks', 'High tracks', 'Very high tracks'][i], checked: prefs.lanes === v, run: () => setPref('lanes', v) }))}><Image size={14} /></Drop>
      </div>
    </div>
  )
}

// ---------------------------------------------------------------- menus

const TAGS = ['#5b84a8', '#c0483a', '#c9932f', '#6d9a4e', '#2f9c8c', '#7f73b8', '#b0608f', '#77736c'], TAG_NAMES = ['Blue', 'Red', 'Amber', 'Green', 'Teal', 'Violet', 'Pink', 'Grey']
export function itemMenu(id: string, t: number): MenuItem[] {
  const s = get(), f = ops.find(s.project, id)
  if (!f) return []
  const c = f.item as Clip, m = s.media[c.mediaId], timed = ops.isTimed(f.kind), many = s.sel.length > 1, video = m?.type === 'video'
  return [
    { label: 'Split here', keys: 'S', run: () => act.splitItem(id, t), off: many },
    { label: 'Cut', keys: '⌘X', run: act.cut }, { label: 'Copy', keys: '⌘C', run: act.copy }, { label: 'Paste look and sound', keys: '⌥⌘V', run: act.pasteStyle },
    { label: 'Duplicate', keys: '⌘D', run: act.duplicate },
    '-',
    timed && { label: 'Speed', sub: [0.25, 0.5, 1, 1.5, 2, 4, 8].map((v) => ({ label: `${v}×`, checked: speedOf(c) === v && !c.speedCurve, run: () => edit('Speed', (p) => s.sel.reduce((q, x) => ops.retime(q, x, { speed: v === 1 ? undefined : v, speedCurve: undefined }, act.opts()), p)) })) },
    timed && f.kind !== 'audio' && video && { label: 'Freeze frame', run: () => act.freeze(), keys: '⇧F' },
    f.kind !== 'audio' && timed && m?.hasAudio && { label: 'Detach sound', keys: '⇧D', run: act.detach },
    timed && m?.hasAudio && { label: 'Match loudness', run: () => act.matchLoudness() },
    timed && m?.hasAudio && { label: 'Remove pauses…', run: () => set({ panel: 'sound' }) },
    timed && m?.hasAudio && { label: 'Mark beats', run: act.markBeats },
    timed && f.kind !== 'audio' && video && { label: 'Split at its cuts', run: act.findScenes },
    f.kind === 'title' && { label: 'Edit text', run: () => { live.player.seek(clamp(live.player.time, c.start, (f.item as Title).end - 0.01)); set({ editing: id }) } },
    timed && m && { label: 'Show in library', run: () => { set({ panel: 'media' }); act.openSource(m.id) } },
    '-',
    { label: many ? 'Group' : 'Take out of group', keys: '⌘G', run: act.group, off: !many },
    { label: 'Colour', sub: [{ label: 'Standard', checked: !c.color, run: () => act.setAll('Colour', ({ color, ...i }) => { void color; return i }) }, ...TAGS.map((v, i) => ({ label: TAG_NAMES[i], checked: c.color === v, run: () => act.setAll('Colour', (x) => ({ ...x, color: v })) }))].filter(() => timed), off: !timed },
    { label: c.off ? 'Enable' : 'Disable', keys: 'V', run: act.toggleOff },
    '-',
    f.kind === 'clip' && s.prefs.magnetic ? { label: 'Delete and leave a gap', keys: '⇧⌫', run: () => act.removeSelected(false) } : null,
    { label: 'Delete', keys: '⌫', danger: true, run: () => act.removeSelected() },
  ]
}
const spaceMenu = (t: number): MenuItem[] => [
  { label: 'Paste', keys: '⌘V', run: act.paste }, { label: 'Add text here', run: () => { act.addTitle({}, 3, { t }) } }, { label: 'Add effect layer here', run: () => { act.addEffect({ grade: {} }, { t }) } }, '-',
  { label: 'Split everything here', keys: '⇧⌘B', run: () => { live.player.seek(t); act.splitHere(true) } }, { label: 'Select all', keys: '⌘A', run: act.selectAll }, { label: 'Select everything to the right', run: () => { live.player.seek(t); act.selectFrom(1) } },
]
const rulerMenu = (t: number): MenuItem[] => {
  const { range } = get(), has = range.from !== null && range.to !== null
  return [{ label: 'Marker here', keys: 'M', run: () => act.addMarker(ops.quant(get().project, t)) }, { label: 'Chapter here', run: () => act.addMarker(ops.quant(get().project, t), { label: 'Chapter', chapter: true }) }, '-', { label: 'Range starts here', keys: 'I', run: () => { live.player.seek(t); act.setRange('from') } }, { label: 'Range ends here', keys: 'O', run: () => { live.player.seek(t); act.setRange('to') } }, { label: 'Clear range', off: !has, run: () => act.setRange('clear') }, '-', { label: 'Delete range and close the gap', off: !has, run: () => act.deleteRange(true) }, { label: 'Delete range and leave a gap', off: !has, run: () => act.deleteRange(false) }]
}
export type { Overlay }
