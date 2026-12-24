import {
  memo,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type DragEvent,
  type PointerEvent,
  type ReactNode
} from 'react'
import {
  AudioLines,
  Blend,
  BookmarkPlus,
  ChevronRight,
  CopyPlus,
  FileVideo2,
  Film,
  FoldHorizontal,
  Layers,
  Magnet,
  Minus,
  MousePointer2,
  Music,
  Plus,
  Redo2,
  Scissors,
  SquareSplitHorizontal,
  Trash2,
  Type,
  Undo2,
  Volume2,
  VolumeX
} from 'lucide-react'
import {
  active,
  allItems,
  byId,
  changeItem,
  clamp,
  clockTime,
  duration,
  end,
  fade,
  fitFades,
  insertShot,
  isTitle,
  projectDuration,
  snapFrame,
  sorted,
  splitItem,
  timecode,
  timing,
  trackOf,
  uid,
  type Clip,
  type Item,
  type Marker,
  type Media,
  type Project,
  type Track
} from './model'
import './timeline.css'

type Props = {
  project: Project
  media: Media[]
  time: number
  playing: boolean
  selected: string | null
  select: (id: string | null) => void
  seek: (time: number) => void
  change: (next: Project, group?: string) => void
  action: (name: string, id?: string, time?: number) => void
  canUndo: boolean
  canRedo: boolean
  dropFiles: (files: File[], target: { at: number; overlay: boolean; audio: boolean }) => void
  dropMedia: (id: string, time: number, overlay: boolean, audio: boolean) => void
}
type Gesture = 'move' | 'left' | 'right' | 'fadeIn' | 'fadeOut'
type Row = { track: Track; items: Item[]; index: number }
type Guide = { time: number; text?: string; row?: Track }
const laneNames = { titles: 'Titles', clips: 'Video', audio: 'Audio', overlays: 'Overlay' }
const laneIcons = { titles: Type, clips: Film, audio: Music, overlays: Layers }
const RULER = 32
const INSET = 14
const EPSILON = 1e-7
const command = navigator.platform.includes('Mac') ? '⌘' : 'Ctrl+'
const transitionNames = { dip: 'Dip to black', dissolve: 'Dissolve', wipe: 'Wipe' }
const adjacent = (before: Item, after: Item) =>
  before.id !== after.id && Math.abs(end(before) - after.start) < 1e-6

// Only add lanes if necessary, keeping simultaneous clips individually editable.
function rowsFor(project: Project) {
  const rows: Row[] = []
  for (const track of ['titles', 'overlays', 'clips', 'audio'] as const) {
    const lanes: Item[][] = track === 'overlays' ? [] : [[]]
    for (const item of [...(project[track] ?? [])].sort((a, b) => a.start - b.start)) {
      const lane = lanes.find((list) => !list.length || end(list[list.length - 1]) <= item.start + EPSILON)
      if (lane) lane.push(item)
      else lanes.push([item])
    }
    const group = lanes.map((items, index) => ({ track, items, index }))
    rows.push(...(track === 'audio' ? group : group.reverse()))
  }
  return rows
}

// Moving through empty space is free. Crossing another shot's midpoint rotates
// the intervening shots while preserving the gaps between timeline positions.
function moveShot(project: Project, id: string, start: number): Project {
  const clips = sorted(project.clips)
  const from = clips.findIndex((c) => c.id === id)
  const shot = clips[from]
  const finish = start + duration(shot)
  if (!clips.some((c) => c.id !== id && c.start < finish - EPSILON && end(c) > start + EPSILON)) {
    clips[from] = { ...shot, start }
    return { ...project, clips: sorted(clips) }
  }
  let to = from
  if (start > shot.start) {
    while (to < clips.length - 1 && finish >= clips[to + 1].start + duration(clips[to + 1]) / 2) to++
  } else {
    while (to > 0 && start <= clips[to - 1].start + duration(clips[to - 1]) / 2) to--
  }
  if (to === from) {
    const boundary = start > shot.start ? clips[from + 1].start - duration(shot) : end(clips[from - 1])
    clips[from] = { ...shot, start: Math.max(0, boundary) }
    return { ...project, clips }
  }
  const arranged = [...clips]
  arranged.splice(from, 1)
  arranged.splice(to, 0, shot)
  const first = Math.min(from, to),
    last = Math.max(from, to)
  let pos = clips[first].start
  for (let i = first; i <= last; i++) {
    arranged[i] = { ...arranged[i], start: pos }
    if (i < last) pos = end(arranged[i]) + Math.max(0, clips[i + 1].start - end(clips[i]))
  }
  return { ...project, clips: arranged }
}

function trim(
  project: Project,
  item: Item,
  track: Track,
  source: Media | undefined,
  left: boolean,
  edge: number,
  ripple: boolean
) {
  const speed = isTitle(item) ? 1 : (item.speed ?? 1)
  const still = source?.type === 'image'
  const min = Math.min(duration(item), 1 / project.fps)
  let lower = left ? (ripple ? -Infinity : 0) : item.start + min
  let upper = left ? end(item) - min : Infinity
  if (!isTitle(item) && !still) {
    if (left) lower = Math.max(lower, item.start - item.in / speed)
    else upper = item.start + ((source?.duration ?? item.out) - item.in) / speed
  }
  if (track === 'clips' && !ripple) {
    for (const c of project.clips) {
      if (c.id === item.id) continue
      if (left && end(c) <= item.start + EPSILON) lower = Math.max(lower, end(c))
      if (!left && c.start >= end(item) - EPSILON) upper = Math.min(upper, c.start)
    }
  }
  const at = clamp(edge, lower, upper)
  const start = left ? at : item.start
  const finish = left ? end(item) : at
  const next = isTitle(item)
    ? { ...item, start, end: finish }
    : {
        ...item,
        start,
        in: still ? 0 : Math.max(0, item.in + (start - item.start) * speed),
        out: still
          ? (finish - start) * speed
          : left
            ? item.out
            : Math.min(source?.duration ?? item.out, item.in + (finish - start) * speed)
      }
  if (ripple && !isTitle(next)) {
    // A ripple at either edge keeps the beginning of this shot fixed and
    // shifts all later shots by the duration delta, including intervening gaps.
    const adjusted = fitFades({ ...next, start: item.start })
    const delta = duration(adjusted) - duration(item)
    return {
      ...project,
      clips: project.clips.map((c) =>
        c.id === item.id
          ? adjusted
          : c.start >= end(item) - EPSILON
            ? { ...c, start: Math.max(0, c.start + delta) }
            : c
      )
    }
  }
  return changeItem(project, item.id, fitFades(next))
}

function snapper(project: Project, skip: string, time: number, scale: number) {
  const points = [0, time, ...(project.markers ?? []).filter((m) => m.id !== skip).map((m) => m.time)]
  for (const item of allItems(project)) {
    if (item.id !== skip) points.push(item.start, end(item))
  }
  return (t: number, length = 0, enabled = true) => {
    let result = snapFrame(t, project.fps)
    if (!enabled) return result
    let margin = 7 / scale
    for (const p of points) {
      for (const target of length ? [p, p - length] : [p]) {
        const delta = Math.abs(target - t)
        if (delta < margin && target >= 0) {
          result = target
          margin = delta
        }
      }
    }
    return result
  }
}

// Decode each sprite once even if many cuts refer to it. Keep the caches
// bounded across project switches and remove failures so the next view retries.
const strips = new Map<string, Promise<HTMLImageElement>>()
const waves = new Map<string, Promise<Float32Array>>()
function cached<T>(cache: Map<string, Promise<T>>, url: string, fetcher: () => Promise<T>) {
  if (!cache.has(url)) {
    if (cache.size >= 100) cache.delete(cache.keys().next().value!)
    cache.set(
      url,
      fetcher().catch((e) => {
        cache.delete(url)
        throw e
      })
    )
  }
  return cache.get(url)!
}

const Filmstrip = memo(function Filmstrip({
  source,
  clip,
  width,
  height,
  offset,
  total,
  sound
}: {
  source: Media
  clip: Clip
  width: number
  height: number
  offset: number
  total: number
  sound: boolean
}) {
  const ref = useRef<HTMLCanvasElement>(null)
  useLayoutEffect(() => {
    const canvas = ref.current
    if (!canvas || width < 1 || height < 1) return
    const dpr = Math.min(window.devicePixelRatio || 1, 2, 12000 / width)
    canvas.width = Math.ceil(width * dpr)
    canvas.height = Math.ceil(height * dpr)
    const ctx = canvas.getContext('2d')!
    ctx.scale(dpr, dpr)
    let gone = false
    const base = '/api/media/' + encodeURIComponent(source.id)
    const image = source.type === 'image'
    const waveHeight = sound ? height : source.hasAudio ? 17 : 0
    const imageHeight = height - waveHeight
    const fraction = (px: number) => (clip.in + ((clip.out - clip.in) * px) / total) / (source.duration || 1)
    if (imageHeight > 0) {
      const url = base + (image ? '/thumb' : '/strip')
      cached(
        strips,
        url,
        () =>
          new Promise<HTMLImageElement>((resolve, reject) => {
            const img = new Image()
            img.onload = () => resolve(img)
            img.onerror = reject
            img.src = url
          })
      )
        .then((img) => {
          if (gone) return
          const count = image ? 1 : 12
          const sw = img.naturalWidth / count
          const sh = img.naturalHeight
          const cell = total / Math.max(1, Math.round(total / ((imageHeight * 16) / 9)))
          const sourceHeight = Math.min(sh, (sw * imageHeight) / cell)
          const sourceWidth = (sourceHeight * cell) / imageHeight
          for (let x = Math.floor(offset / cell) * cell; x < offset + width; x += cell) {
            const idx = clamp(Math.floor(fraction(Math.min(x + cell / 2, total)) * count), 0, count - 1)
            ctx.drawImage(
              img,
              idx * sw + (sw - sourceWidth) / 2,
              (sh - sourceHeight) / 2,
              sourceWidth,
              sourceHeight,
              x - offset,
              0,
              cell + 0.5,
              imageHeight
            )
          }
        })
        .catch(() => {})
    }
    if (waveHeight) {
      const url = base + '/waveform'
      cached(waves, url, async () => {
        const response = await fetch(url)
        if (!response.ok) throw new Error('Waveform unavailable')
        const peaks = new Float32Array((await response.json()).peaks)
        const peakScale = 1 / peaks.reduce((peak, p) => Math.max(peak, p), 0.25)
        for (let i = 0; i < peaks.length; i++) peaks[i] *= peakScale
        return peaks
      })
        .then((peaks) => {
          if (gone || !peaks.length) return
          const middle = imageHeight + waveHeight / 2
          const bar = waveHeight >= 30 ? 2 : 1.5
          ctx.fillStyle = sound ? '#6cd7bf' : '#9abff8'
          ctx.globalAlpha = 0.32
          ctx.fillRect(0, middle, width, 1)
          ctx.globalAlpha = clip.muted ? 0.23 : 0.93
          for (let x = Math.floor(offset / bar) * bar; x < offset + width; x += bar) {
            const first = clamp(Math.floor(fraction(x) * peaks.length), 0, peaks.length - 1)
            const last = Math.min(Math.ceil(fraction(x + bar) * peaks.length), peaks.length)
            let peak = peaks[first]
            for (let i = first + 1; i < last; i++) peak = Math.max(peaks[i], peak)
            const local = (duration(clip) * x) / total
            const h = Math.max(
              0.5,
              (waveHeight / 2 - 2) * Math.min(1, peak * clip.volume * fade(clip, clip.start + local))
            )
            ctx.fillRect(x - offset, middle - h, bar - 0.6, h * 2)
          }
        })
        .catch(() => {})
    }
    return () => {
      gone = true
    }
  }, [source, clip, width, height, offset, total, sound])
  return <canvas ref={ref} style={{ width, height, left: offset }} aria-hidden="true" />
})

const Ruler = memo(function Ruler({
  scale,
  scroll,
  width,
  fps
}: {
  scale: number
  scroll: number
  width: number
  fps: number
}) {
  const units = [
    1 / fps,
    2 / fps,
    5 / fps,
    10 / fps,
    0.5,
    1,
    2,
    5,
    10,
    15,
    30,
    60,
    120,
    300,
    600,
    900,
    1800,
    3600,
    7200,
    14400
  ]
  const step = units.find((v) => v * scale >= 70) ?? Math.ceil(70 / scale / 3600) * 3600
  const subdivisions =
    step < 1 ? Math.max(1, Math.min(5, Math.round(step * fps))) : step * scale > 130 ? 10 : 5
  const stride = (step * scale) / subdivisions
  const ticks: ReactNode[] = []
  for (let i = Math.max(0, Math.floor(scroll / stride) - 8); i * stride < scroll + width + 40; i++) {
    const t = (i * step) / subdivisions
    const major = i % subdivisions === 0
    const label =
      step < 1
        ? timecode(t, fps).slice(t < 3600 ? 3 : 0)
        : t >= 3600
          ? timecode(t, fps).slice(0, -3)
          : clockTime(t)
    ticks.push(
      <span className={'tl-tick' + (major ? ' tl-major' : '')} key={i} style={{ left: INSET + i * stride }}>
        {major && <span>{label}</span>}
      </span>
    )
  }
  return ticks
})

function Tool({
  label,
  children,
  disabled,
  onClick,
  pressed
}: {
  label: string
  children: ReactNode
  disabled?: boolean
  onClick: () => void
  pressed?: boolean
}) {
  return (
    <button
      type="button"
      className="tl-tool"
      title={label}
      aria-label={label.split(' (')[0]}
      disabled={disabled}
      aria-pressed={pressed}
      onClick={onClick}
    >
      {children}
    </button>
  )
}

function TimeField({ time, fps, seek }: { time: number; fps: number; seek: Props['seek'] }) {
  const [editing, setEditing] = useState<string | null>(null)
  if (editing === null)
    return (
      <button className="tl-time" title="Jump to timecode" onClick={() => setEditing(timecode(time, fps))}>
        {timecode(time, fps)}
      </button>
    )
  return (
    <input
      autoFocus
      aria-label="Jump to timecode"
      className="tl-time"
      value={editing}
      onFocus={(e) => e.target.select()}
      onChange={(e) => setEditing(e.target.value)}
      onBlur={() => setEditing(null)}
      onKeyDown={(e) => {
        if (e.key === 'Escape') setEditing(null)
        if (e.key !== 'Enter') return
        const parts = editing.split(':').map(Number)
        const frames = parts.length === 4 ? parts.pop()! : 0
        const jump = parts.reduce((t, v) => t * 60 + v, 0) + frames / fps
        if (Number.isFinite(jump)) seek(Math.max(0, snapFrame(jump, fps)))
        setEditing(null)
      }}
    />
  )
}

export default function Timeline({
  project,
  media,
  time,
  playing,
  selected,
  select,
  seek,
  change,
  action,
  canUndo,
  canRedo,
  dropMedia,
  dropFiles
}: Props) {
  const scroller = useRef<HTMLDivElement>(null)
  const [view, setView] = useState({ width: 1200, height: 270, left: 0 })
  const [blade, setBlade] = useState(false)
  const [snap, setSnap] = useState(true)
  const [guide, setGuide] = useState<Guide | null>(null)
  const [menu, setMenu] = useState<{ x: number; y: number; id: string; at: number; marker?: boolean } | null>(
    null
  )
  const [zoom, setZoom] = useState<number | null>(null)
  const zoomTarget = useRef<number | null>(null)
  const dragging = useRef(false)
  const cleanup = useRef<(() => void) | null>(null)
  const gutter = view.width < 1000 ? 110 : 134
  const width = Math.max(1, view.width - gutter)
  const rows = useMemo(() => rowsFor(project), [project])
  const mediaMap = useMemo(() => new Map(media.map((m) => [m.id, m])), [media])
  const length = useMemo(() => projectDuration(project), [project])
  const min = Math.min(2, (width * 0.6) / Math.max(length, 1))
  const max = Math.max(2, Math.min(2200, 9_000_000 / Math.max(length, 1)))
  const fit = clamp(((width - INSET) * 0.92) / (length || 30), min, max)
  const scale = clamp(zoom ?? fit, min, max)
  const usable = Math.max(147, view.height - RULER)
  const titles = clamp(Math.round(usable * 0.218), 34, 66)
  const audio = clamp(Math.round(usable * 0.333), 46, 116)
  const heights = {
    titles,
    audio,
    clips: clamp(usable - titles - audio, 64, 178),
    overlays: clamp(usable * 0.32, 66, 108)
  }
  const span = Math.max(
    width,
    Math.round((length || 30) * scale + INSET + Math.max(48, (width - INSET) * 0.08))
  )
  const position = (t: number) => gutter + INSET + t * scale
  const selectedItem = selected ? byId(project, selected) : undefined

  useLayoutEffect(() => {
    const el = scroller.current!
    function observe() {
      setView({ width: el.clientWidth, height: el.clientHeight, left: el.scrollLeft })
    }
    const observer = new ResizeObserver(observe)
    observer.observe(el)
    el.addEventListener('scroll', observe, { passive: true })
    observe()
    return () => {
      observer.disconnect()
      el.removeEventListener('scroll', observe)
    }
  }, [])

  const fitAll = useCallback(() => {
    setZoom(null)
    if (scroller.current) scroller.current.scrollLeft = 0
  }, [])
  useLayoutEffect(() => {
    fitAll()
    setMenu(null)
    setGuide(null)
    setBlade(false)
  }, [project.id, fitAll])
  useLayoutEffect(() => {
    if (zoomTarget.current !== null) {
      scroller.current!.scrollLeft = zoomTarget.current
      zoomTarget.current = null
    }
  }, [scale])
  const lastTime = useRef(time)
  useLayoutEffect(() => {
    const el = scroller.current!
    const changed = time !== lastTime.current
    lastTime.current = time
    if (dragging.current || (!playing && !changed)) return
    const head = time * scale + INSET
    if (head < el.scrollLeft || head > el.scrollLeft + width - 2) {
      el.scrollLeft = Math.max(0, head - width * 0.15)
    }
  }, [time, scale, playing, width])

  useLayoutEffect(() => {
    if (!selected || dragging.current) return
    const el = scroller.current!
    const row = el.querySelector('.tl-selected')
    if (!row) return
    const view = el.getBoundingClientRect()
    const bounds = row.getBoundingClientRect()
    if (bounds.top < view.top + RULER) el.scrollTop += bounds.top - (view.top + RULER) - 5
    if (bounds.bottom > view.bottom) el.scrollTop += bounds.bottom - view.bottom + 5
  }, [selected])

  function magnify(next: number, anchor?: number) {
    const el = scroller.current!
    const px = time * scale + INSET - el.scrollLeft
    const x = anchor ?? (px >= 0 && px <= width ? px : width / 2)
    const newZoom = clamp(next, min, max)
    if (newZoom === scale) return
    zoomTarget.current = ((el.scrollLeft + x - INSET) * newZoom) / scale + INSET - x
    setZoom(newZoom)
  }

  const events = useRef({ magnify, scale, gutter, fitAll, menu, blade })
  useLayoutEffect(() => {
    events.current = { magnify, scale, gutter, fitAll, menu, blade }
  })
  useEffect(() => {
    const el = scroller.current!
    function wheel(e: WheelEvent) {
      const { magnify, scale, gutter } = events.current
      if (e.ctrlKey || e.metaKey) {
        e.preventDefault()
        magnify(scale * Math.exp(-e.deltaY * 0.012), e.clientX - el.getBoundingClientRect().left - gutter)
      } else if (e.shiftKey && Math.abs(e.deltaY) > Math.abs(e.deltaX)) {
        e.preventDefault()
        el.scrollLeft += e.deltaY
      }
    }
    function key(e: KeyboardEvent) {
      if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey) return
      if (
        (e.target as Element)?.closest?.('input:not([type=range]),textarea,select,[contenteditable=true]') ||
        document.querySelector('[role=dialog],dialog[open]')
      )
        return
      const { magnify, scale, fitAll, menu, blade } = events.current
      const key = e.key.toLowerCase()
      if (key === 'escape') {
        if (!menu && !blade) return
        setBlade(false)
        setMenu(null)
        setGuide(null)
      } else if (key === 'v') {
        setBlade(false)
        setGuide(null)
      } else if (key === 'b') setBlade(true)
      else if (key === 'n' && !e.repeat) setSnap((v) => !v)
      else if (key === '-' || key === '_') magnify(scale / 1.36)
      else if (key === '=' || key === '+') magnify(scale * 1.36)
      else if (key === 'z' && e.shiftKey) fitAll()
      else return
      e.preventDefault()
    }
    el.addEventListener('wheel', wheel, { passive: false })
    window.addEventListener('keydown', key)
    window.addEventListener('timeline:fit', fitAll)
    return () => {
      cleanup.current?.()
      el.removeEventListener('wheel', wheel)
      window.removeEventListener('keydown', key)
      window.removeEventListener('timeline:fit', fitAll)
    }
  }, [fitAll])
  useEffect(() => {
    if (!menu) return
    const close = () => setMenu(null)
    window.addEventListener('pointerdown', close)
    window.addEventListener('resize', close)
    return () => {
      window.removeEventListener('pointerdown', close)
      window.removeEventListener('resize', close)
    }
  }, [menu])

  function fromClient(x: number) {
    const el = scroller.current!
    return (x - el.getBoundingClientRect().left + el.scrollLeft - gutter - INSET) / scale
  }
  const hitTime = (x: number) => Math.max(0, snapFrame(fromClient(x), project.fps))

  // A whole pointer gesture shares one undo group. Read the live scroll offset
  // during drags so trimming past either visible edge stays frame accurate.
  function gesture(e: PointerEvent, move: (at: number, alt: boolean) => void, click?: () => void) {
    e.preventDefault()
    e.stopPropagation()
    const x = e.clientX
    let latest: globalThis.PointerEvent = e.nativeEvent
    let moved = false,
      frame = 0
    const el = scroller.current!
    const cursor = document.body.style.cursor
    const activeCursor = getComputedStyle(e.currentTarget).cursor
    document.body.style.cursor = activeCursor === 'grab' ? 'grabbing' : activeCursor
    dragging.current = true
    function update() {
      frame = 0
      if (!moved) return
      const rect = el.getBoundingClientRect()
      const right = latest.clientX - rect.right + 18
      const left = latest.clientX - rect.left - gutter - 18
      const dx = right > 0 ? Math.min(25, right / 2) : left < 0 ? Math.max(-25, left / 2) : 0
      const old = el.scrollLeft
      if (dx) el.scrollLeft += dx
      move(fromClient(latest.clientX), latest.altKey)
      if (old !== el.scrollLeft) frame = requestAnimationFrame(update)
    }
    function motion(ev: globalThis.PointerEvent) {
      latest = ev
      if (!moved && Math.abs(x - ev.clientX) < 2) return
      moved = true
      if (!frame) frame = requestAnimationFrame(update)
    }
    function release() {
      cancelAnimationFrame(frame)
      dragging.current = false
      window.removeEventListener('pointermove', motion)
      window.removeEventListener('pointerup', finish)
      window.removeEventListener('pointercancel', release)
      window.removeEventListener('blur', release)
      document.body.style.cursor = cursor
      cleanup.current = null
      setGuide(null)
    }
    function finish(ev: globalThis.PointerEvent) {
      if (moved) move(fromClient(ev.clientX), ev.altKey)
      else click?.()
      release()
    }
    cleanup.current = release
    window.addEventListener('pointermove', motion)
    window.addEventListener('pointerup', finish)
    window.addEventListener('pointercancel', release)
    window.addEventListener('blur', release)
  }

  function scrub(e: PointerEvent, deselect = false) {
    if (e.button !== 0) return
    if (deselect) select(null)
    seek(hitTime(e.clientX))
    gesture(e, (t) => seek(Math.max(0, snapFrame(t, project.fps))))
  }

  function clipGesture(e: PointerEvent, item: Item, track: Track, kind: Gesture) {
    if (e.button !== 0) return
    select(item.id)
    const at = fromClient(e.clientX)
    const frame = hitTime(e.clientX)
    if (blade) {
      e.stopPropagation()
      action('split', item.id, frame)
      setGuide(null)
      return
    }
    if (playing) seek(time)
    const magnet = snapper(project, item.id, time, scale)
    const group = uid()
    const source = isTitle(item) ? undefined : mediaMap.get(item.mediaId)
    const ripple = e.shiftKey && track === 'clips'
    const slip = e.shiftKey && kind === 'move' && source?.duration
    let last: number | undefined
    let previous = item
    gesture(
      e,
      (t, alt) => {
        if (zoom === null) setZoom(scale)
        const delta = t - at
        let next: Project
        let point: number
        if (slip && !isTitle(item)) {
          const available = slip - (item.out - item.in)
          const shift = snapFrame(delta, project.fps) * (item.speed ?? 1)
          point = clamp(item.in - shift, 0, available)
          setGuide({
            time: clamp(t, item.start, end(item)),
            text: available <= EPSILON ? 'Full source' : 'In ' + timecode(point, project.fps)
          })
          if (point === last || (last === undefined && point === item.in)) return
          next = changeItem(project, item.id, { in: point, out: point + (item.out - item.in) })
        } else if (kind === 'move') {
          point = Math.max(0, magnet(item.start + delta, duration(item), snap && !alt))
          if (point === last) return
          next =
            track === 'clips'
              ? moveShot(project, item.id, point)
              : changeItem(project, item.id, timing(item, point))
          setGuide({ time: byId(next, item.id)!.start })
        } else if (kind === 'left' || kind === 'right') {
          const left = kind === 'left'
          point = magnet((left ? item.start : end(item)) + delta, 0, snap && !alt)
          if (point === last) return
          next = trim(project, item, track, source, left, point, ripple)
          const after = byId(next, item.id)!
          setGuide({
            time: left && !ripple ? after.start : end(after),
            text: (ripple ? 'Ripple ' : 'Length ') + timecode(duration(after), project.fps)
          })
        } else {
          const fadeIn = kind === 'fadeIn'
          point = clamp(
            snapFrame((item[kind] ?? 0) + delta * (fadeIn ? 1 : -1), project.fps),
            0,
            duration(item)
          )
          if (point === last) return
          const text = (fadeIn ? 'Fade in ' : 'Fade out ') + point.toFixed(2) + 's'
          next = changeItem(project, item.id, { [kind]: point })
          setGuide({ time: fadeIn ? item.start + point : end(item) - point, text })
        }
        last = point
        const result = byId(next, item.id)!
        if (
          result.start === previous.start &&
          end(result) === end(previous) &&
          (result.fadeIn ?? 0) === (previous.fadeIn ?? 0) &&
          (result.fadeOut ?? 0) === (previous.fadeOut ?? 0) &&
          (isTitle(result) || isTitle(previous) || result.in === previous.in)
        )
          return
        previous = result
        change(next, group)
      },
      () => {
        if (kind === 'move' && !active(item, time))
          seek(clamp(frame, item.start, Math.max(item.start, end(item) - 1 / project.fps)))
      }
    )
  }

  function markerGesture(e: PointerEvent, marker: Marker) {
    if (e.button !== 0) return
    const snapTo = snapper(project, marker.id, time, scale)
    const group = uid()
    gesture(
      e,
      (t, alt) => {
        const at = clamp(snapTo(t, 0, snap && !alt), 0, length)
        change(
          { ...project, markers: project.markers?.map((m) => (m.id === marker.id ? { ...m, time: at } : m)) },
          group
        )
        setGuide({ time: at })
      },
      () => seek(marker.time)
    )
  }

  function dragMedia(e: DragEvent, track: Track, drop: boolean) {
    const files = e.dataTransfer.types.includes('Files')
    if (!files && !e.dataTransfer.types.includes('application/x-media-id')) return
    e.preventDefault()
    if (!files || drop) e.stopPropagation()
    const at = Math.max(0, snapper(project, '', time, scale)(fromClient(e.clientX), 0, snap && !e.altKey))
    const audioTool = e.dataTransfer.types.includes('application/x-audio')
    const overlay = !audioTool && (track === 'overlays' || track === 'titles' || e.altKey)
    if (drop) {
      setGuide(null)
      if (files) {
        dropFiles([...e.dataTransfer.files], { at, overlay, audio: track === 'audio' })
        return
      }
      const id = e.dataTransfer.getData('application/x-media-id')
      const source = mediaMap.get(id)
      const audio = audioTool || (track === 'audio' && source?.type === 'video' && source.hasAudio)
      if (id) dropMedia(id, at, overlay && !audio && source?.type !== 'audio', audio)
    } else {
      setGuide({ time: at, row: track, text: overlay ? 'Add overlay' : timecode(at, project.fps) })
    }
  }

  function moveLayer(shot: Clip, main: boolean) {
    if (main) {
      // Preserve the portion of a shot preceding the insertion point.
      const under = project.clips.find((c) => active(c, shot.start))
      const base = under ? splitItem(project, under.id, shot.start, media) : project
      change({
        ...base,
        overlays: base.overlays?.filter((c) => c.id !== shot.id),
        clips: insertShot(base.clips, shot)
      })
    } else {
      change({
        ...project,
        clips: project.clips.filter((c) => c.id !== shot.id),
        overlays: [...(project.overlays ?? []), shot]
      })
    }
  }

  function renderRow({ track, items, index }: Row) {
    const Icon = laneIcons[track]
    const height = heights[track]
    const sound = track === 'audio'
    const ids = new Set(
      items.filter((i) => !isTitle(i) && mediaMap.get(i.mediaId)?.hasAudio).map((i) => i.id)
    )
    const muted = ids.size > 0 && items.every((i) => !ids.has(i.id) || (!isTitle(i) && i.muted))
    const jump = () => {
      const next = items.find((c) => c.start > time + EPSILON) ?? items[0]
      if (next) {
        select(next.id)
        seek(next.start)
      }
    }
    const toggleMute = () =>
      change({
        ...project,
        [track]: project[track]!.map((c) => (ids.has(c.id) ? { ...c, muted: !muted } : c))
      })
    const name = laneNames[track] + (index ? ' ' + (index + 1) : '')
    return (
      <div
        key={track + index}
        className={'tl-row tl-' + track + (guide?.row === track ? ' tl-drop' : '')}
        style={{ height }}
        onDragLeave={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget as Node)) setGuide(null)
        }}
        onDragOver={(e) => dragMedia(e, track, false)}
        onDrop={(e) => dragMedia(e, track, true)}
      >
        <div className="tl-label">
          <button
            className="tl-lane-name"
            onClick={jump}
            disabled={!items.length}
            title={items.length ? 'Jump to next ' + laneNames[track].toLowerCase() + ' item' : name}
          >
            <Icon size={16} />
            <span>{name}</span>
            {!ids.size && items.length > 0 && <ChevronRight className="tl-next" size={13} />}
          </button>
          {ids.size > 0 && (
            <button
              className={'tl-mute' + (muted ? ' tl-muted' : '')}
              title={(muted ? 'Unmute ' : 'Mute ') + name.toLowerCase() + ' track'}
              onClick={toggleMute}
            >
              {muted ? <VolumeX size={15} /> : <Volume2 size={15} />}
            </button>
          )}
        </div>
        <div className="tl-lane" style={{ left: gutter }} onPointerDown={(e) => scrub(e, true)}>
          {!items.length && track === 'clips' && (
            <div className="tl-empty" style={{ left: view.left + INSET, width: width - INSET * 2 }}>
              <FileVideo2 size={17} /> Drop media here to start editing
            </div>
          )}
          {items.map((item, index) => {
            const start = INSET + item.start * scale
            const full = duration(item) * scale
            if (start + full < view.left - 160 || start > view.left + width + 160) return null
            const source = isTitle(item) ? undefined : mediaMap.get(item.mediaId)
            const offset = Math.max(0, Math.floor(view.left - start - 160))
            const visible = Math.min(full - offset, width + 330)
            const caption = isTitle(item) ? item.text : source?.name
            const chosen = item.id === selected
            const filmHeight = height - 10 - 21
            const gainIn = (item.fadeIn ?? 0) * scale
            const gainOut = (item.fadeOut ?? 0) * scale
            const small = full < 26
            const transition =
              track === 'clips' && !isTitle(item) && index > 0 && adjacent(items[index - 1], item)
                ? item.transition
                : undefined
            return (
              <div
                className={'tl-piece' + (chosen ? ' tl-selected' : '') + (small ? ' tl-narrow' : '')}
                key={item.id}
                data-clip-id={item.id}
                aria-label={caption}
                role="button"
                tabIndex={0}
                style={{ left: start, width: Math.max(2, full - 1), height: height - 10 }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    select(item.id)
                    seek(item.start)
                  }
                }}
                onPointerDown={(e) => clipGesture(e, item, track, 'move')}
                onPointerMove={(e) => {
                  if (blade && !dragging.current) setGuide({ time: hitTime(e.clientX) })
                }}
                onPointerLeave={() => {
                  if (blade && !dragging.current) setGuide(null)
                }}
                onContextMenu={(e) => {
                  e.preventDefault()
                  select(item.id)
                  setMenu({ x: e.clientX, y: e.clientY, id: item.id, at: hitTime(e.clientX) })
                }}
              >
                {source && !isTitle(item) && (
                  <Filmstrip
                    source={source}
                    clip={item}
                    width={visible}
                    height={filmHeight}
                    offset={offset}
                    total={full}
                    sound={sound}
                  />
                )}
                <div
                  className="tl-caption"
                  style={{ paddingLeft: (chosen ? 12 : 8) + Math.max(0, view.left - start) }}
                >
                  {isTitle(item) && <Type size={13} />}
                  {!isTitle(item) && item.muted && <VolumeX size={12} />}
                  <span>{caption}</span>
                  {!isTitle(item) && item.speed != null && item.speed !== 1 && <em>{item.speed}×</em>}
                </div>
                {gainIn > 0 && <i className="tl-fade tl-fade-left" style={{ width: gainIn }} />}
                {gainOut > 0 && <i className="tl-fade tl-fade-right" style={{ width: gainOut }} />}
                {transition && full > 29 && (
                  <button
                    className="tl-transition"
                    type="button"
                    title={transitionNames[transition.type] + ' · ' + transition.duration + 's'}
                    aria-label="Edit transition"
                    onPointerDown={(e) => e.stopPropagation()}
                    onClick={() => {
                      select(item.id)
                      action('transition', item.id)
                    }}
                  >
                    <Blend size={14} />
                  </button>
                )}
                {!blade && (
                  <>
                    <span
                      className="tl-handle tl-left"
                      title={track === 'clips' ? 'Trim start · Shift to ripple' : 'Trim start'}
                      onPointerDown={(e) => clipGesture(e, item, track, 'left')}
                    />
                    <span
                      className="tl-handle tl-right"
                      title={track === 'clips' ? 'Trim end · Shift to ripple' : 'Trim end'}
                      onPointerDown={(e) => clipGesture(e, item, track, 'right')}
                    />
                    {full > 45 && (
                      <>
                        <span
                          className="tl-fade-knob"
                          title="Drag to fade in"
                          style={{ left: clamp(gainIn - 5, 7, full - 20) }}
                          onPointerDown={(e) => clipGesture(e, item, track, 'fadeIn')}
                        />
                        <span
                          className="tl-fade-knob"
                          title="Drag to fade out"
                          style={{ right: clamp(gainOut - 5, 7, full - 20) }}
                          onPointerDown={(e) => clipGesture(e, item, track, 'fadeOut')}
                        />
                      </>
                    )}
                  </>
                )}
              </div>
            )
          })}
        </div>
      </div>
    )
  }

  const marker = menu?.marker ? project.markers?.find((m) => m.id === menu.id) : null
  const context = menu && !marker ? byId(project, menu.id) : undefined
  const lane = context && trackOf(project, context.id)
  const hasCut = context && lane === 'clips' && project.clips.some((c) => adjacent(c, context))
  const canHear = context && !isTitle(context) && mediaMap.get(context.mediaId)?.hasAudio
  const menuItems =
    4 +
    (lane === 'clips' || lane === 'overlays' ? 2 : 0) +
    (canHear ? (lane === 'audio' ? 1 : 2) : 0) +
    (hasCut ? 1 : 0)
  const menuHeight = marker ? 116 : menuItems * 32 + 16
  const percent = (Math.log(scale / min) / Math.log(max / min)) * 100
  return (
    <section
      className={'tl-root' + (blade ? ' tl-blade' : '')}
      aria-label="Timeline"
      style={{ '--tl-label-width': gutter + 'px' } as CSSProperties}
    >
      <div className="tl-toolbar">
        <Tool label={'Undo (' + command + 'Z)'} disabled={!canUndo} onClick={() => action('undo')}>
          <Undo2 />
        </Tool>
        <Tool label={'Redo (' + command + '⇧Z)'} disabled={!canRedo} onClick={() => action('redo')}>
          <Redo2 />
        </Tool>
        <i />
        <Tool label="Select (V)" pressed={!blade} onClick={() => setBlade(false)}>
          <MousePointer2 fill="currentColor" />
        </Tool>
        <Tool label="Blade (B)" pressed={blade} onClick={() => setBlade(true)}>
          <Scissors />
        </Tool>
        <i />
        <Tool label="Split at playhead (S)" onClick={() => action('split')} disabled={!length}>
          <SquareSplitHorizontal />
        </Tool>
        <Tool
          label={'Duplicate (' + command + 'D)'}
          disabled={!selectedItem}
          onClick={() => action('duplicate')}
        >
          <CopyPlus />
        </Tool>
        <Tool label="Delete" disabled={!selectedItem} onClick={() => action('delete')}>
          <Trash2 />
        </Tool>
        <i />
        <Tool label="Add marker (M)" disabled={!length} onClick={() => action('marker')}>
          <BookmarkPlus />
        </Tool>
        <Tool label="Snapping (N)" pressed={snap} onClick={() => setSnap(!snap)}>
          <Magnet />
        </Tool>
        <div className="tl-spacer" />
        <Tool label="Zoom out (−)" disabled={scale <= min} onClick={() => magnify(scale / 1.36)}>
          <Minus />
        </Tool>
        <input
          type="range"
          min={0}
          max={100}
          step=".1"
          value={percent}
          className="tl-zoom"
          aria-label="Timeline zoom"
          style={{ '--tl-zoom': percent + '%' } as CSSProperties}
          onChange={(e) => magnify(min * Math.pow(max / min, +e.target.value / 100))}
        />
        <Tool label="Zoom in (+)" disabled={scale >= max} onClick={() => magnify(scale * 1.36)}>
          <Plus />
        </Tool>
        <i />
        <Tool label="Zoom to fit (⇧Z)" onClick={fitAll}>
          <FoldHorizontal />
        </Tool>
      </div>
      <div
        className="tl-scroll"
        ref={scroller}
        onDragLeave={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setGuide(null)
        }}
      >
        <div className="tl-content" style={{ width: span + gutter }}>
          <div className="tl-ruler">
            <div className="tl-corner">
              <TimeField time={time} fps={project.fps} seek={seek} />
            </div>
            <div className="tl-scale" style={{ left: gutter }} onPointerDown={(e) => scrub(e)}>
              <Ruler scale={scale} scroll={view.left} width={width} fps={project.fps} />
              {project.markers?.map((m) => (
                <button
                  key={m.id}
                  title={m.label + ' · ' + timecode(m.time, project.fps)}
                  className="tl-marker"
                  style={{ left: INSET + m.time * scale }}
                  onPointerDown={(e) => markerGesture(e, m)}
                  onContextMenu={(e) => {
                    e.preventDefault()
                    setMenu({ x: e.clientX, y: e.clientY, id: m.id, at: m.time, marker: true })
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') seek(m.time)
                  }}
                />
              ))}
              <div className="tl-head" style={{ left: INSET + time * scale }} />
              {guide && (
                <div
                  className="tl-guide-label"
                  style={{
                    left: INSET + guide.time * scale,
                    transform:
                      guide.time * scale - view.left > width - 150
                        ? 'translateX(calc(-100% + 8px))'
                        : undefined
                  }}
                >
                  {guide.text ?? timecode(guide.time, project.fps)}
                </div>
              )}
            </div>
          </div>
          {rows.map(renderRow)}
          <div className="tl-line" style={{ left: position(time) }} />
          {guide && <div className="tl-line tl-guide" style={{ left: position(guide.time) }} />}
        </div>
      </div>
      {menu && (context || marker) && (
        <div
          className="tl-menu"
          role="menu"
          style={{
            left: Math.min(window.innerWidth - 215, menu.x),
            top: Math.max(4, Math.min(window.innerHeight - menuHeight, menu.y))
          }}
          onPointerDown={(e) => e.stopPropagation()}
          onKeyDown={(e) => {
            if (e.key === 'Escape') setMenu(null)
          }}
          onClick={(e) => {
            if ((e.target as Element).closest('button:not([type=submit])')) setMenu(null)
          }}
        >
          {marker ? (
            <form
              onSubmit={(e) => {
                e.preventDefault()
                const label = new FormData(e.currentTarget).get('label')?.toString().trim()
                if (label)
                  change({
                    ...project,
                    markers: project.markers?.map((m) => (m.id === marker.id ? { ...m, label } : m))
                  })
                setMenu(null)
              }}
            >
              <input
                aria-label="Marker name"
                name="label"
                defaultValue={marker.label}
                autoFocus
                onFocus={(e) => e.target.select()}
              />
              <button type="submit">
                <BookmarkPlus />
                Save label
              </button>
              <button
                type="button"
                onClick={() =>
                  change({ ...project, markers: project.markers?.filter((m) => m.id !== marker.id) })
                }
              >
                <Trash2 />
                Remove marker
              </button>
            </form>
          ) : (
            <>
              <button onClick={() => seek(byId(project, menu.id)?.start ?? 0)}>
                <MousePointer2 />
                Go to start
              </button>
              <button onClick={() => action('split', menu.id, menu.at)}>
                <Scissors />
                Split here
              </button>
              <button onClick={() => action('duplicate', menu.id)}>
                <CopyPlus />
                Duplicate
              </button>
              {context && !isTitle(context) && (
                <>
                  {hasCut && (
                    <button onClick={() => action('transition', menu.id)}>
                      <Blend />
                      {context.transition ? 'Edit transition' : 'Add transition'}
                    </button>
                  )}
                  {(lane === 'clips' || lane === 'overlays') && (
                    <button onClick={() => moveLayer(context, lane === 'overlays')}>
                      <Layers />
                      {lane === 'clips' ? 'Move to overlay' : 'Insert on main track'}
                    </button>
                  )}
                  {lane === 'overlays' && (
                    <button onClick={() => action('front', menu.id)}>
                      <Layers />
                      Bring to front
                    </button>
                  )}
                  {canHear && (
                    <button
                      onClick={() => change(changeItem(project, context.id, { muted: !context.muted }))}
                    >
                      {context.muted ? <Volume2 /> : <VolumeX />}
                      {context.muted ? 'Unmute clip' : 'Mute clip'}
                    </button>
                  )}
                  {canHear && lane !== 'audio' && (
                    <button onClick={() => action('detach', menu.id)}>
                      <AudioLines />
                      Detach audio
                    </button>
                  )}
                </>
              )}
              {lane === 'clips' && (
                <button onClick={() => action('ripple', menu.id)}>
                  <FoldHorizontal />
                  Ripple delete
                </button>
              )}
              <button onClick={() => action('delete', menu.id)}>
                <Trash2 />
                Delete
              </button>
            </>
          )}
        </div>
      )}
    </section>
  )
}
