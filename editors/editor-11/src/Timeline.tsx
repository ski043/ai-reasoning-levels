import { memo, useEffect, useLayoutEffect, useRef, useState } from 'react'
import {
  FoldHorizontal,
  AudioLines,
  BookmarkPlus,
  Clipboard,
  Copy,
  Eye,
  EyeOff,
  ImageIcon,
  Layers,
  Lock,
  LockOpen,
  Magnet,
  Maximize,
  Mic,
  Minus,
  MousePointer2,
  Music,
  Plus,
  Redo2,
  Scissors,
  Shapes,
  SquareSplitHorizontal,
  Trash2,
  Type,
  Undo2,
  Volume2,
  VolumeX,
  Video,
  ZoomIn,
  ZoomOut,
} from 'lucide-react'
import { clamp, duration, end } from '../shared/edit.js'
import {
  arrange,
  asset,
  clock,
  lanesList,
  move,
  order,
  replace,
  s,
  snap,
  trim,
  uid,
  useStudio,
  useTime,
  type Lane,
  type Item,
  type Media,
  type Project,
} from './model'

const peaks = new Map<string, Promise<number[]>>()
export const Wave = memo(function Wave({
  m,
  item,
  color = '#62d6bd',
  bar = 2,
}: {
  m: Media
  item?: Item
  color?: string
  bar?: number
}) {
  const canvas = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const el = canvas.current!
    let live = true
    if (!peaks.has(m.id))
      peaks.set(
        m.id,
        fetch(asset(m.id, 'peaks')).then((r) => r.json()),
      )
    const render = () =>
      peaks
        .get(m.id)!
        .then((arr) => {
          if (!live || !arr.length || !el.offsetWidth) return
          const w = (el.width = Math.min(15000, el.offsetWidth * 2)),
            h = (el.height = el.offsetHeight * 2)
          const ctx = el.getContext('2d')!
          ctx.fillStyle = color
          const start = ((item?.in || 0) / m.duration!) * arr.length
          const len = (((item?.out ?? m.duration!) - (item?.in || 0)) / m.duration!) * arr.length
          const step = Math.max(2, bar * 2)
          for (let x = 0; x < w; x += step) {
            const a = start + (x / w) * len,
              b = start + ((x + step) / w) * len
            let value = 0
            for (let i = Math.floor(a); i < Math.min(b, arr.length); i++) value = Math.max(value, arr[i])
            const gain = item
              ? (item.volume ?? 1) *
                Math.min(
                  1,
                  item.fadeIn ? (duration(item) * x) / w / item.fadeIn : 1,
                  item.fadeOut ? (duration(item) * (1 - x / w)) / item.fadeOut : 1,
                )
              : 1
            let size = Math.min(h, Math.max(2, Math.pow(value / 255, 0.72) * gain * h * 1.32))
            ctx.fillRect(x, (h - size) / 2, step - 1, size)
          }
        })
        .catch(() => peaks.delete(m.id))
    const observer = new ResizeObserver(render)
    observer.observe(el)
    return () => {
      live = false
      observer.disconnect()
    }
  }, [m, item, color, bar])
  return <canvas className="waveform" ref={canvas} />
})
const Filmstrip = memo(function Filmstrip({ m, i, width, h }: { m: Media; i: Item; width: number; h: number }) {
  const count = Math.min(140, Math.max(1, Math.ceil(width / ((h * 16) / 9))))
  return (
    <div className="filmstrip" style={{ backgroundImage: 'url(' + asset(m.id, 'poster') + ')' }}>
      {m.type === 'video' &&
        Array.from({ length: count }, (_, k) => {
          const pos = Math.min(
            23,
            Math.floor(((i.in! + ((i.out! - i.in!) * (k + 0.5)) / count) / m.duration!) * 24),
          )
          return (
            <div
              key={k}
              style={{
                backgroundImage: 'url(' + asset(m.id, 'strip') + ')',
                backgroundSize: '600% 400%',
                backgroundPosition: (pos % 6) * 20 + '% ' + (Math.floor(pos / 6) * 100) / 3 + '%',
              }}
            />
          )
        })}
    </div>
  )
})
const names: Record<Lane, string> = { clips: 'Video', titles: 'Text', overlays: 'Overlay', audio: 'Audio' }
const icons = { clips: Video, titles: Type, overlays: Layers, audio: Music }
function LaneLabel({ lane, show }: { lane: Lane; show: boolean }) {
  const p = s.p,
    Icon = icons[lane]
  const toggle = (key: 'hidden' | 'locked' | 'muted') => {
    const arr = p[key] ?? []
    s.commit({ ...p, [key]: arr.includes(lane) ? arr.filter((v) => v !== lane) : [...arr, lane] })
  }
  const hide = p.hidden?.includes(lane),
    lock = p.locked?.includes(lane),
    mute = p.muted?.includes(lane)
  return (
    <div className={'lane-label ' + lane}>
      <Icon size={16} />
      <span>{show ? names[lane] : ''}</span>
      <button
        title={(lock ? 'Unlock' : 'Lock') + ' ' + names[lane] + ' track'}
        className={lock ? 'active' : ''}
        onClick={() => toggle('locked')}
      >
        {lock ? <Lock /> : <LockOpen />}
      </button>
      {lane === 'audio' ? (
        <button
          title={mute ? 'Unmute audio track' : 'Mute audio track'}
          className={mute ? 'active' : ''}
          onClick={() => toggle('muted')}
        >
          {mute ? <VolumeX /> : <Volume2 />}
        </button>
      ) : (
        <button
          title={hide ? 'Show track' : 'Hide track'}
          className={hide ? 'active' : ''}
          onClick={() => toggle('hidden')}
        >
          {hide ? <EyeOff /> : <Eye />}
        </button>
      )}
    </div>
  )
}
function stack(arr: Item[]) {
  const rows: Item[][] = []
  for (const i of order(arr)) {
    let row = rows.find((r) => end(r.at(-1)!) <= i.start + 1e-7)
    if (!row) rows.push((row = []))
    row.push(i)
  }
  return rows.length ? rows : [[]]
}
function Ruler({ scale, width }: { scale: number; width: number }) {
  const step =
    [0.1, 0.2, 0.25, 0.5, 1, 2, 3, 4, 5, 10, 15, 20, 30, 60, 90, 120, 180, 300, 600, 1200, 1800, 3600].find(
      (n) => n * scale >= 64,
    ) ?? 7200
  const subdivisions = step * scale > 100 ? 10 : 5
  return (
    <div className="ruler-marks" style={{ width, backgroundSize: (step * scale) / subdivisions + 'px 5px' }}>
      {Array.from({ length: Math.min(3000, Math.ceil(width / (step * scale))) }, (_, i) => {
        const t = step * i
        return (
          <span key={i} style={{ left: t * scale }}>
            {clock(t)}
            {t % 1 !== 0
              ? '.' +
                Math.round((t % 1) * 100)
                  .toString()
                  .padStart(2, '0')
              : ''}
          </span>
        )
      })}
      {s.p.markers?.map((m) => (
        <button
          key={m.id}
          title={m.name + ' · Double-click to remove'}
          className="marker"
          style={{ left: m.time * scale }}
          onPointerDown={(e) => {
            e.stopPropagation()
            s.seek(m.time)
          }}
          onDoubleClick={s.marker}
        />
      ))}
    </div>
  )
}
function Head({
  scale,
  height,
  seek,
}: {
  scale: number
  height: number
  seek: (e: React.PointerEvent) => void
}) {
  const t = useTime()
  useLayoutEffect(() => {
    if (s.playing) s.onScroll?.(t)
  }, [t])
  return (
    <div
      className="head"
      style={{ left: t * scale, height }}
      onPointerDown={seek}
      onDoubleClick={() => {
        if (s.p.markers?.some((m) => Math.abs(m.time - s.time) < 0.5 / s.p.fps)) s.marker()
      }}
    >
      <i />
    </div>
  )
}
type Menu = { x: number; y: number; lane: Lane }
export function Timeline() {
  const { p } = useStudio()
  const container = useRef<HTMLDivElement>(null),
    scroll = useRef<HTMLDivElement>(null)
  const [width, setWidth] = useState(1100),
    [height, setHeight] = useState(290)
  const [menu, setMenu] = useState<Menu | null>(null),
    [drop, setDrop] = useState<{ lane: Lane; t: number } | null>(null)
  const [held, setHeld] = useState<{ scale: number; t: number; label: string } | null>(null)
  const [showOverlay, setOverlay] = useState(false)
  const [picker, pick] = useState<{ left: number; bottom: number } | null>(null)
  const gutter = width < 1100 ? 132 : 158
  const available = width - gutter - 24
  const fit = Math.max(0.0001, Math.min(180, (available * 0.936) / Math.max(5, s.total || 24)))
  const maxZoom = Math.min(900, Math.max(128, fit * 120))
  const scale = held?.scale || s.zoom || fit
  const w =
    scale <= fit && !held
      ? available + 24
      : Math.max(available + 24, Math.min(15000000, (s.total + 1) * scale + 60))
  const normal = Math.max(150, height - (innerHeight <= 800 ? 76 : 82))
  const rowSizes = {
    titles: Math.round(normal * 0.215),
    clips: Math.round(normal * 0.414),
    audio: Math.round(normal * 0.32),
    overlays: Math.round(normal * 0.32),
  }
  const rows = (['titles', 'overlays', 'clips', 'audio'] as Lane[]).flatMap((lane) =>
    lane === 'overlays' && !p.overlays.length && !showOverlay && drop?.lane !== 'overlays'
      ? []
      : stack(p[lane]).map((items, k) => ({ lane, items, k, h: rowSizes[lane] })),
  )
  const room = (normal - 6) / rows.reduce((n, r) => n + r.h, 0)
  if (room < 1) {
    const minimums = { titles: 32, overlays: 44, audio: 43, clips: 55 }
    for (const row of rows) row.h = Math.max(minimums[row.lane], Math.floor(row.h * room))
  }
  useLayoutEffect(() => {
    if (held || !s.selected) return
    const scroller = scroll.current!
    const chosen = scroller.querySelector('.clip.chosen')
    if (!chosen) return
    const rect = chosen.getBoundingClientRect(),
      view = scroller.getBoundingClientRect()
    if (rect.top < view.top + 34) scroller.scrollTop -= view.top + 38 - rect.top
    if (rect.bottom > view.bottom) scroller.scrollTop += rect.bottom - view.bottom + 8
  }, [s.selected?.id, rows.length])
  const bodyH = rows.reduce((n, r) => n + r.h, 0)
  useLayoutEffect(() => {
    const ro = new ResizeObserver(([e]) => {
      setWidth(e.contentRect.width)
      setHeight(e.contentRect.height)
    })
    ro.observe(container.current!)
    return () => ro.disconnect()
  }, [])
  useLayoutEffect(() => {
    s.onScroll = (t) => {
      const el = scroll.current!
      const px = t * scale
      if (px > el.scrollLeft + available || px < el.scrollLeft) el.scrollLeft = px - available * 0.22
    }
    if (!held) s.onScroll(s.time)
  }, [scale, available])
  const zoom = (n: number) => {
    const el = scroll.current!,
      pos = s.time * scale - el.scrollLeft
    s.zoom = n === 0 ? 0 : clamp(n, fit * 0.32, maxZoom)
    s.update()
    requestAnimationFrame(() => {
      el.scrollLeft = s.time * (s.zoom || fit) - pos
    })
  }
  useEffect(() => {
    const wheel = (e: WheelEvent) => {
      if (e.ctrlKey || e.metaKey) {
        e.preventDefault()
        zoom(scale * Math.exp(-e.deltaY * 0.01))
      } else if ((e.shiftKey || scroll.current!.scrollHeight <= scroll.current!.clientHeight) && !e.deltaX) {
        scroll.current!.scrollLeft += e.deltaY
      }
    }
    const el = scroll.current!
    el.addEventListener('wheel', wheel, { passive: false })
    return () => el.removeEventListener('wheel', wheel)
  })
  const toTime = (x: number) =>
    Math.max(
      0,
      (x - scroll.current!.getBoundingClientRect().left - gutter + scroll.current!.scrollLeft) / scale,
    )
  const scrub = (e: React.PointerEvent) => {
    if (e.button !== 0) return
    s.pause()
    const seek = (ev: PointerEvent) => s.seek(snap(toTime(ev.clientX), p.fps))
    seek(e.nativeEvent)
    window.addEventListener('pointermove', seek)
    window.addEventListener('pointerup', () => window.removeEventListener('pointermove', seek), { once: true })
  }
  const drag = (e: React.PointerEvent, lane: Lane, i: Item, kind: 'left' | 'right' | 'move') => {
    e.stopPropagation()
    if (e.button !== 0 || !s.canEdit(lane)) return
    s.pause()
    const choice = { id: i.id, lane }
    s.select(choice)
    const start = toTime(e.clientX)
    if (s.tool === 'blade' && kind === 'move') {
      s.split(start, choice)
      return
    }
    const key = uid()
    const m = s.assets.get(i.mediaId!)
    const targets = [
      0,
      s.time,
      ...(p.markers ?? []).map((m) => m.time),
      ...lanesList.flatMap((l) => p[l].filter((c) => c.id !== i.id).flatMap((c) => [c.start, end(c)])),
    ]
    let dragged = false
    const onMove = (ev: PointerEvent) => {
      if (!dragged && Math.hypot(ev.clientX - e.clientX, ev.clientY - e.clientY) < 4) return
      dragged = true
      const scrollEl = scroll.current!,
        rect = scrollEl.getBoundingClientRect()
      if (ev.clientX > rect.right - 20) scrollEl.scrollLeft += 16
      if (ev.clientX < rect.left + gutter + 15) scrollEl.scrollLeft -= 16
      let shift = toTime(ev.clientX) - start
      const base = kind === 'right' ? end(i) : i.start
      shift = snap(base + shift, p.fps) - base
      if (s.magnetic && !ev.altKey) {
        let min = 8 / scale,
          delta = 0
        for (const t of targets)
          for (const n of kind === 'move' ? [i.start, end(i)] : [base]) {
            const correction = t - (n + shift)
            if (Math.abs(correction) < min) {
              min = Math.abs(correction)
              delta = correction
            }
          }
        shift += delta
      }
      let next: Project = p,
        cur: Item
      if (kind === 'move') {
        cur = move(i, i.start + shift)
        const over = (document.elementFromPoint(ev.clientX, ev.clientY)?.closest('[data-lane]') as HTMLElement)
          ?.dataset.lane
        let to = lane
        if (
          (lane === 'clips' || lane === 'overlays') &&
          (over === 'clips' || over === 'overlays') &&
          !p.locked?.includes(over)
        )
          to = over
        if (to !== lane) {
          next = { ...p, [lane]: p[lane].filter((c) => c.id !== i.id) }
          if (to === 'overlays' && !i.scale) cur = { ...cur, scale: 0.4 }
          next[to] = to === 'clips' ? arrange(next.clips, cur) : [...p[to], cur]
        } else next = lane === 'clips' ? { ...p, clips: arrange(p.clips, cur, true) } : replace(p, lane, cur)
        s.commit(next, key, { id: i.id, lane: to })
      } else {
        let t = base + shift
        if (lane === 'clips') {
          const list = order(p.clips),
            index = list.indexOf(i)
          if (kind === 'left' && index) t = Math.max(t, end(list[index - 1]))
          if (kind === 'right' && index + 1 < list.length) t = Math.min(t, list[index + 1].start)
        }
        cur = trim(i, kind, t, m, p.fps)
        s.commit(replace(p, lane, cur), key, choice)
        s.seek(kind === 'left' ? cur.start : Math.max(cur.start, end(cur) - 1 / p.fps))
      }
      const result = s.current ?? cur
      const t = kind === 'right' ? end(result) : result.start
      setHeld({
        scale,
        t,
        label: clock(t, p.fps) + (kind === 'move' ? '' : ' · ' + duration(result).toFixed(2) + 's'),
      })
    }
    window.addEventListener('pointermove', onMove)
    window.addEventListener(
      'pointerup',
      () => {
        window.removeEventListener('pointermove', onMove)
        setHeld(null)
        s.group = ''
        if (!dragged) s.seek(snap(start, p.fps))
      },
      { once: true },
    )
  }
  const fade = (e: React.PointerEvent, lane: Lane, i: Item, side: 'fadeIn' | 'fadeOut') => {
    e.stopPropagation()
    if (e.button || !s.canEdit(lane)) return
    s.pause()
    s.select({ id: i.id, lane })
    const key = uid()
    const onMove = (ev: PointerEvent) => {
      const value = clamp(
        (i[side] ?? 0) + ((ev.clientX - e.clientX) / scale) * (side === 'fadeIn' ? 1 : -1),
        0,
        duration(i),
      )
      const t = side === 'fadeIn' ? i.start + value : end(i) - value
      s.change({ [side]: value }, key)
      setHeld({ scale, t, label: (side === 'fadeIn' ? 'Fade in ' : 'Fade out ') + value.toFixed(2) + 's' })
    }
    window.addEventListener('pointermove', onMove)
    window.addEventListener(
      'pointerup',
      () => {
        setHeld(null)
        window.removeEventListener('pointermove', onMove)
      },
      { once: true },
    )
  }
  const insert = (e: React.DragEvent, lane: Lane) => {
    e.preventDefault()
    e.stopPropagation()
    let t = snap(toTime(e.clientX), p.fps)
    const add = (m: Media) => {
      const target = lane === 'titles' ? 'overlays' : lane
      s.addMedia(m, m.type === 'audio' ? 'audio' : target, t)
      t += m.duration ?? 5
    }
    if (s.magnetic && !e.altKey) {
      const candidates = [0, s.time, ...p.clips.flatMap((c) => [c.start, end(c)])]
      const nearest = candidates.sort((a, b) => Math.abs(a - t) - Math.abs(b - t))[0]
      if (Math.abs(nearest - t) * scale < 14) t = nearest
    }
    const m = s.assets.get(e.dataTransfer.getData('vela/media'))
    const title = e.dataTransfer.getData('vela/text')
    if (m) add(m)
    else if (title) s.addTitle(JSON.parse(title), t)
    else if (e.dataTransfer.files.length) void s.import([...e.dataTransfer.files], add)
    setDrop(null)
  }
  return (
    <section className="timeline panel" ref={container}>
      <div className="timeline-tools">
        <button title="Undo (⌘ Z)" disabled={!s.past.length} onClick={() => s.undo()}>
          <Undo2 />
        </button>
        <button title="Redo (⌘ ⇧ Z)" disabled={!s.future.length} onClick={() => s.undo(true)}>
          <Redo2 />
        </button>
        <i />
        <button
          title="Selection tool (V)"
          className={s.tool === 'pointer' ? 'selected-tool' : ''}
          onClick={() => {
            s.tool = 'pointer'
            s.update()
          }}
        >
          <MousePointer2 fill="currentColor" />
        </button>
        <button
          title="Blade tool (B) · click a clip to cut"
          className={s.tool === 'blade' ? 'selected-tool' : ''}
          onClick={() => {
            s.tool = 'blade'
            s.update()
          }}
        >
          <SquareSplitHorizontal />
        </button>
        <i />
        <button title="Split at playhead (S)" onClick={() => s.split()}>
          <Scissors />
        </button>
        <button title="Duplicate (⌘ D)" disabled={!s.current || !!s.locked} onClick={() => s.duplicate()}>
          <Copy />
        </button>
        <button title="Delete (Backspace)" disabled={!s.current || !!s.locked} onClick={() => s.remove()}>
          <Trash2 />
        </button>
        <i />
        <button title="Close gaps in video track (G)" onClick={s.compact}>
          <FoldHorizontal />
        </button>
        <button title="Toggle marker (M)" onClick={s.marker}>
          <BookmarkPlus />
        </button>
        <button title="Record voiceover" onClick={() => s.show('record')}>
          <Mic />
        </button>
        <button
          title="Add an overlay"
          className={showOverlay || picker ? 'active' : ''}
          onClick={(e) => {
            const rect = e.currentTarget.getBoundingClientRect()
            pick({ left: rect.left, bottom: innerHeight - rect.top + 6 })
          }}
        >
          <Layers />
        </button>
        <div className="flex-end">
          <button
            title="Snap to edits (N) · Hold Alt to bypass"
            className={s.magnetic ? 'active' : ''}
            onClick={() => {
              s.magnetic = !s.magnetic
              s.update()
            }}
          >
            <Magnet />
          </button>
          <i />
          <button title="Zoom out (−)" onClick={() => zoom(scale / 1.4)}>
            <ZoomOut />
          </button>
          <input
            aria-label="Timeline zoom"
            className="zoom-range"
            type="range"
            min={Math.log(fit * 0.32)}
            max={Math.log(maxZoom)}
            step=".01"
            value={Math.log(scale)}
            onChange={(e) => zoom(Math.exp(+e.target.value))}
          />
          <button title="Zoom in (+)" onClick={() => zoom(scale * 1.4)}>
            <ZoomIn />
          </button>
          <button title="Fit timeline (Shift Z)" onClick={() => zoom(0)}>
            <Maximize />
          </button>
        </div>
      </div>
      <div
        className={'track-scroll ' + s.tool}
        ref={scroll}
        style={{ '--gutter': gutter + 'px' } as React.CSSProperties}
        onDragLeave={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget as Node)) setDrop(null)
        }}
      >
        <div className="track-surface" style={{ width: w + gutter }}>
          <div className="ruler">
            <div className="corner">
              <span>TRACKS</span>
            </div>
            <div onPointerDown={scrub}>
              <Ruler scale={scale} width={w} />
            </div>
          </div>
          {rows.map(({ lane, items, k, h }) => (
            <div key={lane + k} className="track" data-lane={lane} style={{ height: h }}>
              <LaneLabel lane={lane} show={k === 0} />
              <div
                className={'lane ' + lane + (drop?.lane === lane ? ' drop' : '')}
                style={{ width: w }}
                onPointerDown={(e) => {
                  s.select(null)
                  scrub(e)
                }}
                onDragOver={(e) => {
                  e.preventDefault()
                  e.stopPropagation()
                  setDrop({ lane, t: toTime(e.clientX) })
                }}
                onDrop={(e) => insert(e, lane)}
              >
                {!items.length && (
                  <div className="track-placeholder" style={{ width: available }}>
                    {lane === 'clips'
                      ? 'Drop videos or images here'
                      : lane === 'audio'
                        ? 'Drop music or voiceover here'
                        : lane === 'titles'
                          ? 'Drop text here'
                          : 'Drop a video or image to overlay'}
                  </div>
                )}
                {lane === 'clips' &&
                  items.map((i, n) => {
                    const previous = items[n - 1]
                    if (!previous || Math.abs(end(previous) - i.start) > 0.00001) return null
                    return (
                      <button
                        key={'join' + i.id}
                        className="join"
                        style={{ left: i.start * scale }}
                        title="Edit transition"
                        onPointerDown={(e) => e.stopPropagation()}
                        onClick={() => {
                          s.pause()
                          s.select({ id: i.id, lane })
                          s.seek(i.start, true)
                          document
                            .querySelector<HTMLButtonElement>('.inspector-tabs button:first-child')
                            ?.click()
                          const scroll = document.querySelector('.properties-scroll')
                          if (scroll) scroll.scrollTop = 0
                        }}
                      >
                        <SquareSplitHorizontal />
                      </button>
                    )
                  })}
                {items.map((i) => {
                  const m = s.assets.get(i.mediaId!),
                    selected = s.selected?.id === i.id,
                    Icon = i.shape ? Shapes : m?.type === 'image' ? ImageIcon : icons[lane]
                  const muted = p.muted?.includes(lane) || i.muted
                  const cw = Math.max(3, scale * duration(i) - 2)
                  return (
                    <div
                      key={i.id}
                      title={(i.text ?? m?.name) + ' · ' + duration(i).toFixed(2) + 's'}
                      data-item={i.id}
                      className={
                        'clip ' +
                        lane +
                        (selected ? ' chosen' : '') +
                        (p.hidden?.includes(lane) || i.hidden || (lane === 'audio' && muted) ? ' dimmed' : '') +
                        (p.locked?.includes(lane) ? ' locked' : '')
                      }
                      style={{ left: i.start * scale, width: cw }}
                      onContextMenu={(e) => {
                        e.preventDefault()
                        s.select({ lane, id: i.id })
                        setMenu({
                          x: Math.min(innerWidth - 210, e.clientX),
                          y: Math.min(innerHeight - 252, e.clientY),
                          lane,
                        })
                      }}
                      onPointerDown={(e) => drag(e, lane, i, 'move')}
                    >
                      <div className="clip-name">
                        <Icon />
                        {i.text ?? m?.name ?? 'Media'}
                        {i.speed && i.speed !== 1 ? ' · ' + i.speed + '×' : ''}
                        {muted && <VolumeX />}
                      </div>
                      {m && lane !== 'audio' && <Filmstrip i={i} m={m} width={cw} h={h - 28} />}
                      {m?.hasAudio && (
                        <div className={lane === 'audio' ? 'music-wave' : 'video-wave'}>
                          <Wave m={m} item={i} color={lane === 'audio' ? '#61ddbf' : '#c1daff'} />
                        </div>
                      )}
                      {!!i.fadeIn && <div className="fade l" style={{ width: scale * i.fadeIn }} />}
                      {!!i.fadeOut && <div className="fade r" style={{ width: scale * i.fadeOut }} />}
                      {cw > 55 &&
                        (['fadeIn', 'fadeOut'] as const).map((side) => (
                          <b
                            key={side}
                            className="fade-handle"
                            title={side === 'fadeIn' ? 'Drag to fade in' : 'Drag to fade out'}
                            style={{
                              [side === 'fadeIn' ? 'left' : 'right']: clamp(
                                (i[side] ?? 0) * scale - 5,
                                10,
                                cw - 20,
                              ),
                            }}
                            onPointerDown={(e) => fade(e, lane, i, side)}
                          />
                        ))}
                      {lane === 'clips' &&
                        i.transition &&
                        i.transition !== 'cut' &&
                        p.clips.some((c) => Math.abs(end(c) - i.start) < 1e-6) && (
                          <span className="transition-label">{i.transition}</span>
                        )}
                      <div
                        className="trim left"
                        title="Trim start"
                        onPointerDown={(e) => drag(e, lane, i, 'left')}
                      />
                      <div
                        className="trim right"
                        title="Trim end"
                        onPointerDown={(e) => drag(e, lane, i, 'right')}
                      />
                    </div>
                  )
                })}
              </div>
            </div>
          ))}
          <div className="head-container">
            <Head scale={scale} height={bodyH + 36} seek={scrub} />
            {(held || drop) && (
              <div className="snap-line" style={{ left: (held ?? drop)!.t * scale, height: bodyH + 36 }}>
                <span>{held?.label ?? clock(drop!.t, p.fps)}</span>
              </div>
            )}
          </div>
        </div>
      </div>
      {picker && (
        <div className="popover-back" onPointerDown={() => pick(null)}>
          <div
            className="menu context-menu layer-picker"
            style={picker}
            onPointerDown={(e) => e.stopPropagation()}
            onClick={() => pick(null)}
          >
            <strong>Add overlay at playhead</strong>
            {!p.overlays.length && (
              <button onClick={() => setOverlay(!showOverlay)}>
                <Layers />
                {showOverlay ? 'Hide empty track' : 'Show overlay track'}
              </button>
            )}
            {s.media
              .filter((m) => m.type !== 'audio')
              .map((m) => (
                <button key={m.id} onClick={() => s.addMedia(m, 'overlays')}>
                  <img src={asset(m.id, 'poster')} />
                  <span>{m.name}</span>
                </button>
              ))}
            <button onClick={() => s.openFile?.()}>
              <Plus />
              Import media
            </button>
          </div>
        </div>
      )}
      {menu && (
        <div
          className="popover-back"
          onPointerDown={() => setMenu(null)}
          onContextMenu={(e) => {
            e.preventDefault()
            setMenu(null)
          }}
        >
          <div
            className="menu context-menu"
            style={{ left: menu.x, top: menu.y }}
            onPointerDown={(e) => e.stopPropagation()}
            onClick={() => setMenu(null)}
          >
            <button onClick={() => s.split()}>
              <Scissors /> Split at playhead
            </button>
            <button onClick={() => s.duplicate()}>
              <Copy /> Duplicate
            </button>
            <button onClick={() => (s.clipboard = { lane: menu.lane, item: s.current! })}>
              <Clipboard /> Copy
            </button>
            {menu.lane !== 'audio' && s.assets.get(s.current?.mediaId!)?.hasAudio && (
              <button onClick={s.detach}>
                <AudioLines /> Detach audio
              </button>
            )}
            <button onClick={() => s.change({ hidden: !s.current?.hidden })}>
              <Eye />
              {s.current?.hidden ? 'Enable' : 'Disable'} clip
            </button>
            <button onClick={() => s.remove(true)}>
              <Minus /> Ripple delete
            </button>
            <button className="danger" onClick={() => s.remove()}>
              <Trash2 /> Delete
            </button>
          </div>
        </div>
      )}
    </section>
  )
}
