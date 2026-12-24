import { Camera, ChevronFirst, ChevronLast, Crop, Frame, Gauge, LogIn, LogOut, Maximize, Pause, Play, Repeat, StepBack, StepForward, Volume1, Volume2, VolumeX, X } from 'lucide-react'
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { fittedSize, placementAt } from '../../../shared/compose.ts'
import { fontFace } from '../../../shared/fonts.ts'
import { UNITS } from '../../../shared/text.ts'
import { clamp, endOf, exactFps, projectDuration, timecode } from '../../../shared/time.ts'
import type { Clip, MediaItem, Project, Shape, Title, Visual } from '../../../shared/types.ts'
import * as ops from '../model/ops.ts'
import * as act from '../state/actions.ts'
import { ensureSaved } from '../state/session.ts'
import { edit, gesture, get, live, select, set, setPref, toast, useStore, withGroup } from '../state/store.ts'
import { Btn, Drop, showMenu } from './controls.tsx'
import { dragProps } from './dnd.ts'
import { Empty } from './Empty.tsx'
import { itemMenu } from './Timeline.tsx'

interface Box { x: number; y: number; w: number; h: number; rot: number }        // centre and size in picture pixels, degrees

/** Where an item is on the picture at time t. */
export function boxOf(p: Project, kind: ops.Kind, i: ops.AnyItem, media: Record<string, MediaItem>, t: number, W: number, H: number): Box | null {
  const pl = placementAt(i as any, t - i.start)
  if (kind === 'clip' || kind === 'overlay') {
    const m = media[(i as Clip).mediaId]
    if (!m?.width || !m.height) return null
    const [w, h] = fittedSize(i as Visual, m.width, m.height, W, H)
    return { x: pl.x * W, y: pl.y * H, w: w * pl.scale, h: h * pl.scale, rot: pl.rotation }
  }
  if (kind === 'title') {
    const c = live.player.composer
    if (!c) return null
    const l = c.titleLayout(i as Title, W, H, t - i.start), k = (H / UNITS) * pl.scale, a = (pl.rotation * Math.PI) / 180, ox = ((l.x0 + l.x1) / 2) * k, oy = ((l.y0 + l.y1) / 2) * k
    return { x: pl.x * W + ox * Math.cos(a) - oy * Math.sin(a), y: pl.y * H + ox * Math.sin(a) + oy * Math.cos(a), w: (l.x1 - l.x0) * k, h: (l.y1 - l.y0) * k, rot: pl.rotation }
  }
  if (kind === 'shape') return { x: pl.x * W, y: pl.y * H, w: (i as Shape).w * W * pl.scale, h: Math.max((i as Shape).h * H, 4) * pl.scale, rot: pl.rotation }
  void p
  return null
}
const inside = (b: Box, x: number, y: number, pad = 0) => { const a = (-b.rot * Math.PI) / 180, dx = x - b.x, dy = y - b.y, u = dx * Math.cos(a) - dy * Math.sin(a), v = dx * Math.sin(a) + dy * Math.cos(a); return Math.abs(u) <= b.w / 2 + pad && Math.abs(v) <= b.h / 2 + pad }

/** Sets a property at time t: into its keyframes if it has any, otherwise directly. */
export function setProp(i: any, prop: string, v: number, t: number, fps: number): any {
  return i.keys?.[prop]?.length ? { ...i, keys: ops.setKey(i, prop, Math.max(0, t - i.start), v, fps) } : { ...i, [prop]: v }
}

export function Viewer() {
  const stage = useRef<HTMLDivElement>(null), canvas = useRef<HTMLCanvasElement>(null), [room, setRoom] = useState({ w: 640, h: 360 })
  const project = useStore((s) => s.project), source = useStore((s) => s.source), media = useStore((s) => s.media), guides = useStore((s) => s.prefs.guides), ready = useStore((s) => s.ready)
  const [zoom, setZoom] = useState(1)
  const src = source ? media[source.id] : null, pw = src ? src.width ?? 1920 : project.width, ph = src ? src.height ?? 1080 : project.height
  useLayoutEffect(() => {
    const el = stage.current as HTMLDivElement, ro = new ResizeObserver(() => setRoom({ w: el.clientWidth, h: el.clientHeight }))
    ro.observe(el); setRoom({ w: el.clientWidth, h: el.clientHeight })
    return () => ro.disconnect()
  }, [])
  const k = Math.min((room.w - 24) / pw, (room.h - 20) / ph) * zoom, w = Math.max(16, Math.round(pw * k)), h = Math.max(16, Math.round(ph * k))
  useEffect(() => { live.player?.attach(canvas.current) }, [ready])
  useEffect(() => { live.player?.resize(w * devicePixelRatio, h * devicePixelRatio) }, [w, h, ready])
  const nothing = !source && projectDuration(project) === 0
  return (
    <div className="viewer">
      {src && <div className="srcbar"><span>{src.name}</span><Btn kind="icon" small title="Back to the video" keys="Esc" onClick={() => act.openSource(null)}><X size={14} /></Btn></div>}
      <div className="stage" ref={stage} onPointerDown={(e) => { if (e.target === e.currentTarget) { select([]); set({ editing: null, cropping: null }) } }} onWheel={(e) => { if (e.ctrlKey || e.metaKey) setZoom((z) => clamp(z * Math.exp(-e.deltaY * 0.01), 0.25, 6)) }}>
        <div className={`pic ${nothing ? 'none' : ''}`} style={{ width: w, height: h }}>
          <canvas ref={canvas} />
          {src?.type === 'audio' && <div className="srcsound">Sound only</div>}
          {!source && !nothing && <Handles W={w} H={h} />}
          {!source && guides !== 'none' && <Guides kind={guides} />}
        </div>
        {nothing && ready && <Empty />}
      </div>
      <Transport zoom={zoom} setZoom={setZoom} />
    </div>
  )
}

function Guides({ kind }: { kind: 'thirds' | 'safe' | 'vertical' | 'none' }) {
  return <div className={`guides ${kind}`}>{kind === 'thirds' && <><i style={{ left: '33.33%' }} className="v" /><i style={{ left: '66.66%' }} className="v" /><i style={{ top: '33.33%' }} className="h" /><i style={{ top: '66.66%' }} className="h" /></>}{kind === 'safe' && <><b style={{ inset: '5%' }} /><b style={{ inset: '10%' }} /></>}{kind === 'vertical' && <><b className="top" /><b className="side" /><b className="bot" /></>}</div>
}

function useTick(f: (t: number) => void) { const r = useRef(f); r.current = f; useEffect(() => live.player?.onTime((t) => r.current(t)), []) }
/** Renders again when the playhead moves (while playing only a few times a second). */
export function useTime(fast = false): number {
  const [t, setT] = useState(live.player?.time ?? 0), last = useRef(0)
  useTick((x) => { const n = performance.now(); if (live.player.playing && !fast && n - last.current < 180) return; last.current = n; setT(x) })
  useEffect(() => live.player?.onState(() => setT(live.player.time)), [])
  return t
}

// ---------------------------------------------------------------- handles on the picture

const CORNERS = [[-1, -1], [1, -1], [1, 1], [-1, 1]] as const, SIDES = [[0, -1], [1, 0], [0, 1], [-1, 0]] as const
function Handles({ W, H }: { W: number; H: number }) {
  const project = useStore((s) => s.project), sel = useStore((s) => s.sel), media = useStore((s) => s.media), editing = useStore((s) => s.editing), cropping = useStore((s) => s.cropping), playing = useStore((s) => s.playing)
  const t = useTime(true), layer = useRef<HTMLDivElement>(null), [lines, setLines] = useState<{ v: number[]; h: number[] }>({ v: [], h: [] }), [hover, setHover] = useState<string | null>(null), [note, setNote] = useState('')
  const [, fonts] = useState(0)
  useEffect(() => live.player.onState(() => fonts((x) => x + 1)), [])
  const fps = exactFps(project.fps)

  /** Items at the playhead with a place on the picture, topmost first. */
  const seen = useCallback((p: Project): ops.Found[] => {
    const out: { f: ops.Found; z: number }[] = []
    for (const [kind, l] of ops.lists(p)) if (kind === 'clip' || kind === 'overlay' || kind === 'title' || kind === 'shape') for (const item of l) {
      const [a, b] = ops.spanOf(kind, item), lane = ops.laneOf(kind, item)
      if (t >= a - 1e-4 && t < b - 1e-4 && !(item as Clip).off && !p.tracks?.[lane]?.hidden) out.push({ f: { kind, item }, z: kind === 'clip' ? 0 : Number(lane.slice(1)) })
    }
    return out.sort((a, b) => b.z - a.z).map((x) => x.f)
  }, [t])
  const at = (e: { clientX: number; clientY: number }): [number, number] => { const r = (layer.current as HTMLDivElement).getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top] }
  const pick = (e: { clientX: number; clientY: number }): ops.Found | null => {
    const [x, y] = at(e), p = get().project, list = seen(p), chosen = list.find((f) => get().sel.includes(f.item.id))
    const box = (f: ops.Found) => boxOf(p, f.kind, f.item, media, t, W, H)
    const hits = list.filter((f) => { const b = box(f); return b && inside(b, x, y, f.kind === 'title' || f.kind === 'shape' ? 4 : 0) })
    // The selected item keeps the mouse if it is under it, except if something smaller lies on top.
    if (chosen && hits.includes(chosen)) { const top = hits[0], a = box(top) as Box, b = box(chosen) as Box; return top !== chosen && a.w * a.h < b.w * b.h * 0.6 ? top : chosen }
    return hits[0] ?? null
  }

  const drag = (e: React.PointerEvent, label: string, step: (x: number, y: number, q: PointerEvent, p: Project) => Project, click?: () => void) => {
    e.preventDefault(); e.stopPropagation()
    const [x0, y0] = at(e)
    let g: ReturnType<typeof gesture> | null = null
    const mv = (q: PointerEvent) => { const [x, y] = at(q); if (!g) { if (Math.hypot(x - x0, y - y0) < 3) return; g = gesture() } g.update((p) => step(x, y, q, p)) }
    const done = (ok: boolean) => { window.removeEventListener('pointermove', mv); window.removeEventListener('pointerup', up); window.removeEventListener('keydown', key, true); setLines({ v: [], h: [] }); setNote(''); if (!g) { if (ok) click?.() } else if (ok) g.commit(label); else g.cancel() }
    const up = () => done(true), key = (k: KeyboardEvent) => { if (k.key === 'Escape') { k.stopPropagation(); done(false) } }
    window.addEventListener('pointermove', mv); window.addEventListener('pointerup', up); window.addEventListener('keydown', key, true)
  }

  const down = (e: React.PointerEvent) => {
    if (e.button !== 0) return
    ;(document.activeElement as HTMLElement | null)?.blur?.()
    if (editing) { set({ editing: null }); return }
    if (playing) live.player.pause()
    const f = pick(e)
    if (!f) { select([]); return }
    const add = e.shiftKey || e.metaKey, had = get().sel.includes(f.item.id)
    if (!had) select(add ? [...get().sel, f.item.id] : withGroup(get().project, [f.item.id]))
    const p0 = get().project
    const ids = act.free(p0, get().sel.length ? get().sel : [f.item.id]).filter((id) => { const x = ops.find(p0, id); return x && (x.kind === 'title' || x.kind === 'shape' || ops.hasPicture(x.kind)) })
    if (!ids.includes(f.item.id)) { e.preventDefault(); return }
    const [x0, y0] = at(e), b = boxOf(p0, f.kind, f.item, media, t, W, H) as Box
    drag(e, 'Move on the picture', (x, y, q, p) => {
      let dx = x - x0, dy = y - y0
      if (q.shiftKey) { if (Math.abs(dx) > Math.abs(dy)) dy = 0; else dx = 0 }
      const v: number[] = [], h: number[] = []
      if (!q.metaKey && b.rot % 90 === 0) {
        const turned = Math.abs(b.rot % 180) === 90, bw = turned ? b.h : b.w, bh = turned ? b.w : b.h
        const sx = near([b.x + dx, b.x + dx - bw / 2, b.x + dx + bw / 2], [W / 2, 0, W, W * 0.05, W * 0.95]), sy = near([b.y + dy, b.y + dy - bh / 2, b.y + dy + bh / 2], [H / 2, 0, H, H * 0.05, H * 0.95])
        if (sx) { dx += sx.d; v.push(sx.at) } if (sy) { dy += sy.d; h.push(sy.at) }
      }
      setLines({ v, h })
      return ops.patch(p, ids, (i) => { const pl = placementAt(i, t - i.start); return setProp(setProp(i, 'x', round(pl.x + dx / W), t, fps), 'y', round(pl.y + dy / H), t, fps) })
    }, () => { if (add && had) select(get().sel.filter((x) => x !== f.item.id)) })
  }
  const near = (a: number[], b: number[]) => { let best: { d: number; at: number } | null = null; for (const x of a) for (const y of b) if (Math.abs(y - x) < 6 && (!best || Math.abs(y - x) < Math.abs(best.d))) best = { d: y - x, at: y }; return best }
  const round = (v: number) => Math.round(v * 1e4) / 1e4

  const one = sel.length === 1 ? ops.find(project, sel[0]) : null
  const vis = one && one.kind !== 'audio' && t >= ops.spanOf(one.kind, one.item)[0] - 1e-4 && t < ops.spanOf(one.kind, one.item)[1] - 1e-4 ? one : null
  const box = vis && live.player?.composer ? boxOf(project, vis.kind, vis.item, media, t, W, H) : null
  const many = sel.length > 1 ? seen(project).filter((f) => sel.includes(f.item.id)) : []
  const locked = vis && ops.isLocked(project, vis.kind, vis.item)

  const scale = (e: React.PointerEvent, sx: number, sy: number) => {
    if (!box || !vis) return
    const id = vis.item.id, pl = placementAt(vis.item as any, t - vis.item.start), a = (box.rot * Math.PI) / 180, c0 = Math.hypot(...((): [number, number] => { const [x, y] = at(e); return [x - box.x, y - box.y] })())
    if (vis.kind === 'title' && sy === 0) {
      // The side handles of a text change where its lines break.
      const w0 = box.w / pl.scale / W
      drag(e, 'Text width', (x, y, _q, p) => { const u = Math.abs((x - box.x) * Math.cos(-a) - (y - box.y) * Math.sin(-a)); return ops.patch(p, [id], (i) => ({ ...i, width: clamp((u * 2) / pl.scale / W, 0.05, 1.5) || w0 })) })
      return
    }
    if (vis.kind === 'shape' && (sx === 0 || sy === 0 || e.altKey)) {
      const s0 = vis.item as Shape
      drag(e, 'Resize', (x, y, _q, p) => { const dx = x - box.x, dy = y - box.y, u = Math.abs(dx * Math.cos(-a) - dy * Math.sin(-a)), v = Math.abs(dx * Math.sin(-a) + dy * Math.cos(-a)); return ops.patch(p, [id], (i) => ({ ...i, w: sx ? clamp((u * 2) / pl.scale / W, 0.005, 4) : s0.w, h: sy ? clamp((v * 2) / pl.scale / H, 0.003, 4) : s0.h })) })
      return
    }
    drag(e, 'Resize', (x, y, _q, p) => {
      let k = Math.max(0.02, Math.hypot(x - box.x, y - box.y) / Math.max(1, c0))
      const full = pl.scale * k
      if (ops.hasPicture(vis.kind) && Math.abs(full - 1) < 0.02) k = 1 / pl.scale
      setNote(vis.kind === 'title' ? `${Math.round((vis.item as Title).size * k * 1000) / 10} %` : `${Math.round(pl.scale * k * 100)} %`)
      return ops.patch(p, [id], (i, kind) => (kind === 'title' && !i.keys?.scale ? { ...i, size: clamp(round((vis.item as Title).size * k), 0.005, 3) } : setProp(i, 'scale', clamp(round(pl.scale * k), 0.01, 20), t, fps)))
    })
  }
  const turn = (e: React.PointerEvent) => {
    if (!box || !vis) return
    const id = vis.item.id, r0 = placementAt(vis.item as any, t - vis.item.start).rotation
    const [x0, y0] = at(e), a0 = Math.atan2(y0 - box.y, x0 - box.x)
    drag(e, 'Rotate', (x, y, q, p) => {
      let r = r0 + ((Math.atan2(y - box.y, x - box.x) - a0) * 180) / Math.PI
      r = ((((r + 180) % 360) + 360) % 360) - 180
      const s = Math.round(r / 45) * 45
      if (q.shiftKey) r = Math.round(r / 15) * 15; else if (Math.abs(r - s) < 3) r = s
      setNote(`${Math.round(r)}°`)
      return ops.patch(p, [id], (i) => setProp(i, 'rotation', Math.round(r * 10) / 10, t, fps))
    })
  }
  const frameOf = (b: Box, cls: string, key?: string) => <div key={key} className={cls} style={{ left: b.x - b.w / 2, top: b.y - b.h / 2, width: b.w, height: b.h, transform: `rotate(${b.rot}deg)` }} />
  const hov = hover && !sel.includes(hover) ? ops.find(project, hover) : null, hb = hov && boxOf(project, hov.kind, hov.item, media, t, W, H)

  if (cropping && vis && vis.item.id === cropping && ops.hasPicture(vis.kind)) return <CropBox clip={vis.item as Clip} m={media[(vis.item as Clip).mediaId]} W={W} H={H} t={t} />
  return (
    <div className="handles" ref={layer} onPointerDown={down} onPointerMove={(e) => { if (!e.buttons && !playing) setHover(pick(e)?.item.id ?? null) }} onPointerLeave={() => setHover(null)}
      onDoubleClick={(e) => { const f = pick(e); if (f?.kind === 'title') { select([f.item.id]); set({ editing: f.item.id }) } else if (f && ops.hasPicture(f.kind)) { select([f.item.id]); set({ cropping: f.item.id }) } }}
      onContextMenu={(e) => { const f = pick(e); if (f) { if (!sel.includes(f.item.id)) select([f.item.id]); showMenu(e, itemMenu(f.item.id, t)) } else e.preventDefault() }}>
      {!playing && hb && !editing && frameOf(hb, 'hovbox')}
      {!playing && many.map((f) => { const b = boxOf(project, f.kind, f.item, media, t, W, H); return b && frameOf(b, 'hbox many', f.item.id) })}
      {!playing && box && !editing && (
        <div className={`hbox ${locked ? 'locked' : ''}`} style={{ left: box.x - box.w / 2, top: box.y - box.h / 2, width: box.w, height: box.h, transform: `rotate(${box.rot}deg)` }}>
          {!locked && vis && <>
            {CORNERS.map(([x, y]) => <i key={`${x}${y}`} className="hd" style={{ left: `${(x + 1) * 50}%`, top: `${(y + 1) * 50}%`, cursor: x * y > 0 ? 'nwse-resize' : 'nesw-resize' }} onPointerDown={(e) => scale(e, x, y)} />)}
            {(vis.kind === 'shape' || vis.kind === 'title') && SIDES.filter(([x]) => vis.kind === 'shape' || x).map(([x, y]) => <i key={`s${x}${y}`} className={`hd side ${x ? 'v' : 'h'}`} style={{ left: `${(x + 1) * 50}%`, top: `${(y + 1) * 50}%`, cursor: x ? 'ew-resize' : 'ns-resize' }} onPointerDown={(e) => scale(e, x, y)} />)}
            <i className="rot" onPointerDown={turn} title="Rotate" />
          </>}
        </div>
      )}
      {editing && vis?.kind === 'title' && <TextEdit key={editing} title={vis.item as Title} W={W} H={H} t={t} />}
      {lines.v.map((x) => <i key={`v${x}`} className="gl v" style={{ left: x }} />)}{lines.h.map((y) => <i key={`h${y}`} className="gl h" style={{ top: y }} />)}
      {note && box && <span className="hnote" style={{ left: clamp(box.x, 40, W - 40), top: clamp(box.y + box.h / 2 + 14, 10, H - 24) }}>{note}</span>}
    </div>
  )
}

/** Typing straight onto the picture. */
function TextEdit({ title, W, H, t }: { title: Title; W: number; H: number; t: number }) {
  const ref = useRef<HTMLDivElement>(null), start = useRef(get().project), id = title.id
  const pl = placementAt(title, t - title.start), u = H / UNITS, px = title.size * UNITS * u * pl.scale, lh = title.lineHeight ?? 1.2
  useLayoutEffect(() => {
    const el = ref.current as HTMLDivElement
    el.textContent = title.text
    el.focus()
    const r = document.createRange(); r.selectNodeContents(el); const s = getSelection(); s?.removeAllRanges(); s?.addRange(r)
    // Everything typed here is one step in the history.
    return () => {
      const now = get().project, before = start.current, a = ops.find(before, id)?.item as Title | undefined, b = ops.find(now, id)?.item as Title | undefined
      if (b && !b.text.trim()) { set({ project: ops.drop(now, [id]), sel: [] }) }
      if (a && b && a.text !== b.text) set({ past: [...get().past, { project: before, sel: [id], label: 'Edit text', at: Date.now() }], future: [] })
    }
  }, [])
  const type = () => { const text = (ref.current as HTMLDivElement).innerText.replace(/\n$/, '').replace(/\u00a0/g, ' '); set({ project: ops.patch(get().project, [id], (i) => ({ ...i, text: text || ' ' })) }) }
  return <div ref={ref} className="textedit" contentEditable="plaintext-only" suppressContentEditableWarning spellCheck={false} role="textbox" aria-label="Text" onInput={type} onPointerDown={(e) => e.stopPropagation()} onDoubleClick={(e) => e.stopPropagation()} onKeyDown={(e) => { e.stopPropagation(); if (e.key === 'Escape' || (e.key === 'Enter' && (e.metaKey || e.ctrlKey))) { e.preventDefault(); set({ editing: null }) } }} onBlur={() => { if (get().editing === id) set({ editing: null }) }}
    style={{ left: pl.x * W, top: pl.y * H, maxWidth: (title.width ?? 0.94) * W * pl.scale + 2, transform: `translate(-50%, -50%) rotate(${pl.rotation}deg) translateY(${px * 0.02}px)`, fontFamily: `"${fontFace(title.font, title.weight)}", "Apple Color Emoji", "Helvetica Neue", sans-serif`, fontSize: px, lineHeight: lh, letterSpacing: `${title.letterSpacing ?? 0}em`, color: title.color, textAlign: title.align ?? 'center', textTransform: title.upper ? 'uppercase' : 'none', fontStyle: title.italic ? 'italic' : 'normal', WebkitTextStroke: title.strokeWidth ? `${title.strokeWidth * px}px ${title.strokeColor ?? '#000'}` : undefined, paintOrder: 'stroke fill', background: title.bgColor && (title.bgOpacity ?? 1) > 0 ? title.bgColor : undefined }} />
}

function CropBox({ clip, m, W, H, t }: { clip: Clip; m: MediaItem; W: number; H: number; t: number }) {
  const c = clip.crop ?? { l: 0, t: 0, r: 0, b: 0 }, pl = placementAt(clip, t - clip.start), [w0, h0] = fittedSize({ ...clip, crop: undefined }, m.width as number, m.height as number, W, H), w = w0 * pl.scale, h = h0 * pl.scale
  const pull = (e: React.PointerEvent, sx: number, sy: number) => {
    e.preventDefault(); e.stopPropagation()
    const x0 = e.clientX, y0 = e.clientY, g = gesture(), a = (-pl.rotation * Math.PI) / 180
    const mv = (q: PointerEvent) => {
      const ex = q.clientX - x0, ey = q.clientY - y0, dx = (ex * Math.cos(a) - ey * Math.sin(a)) / w, dy = (ex * Math.sin(a) + ey * Math.cos(a)) / h, n = { ...c }
      if (!sx && !sy) { const x = clamp(dx, -c.l, c.r), y = clamp(dy, -c.t, c.b); n.l += x; n.r -= x; n.t += y; n.b -= y }
      if (sx < 0) n.l = clamp(c.l + dx, 0, 0.95 - c.r); if (sx > 0) n.r = clamp(c.r - dx, 0, 0.95 - c.l)
      if (sy < 0) n.t = clamp(c.t + dy, 0, 0.95 - c.b); if (sy > 0) n.b = clamp(c.b - dy, 0, 0.95 - c.t)
      g.update((p) => ops.patch(p, [clip.id], (i) => ({ ...i, crop: n })))
    }
    const up = () => { window.removeEventListener('pointermove', mv); window.removeEventListener('pointerup', up); g.commit('Crop') }
    window.addEventListener('pointermove', mv); window.addEventListener('pointerup', up)
  }
  /** The largest cut-out with this shape. */
  const ratio = (r: number | null) => edit('Crop', (p) => ops.patch(p, [clip.id], (i) => {
    if (!r) { const { crop, ...rest } = i; void crop; return rest }
    const mr = (m.width as number) / (m.height as number), f = mr > r ? { l: (1 - r / mr) / 2, r: (1 - r / mr) / 2, t: 0, b: 0 } : { l: 0, r: 0, t: (1 - mr / r) / 2, b: (1 - mr / r) / 2 }
    return { ...i, crop: f }
  }))
  return (
    <div className="handles crop" onDoubleClick={() => set({ cropping: null })}>
      <div className="cropper" style={{ left: pl.x * W - w / 2, top: pl.y * H - h / 2, width: w, height: h, transform: `rotate(${pl.rotation}deg)` }}>
        <div className="cropwin" style={{ left: `${c.l * 100}%`, top: `${c.t * 100}%`, right: `${c.r * 100}%`, bottom: `${c.b * 100}%` }} onPointerDown={(e) => pull(e, 0, 0)}>
          {[...CORNERS, ...SIDES].map(([x, y]) => <i key={`${x}${y}`} className={`hd ${x && y ? '' : 'side'} ${x && !y ? 'v' : !x ? 'h' : ''}`} style={{ left: `${(x + 1) * 50}%`, top: `${(y + 1) * 50}%`, cursor: x && y ? (x * y > 0 ? 'nwse-resize' : 'nesw-resize') : x ? 'ew-resize' : 'ns-resize' }} onPointerDown={(e) => pull(e, x, y)} />)}
          <u /><u /><u /><u />
        </div>
      </div>
      <div className="cropbar">{([['Free', null], ['16:9', 16 / 9], ['9:16', 9 / 16], ['1:1', 1], ['4:5', 0.8], ['4:3', 4 / 3]] as const).map(([l, r]) => <Btn key={l} small kind="line" onClick={() => ratio(r)}>{l === 'Free' ? 'Reset' : l}</Btn>)}<Btn small kind="main" onClick={() => set({ cropping: null })}>Done</Btn></div>
    </div>
  )
}

// ---------------------------------------------------------------- transport

function Transport({ zoom, setZoom }: { zoom: number; setZoom: (z: number) => void }) {
  const playing = useStore((s) => s.playing), buffering = useStore((s) => s.buffering), rate = useStore((s) => s.rate), loop = useStore((s) => s.loop), prefs = useStore((s) => s.prefs), project = useStore((s) => s.project), source = useStore((s) => s.source), media = useStore((s) => s.media)
  const src = source ? media[source.id] : null, fps = src ? src.fps ?? 30 : project.fps, dur = src ? src.duration ?? 5 : projectDuration(project)
  const tc = useRef<HTMLSpanElement>(null), fill = useRef<HTMLElement>(null), [typing, setTyping] = useState<string | null>(null)
  const draw = (t: number) => { if (tc.current) tc.current.textContent = timecode(t, fps); if (fill.current) fill.current.style.width = `${clamp(t / Math.max(0.01, dur), 0, 1) * 100}%` }
  useTick(draw)
  useLayoutEffect(() => { draw(live.player?.time ?? 0) })
  const go = () => { const s = (typing ?? '').trim(); setTyping(null); if (!s) return; const rel = /^[+-]/.test(s), parts = s.replace(/^[+-]/, '').split(/[:;.]/).map(Number); if (parts.some((x) => !Number.isFinite(x))) return; const f = exactFps(fps); while (parts.length < 4) parts.unshift(0); const [h, m, sec, fr] = parts.length === 4 && s.replace(/^[+-]/, '').split(/[:;.]/).length === 1 ? [0, 0, Math.floor(parts[3] / 100), parts[3] % 100] : parts, v = h * 3600 + m * 60 + sec + fr / f; live.player.seek(Math.max(0, rel ? live.player.time + (s[0] === '-' ? -v : v) : v)) }
  const scrub = (e: React.PointerEvent) => { const r = e.currentTarget.getBoundingClientRect(), f = (x: number) => live.player.seek(clamp((x - r.left) / r.width, 0, 1) * dur), mv = (q: PointerEvent) => f(q.clientX), up = () => { window.removeEventListener('pointermove', mv); window.removeEventListener('pointerup', up) }; f(e.clientX); window.addEventListener('pointermove', mv); window.addEventListener('pointerup', up) }
  const items = src && source ? [{ m: src, from: source.from, to: source.to }] : []
  return (
    <div className="transport">
      {src && source && (
        <div className="srctools">
          <div className="srctrack" onPointerDown={scrub}><b style={{ left: `${(source.from / Math.max(0.01, dur)) * 100}%`, right: `${100 - (source.to / Math.max(0.01, dur)) * 100}%` }} /><i ref={fill as any} /></div>
          <div className="srcbtns"><Btn small kind="line" onClick={() => act.setRange('from')} title="Start here" keys="I"><LogIn size={13} />In</Btn><Btn small kind="line" onClick={() => act.setRange('to')} title="End here" keys="O"><LogOut size={13} />Out</Btn><span className="mono">{timecode(source.to - source.from, fps)}</span><span className="sp" />
            <span className="grabme" {...dragProps(() => ({ kind: 'media', items }))}>Drag to timeline</span>
            <Btn small kind="line" title="Put it on a layer above, at the playhead" keys="Q" onClick={() => { act.openSource(null); act.addToTimeline(items, { how: 'overlay' }) }}>Overlay</Btn><Btn small kind="line" title="Split at the playhead and insert" keys="W" onClick={() => { act.openSource(null); act.insertAtPlayhead(items) }}>Insert</Btn><Btn small kind="main" title="Add at the end" keys="E" onClick={() => { act.addToTimeline(items, { how: 'append' }) }}>Add to end</Btn></div>
        </div>
      )}
      <div className="tp">
        <div className="tp-l">
          {typing === null ? <button type="button" className="tcode" onClick={() => { setTyping('') }} data-tip="Type a time to go there"><span ref={tc} className="mono" /></button> : <input autoFocus className="tcode mono" placeholder="00:00:00:00" value={typing} onChange={(e) => setTyping(e.target.value)} onBlur={go} onKeyDown={(e) => { e.stopPropagation(); if (e.key === 'Enter') e.currentTarget.blur(); if (e.key === 'Escape') setTyping(null) }} />}
          <span className="mono dim">{timecode(dur, fps)}</span>
        </div>
        <div className="tp-c">
          <span className="far"><Btn kind="icon" title="Previous cut" keys="↑" onClick={() => act.jump(-1)}><ChevronFirst size={17} /></Btn></span>
          <Btn kind="icon" title="One frame back" keys="←" onClick={() => live.player.step(-1)}><StepBack size={16} /></Btn>
          <button type="button" className={`play ${buffering ? 'wait' : ''}`} onClick={() => live.player.toggle()} aria-label={playing ? 'Pause' : 'Play'} data-tip={`${playing ? 'Pause' : 'Play'}\tSpace`}>{playing ? <Pause size={19} fill="currentColor" strokeWidth={0} /> : <Play size={19} fill="currentColor" strokeWidth={0} />}</button>
          <Btn kind="icon" title="One frame on" keys="→" onClick={() => live.player.step(1)}><StepForward size={16} /></Btn>
          <span className="far"><Btn kind="icon" title="Next cut" keys="↓" onClick={() => act.jump(1)}><ChevronLast size={17} /></Btn></span>
          {playing && rate !== 1 && <span className="rate">{rate}×</span>}
        </div>
        <div className="tp-r">
          <Meter />
          <Drop title="Volume" items={() => [{ label: prefs.muted ? 'Sound on' : 'Mute', run: () => setPref('muted', !prefs.muted) }, '-', ...[1, 0.75, 0.5, 0.25].map((v) => ({ label: `${v * 100} %`, checked: prefs.volume === v && !prefs.muted, run: () => { setPref('volume', v); setPref('muted', false) } })), '-', { label: 'Sound while moving the playhead', checked: prefs.scrubSound, run: () => setPref('scrubSound', !prefs.scrubSound) }]}>{prefs.muted ? <VolumeX size={16} /> : prefs.volume > 0.5 ? <Volume2 size={16} /> : <Volume1 size={16} />}</Drop>
          <Btn kind="icon" title="Play again and again" keys="⇧R" on={loop} onClick={() => set({ loop: !loop })}><Repeat size={15} /></Btn>
          {!src && <CropBtn />}
          <span className="extra">
          <Drop title="Guides" items={() => ([['none', 'No guides'], ['thirds', 'Rule of thirds'], ['safe', 'Safe areas'], ['vertical', 'Buttons of short video apps']] as const).map(([v, label]) => ({ label, checked: prefs.guides === v, run: () => setPref('guides', v) }))}><Frame size={15} /></Drop>
          {!src && <Btn kind="icon" title="Save this picture" onClick={snapshot}><Camera size={16} /></Btn>}
          <Drop title="Size" items={() => [{ label: 'Fit', checked: zoom === 1, run: () => setZoom(1) }, ...[1.5, 2, 4].map((z) => ({ label: `${z * 100} % of fit`, checked: zoom === z, run: () => setZoom(z) }))]}><Gauge size={15} /></Drop>
          </span>
          <Btn kind="icon" title="Full screen" keys="F" onClick={fullscreen}><Maximize size={15} /></Btn>
        </div>
      </div>
    </div>
  )
}
function CropBtn() {
  const id = useStore((s) => { const f = s.sel.length === 1 ? ops.find(s.project, s.sel[0]) : null; return f && ops.hasPicture(f.kind) ? f.item.id : null }), on = useStore((s) => s.cropping)
  const go = () => { if (!id) return; const f = ops.find(get().project, id) as ops.Found, [a] = ops.spanOf(f.kind, f.item), b = endOf(f.item as Clip); if (live.player.time < a || live.player.time >= b) live.player.seek(a); set({ cropping: on ? null : id }) }
  return <Btn kind="icon" title="Crop" keys="C" disabled={!id} on={!!on} onClick={go}><Crop size={15} /></Btn>
}
export function fullscreen() { if (document.fullscreenElement) document.exitFullscreen(); else document.querySelector('.viewer')?.requestFullscreen().catch(() => {}) }

/** A full size picture, made by the same renderer as the export. */
export async function snapshot() {
  if (!projectDuration(get().project)) return
  await act.working('Saving the picture…', async () => {
    const id = await ensureSaved(), t = Math.floor(live.player.time * live.player.fps + 0.01) / live.player.fps, r = await fetch(`/api/projects/${id}/frame?t=${t}`)
    if (!r.ok) throw new Error((await r.json()).error)
    const a = document.createElement('a')
    a.href = URL.createObjectURL(await r.blob()); a.download = `${get().project.name} ${timecode(t, get().project.fps).replaceAll(':', '-')}.png`; a.click()
    setTimeout(() => URL.revokeObjectURL(a.href), 5000)
    toast('The picture was saved to your downloads.', 'good')
  })
}

function Meter() {
  const ref = useRef<HTMLDivElement>(null), playing = useStore((s) => s.playing)
  useEffect(() => {
    let raf = 0, l = 0, r = 0, hold = 0, clip = 0
    const el = ref.current as HTMLDivElement, [a, b] = [...el.children] as HTMLElement[]
    const y = (v: number) => clamp((20 * Math.log10(Math.max(v, 1e-5)) + 48) / 48, 0, 1) * 100
    const tick = () => {
      const v = live.player.levels(); l = Math.max(v.l, l * 0.88); r = Math.max(v.r, r * 0.88); hold = Math.max(hold * 0.995, l, r)
      if (Math.max(v.l, v.r) > 0.965) clip = 60
      a.style.setProperty('--v', `${y(l)}%`); b.style.setProperty('--v', `${y(r)}%`); el.classList.toggle('clip', clip-- > 0)
      if (live.player.playing || l > 0.001) raf = requestAnimationFrame(tick); else { a.style.setProperty('--v', '0%'); b.style.setProperty('--v', '0%') }
    }
    tick()
    return () => cancelAnimationFrame(raf)
  }, [playing])
  return <div className="meter" ref={ref} title="Loudness"><i /><i /></div>
}
