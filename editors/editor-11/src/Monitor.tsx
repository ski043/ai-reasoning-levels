import { useLayoutEffect, useRef, useState } from 'react'
import {
  ChevronDown,
  Maximize,
  Minimize,
  Pause,
  Play,
  Proportions,
  Repeat2,
  Scan,
  SkipBack,
  SkipForward,
  StepBack,
  StepForward,
  Volume2,
  VolumeX,
  UploadCloud,
  Camera,
} from 'lucide-react'
import {
  audible,
  clamp,
  contains,
  drawLayer,
  gainAt,
  geometry,
  offset,
  playbackClips,
  shiftAt,
  timeAt,
  titleBitmap,
  visible,
} from '../shared/edit.js'
import {
  asset,
  clock,
  replace,
  s,
  snap,
  uid,
  useStudio,
  useTime,
  type Item,
  type Lane,
  type Choice,
} from './model'
type Source = {
  el: HTMLVideoElement | HTMLImageElement
  gain?: GainNode
  last: number
  failed?: boolean
  hold?: boolean
  poster?: HTMLImageElement
  strip?: HTMLImageElement
  scrub?: HTMLCanvasElement
}
type Box = { x: number; y: number; w: number; h: number; angle: number; choice: Choice }
const makeCanvas = (w: number, h: number) =>
  Object.assign(document.createElement('canvas'), { width: w, height: h })
class Monitor {
  cache = new Map<string, Source>()
  titles = new Map<string, { signature: string; bitmap: ReturnType<typeof titleBitmap> }>()
  audio?: AudioContext
  canvas: HTMLCanvasElement
  frame = 0
  anchor = 0
  boxes: Box[] = []
  editBox: HTMLDivElement
  waiting = false
  clips?: Item[]
  cachedItems: Item[] = []
  lastTime = -1
  stage: HTMLElement
  destroyed = false
  constructor(canvas: HTMLCanvasElement, edit: HTMLDivElement) {
    this.canvas = canvas
    this.editBox = edit
    this.stage = canvas.parentElement!
    s.onSeek = this.reset
    s.playMedia = this.start
    this.loadFonts()
    this.reset()
  }
  async loadFonts() {
    await Promise.all(
      ['Modern', 'Light', 'Condensed', 'Serif', 'Marker'].map((font) =>
        document.fonts.load('24px Vela' + font),
      ),
    )
    this.titles.clear()
    this.request()
  }
  start = () => {
    if (!this.audio) this.audio = new AudioContext()
    void this.audio.resume()
    this.reset()
  }
  reset = () => {
    this.anchor = performance.now() - (1000 * s.time) / s.speed
    this.waiting = false
    this.request()
  }
  request = () => {
    if (!this.frame && !this.destroyed) this.frame = requestAnimationFrame(this.paint)
  }
  source(item: Item, lane: Lane) {
    const key = item.id + ':' + item.mediaId
    const media = s.assets.get(item.mediaId!)
    if (!media) return
    let record = this.cache.get(key)
    if (!record) {
      const el = media.type === 'image' ? new Image() : document.createElement('video')
      if (el instanceof HTMLVideoElement) {
        el.preload = 'auto'
        el.playsInline = true
        el.onloadedmetadata = () => this.request()
        el.onloadeddata = () => this.request()
        el.onseeked = () => this.request()
        el.oncanplay = () => this.request()
      } else el.onload = () => this.request()
      const source: Source = { el, last: 0 }
      record = source
      this.cache.set(key, source)
      if (media.type === 'video' && lane !== 'audio') {
        source.poster = new Image()
        source.strip = new Image()
        source.poster.onload = source.strip.onload = () => this.request()
        source.poster.src = asset(media.id, 'poster')
        source.strip.src = asset(media.id, 'strip')
      }
      el.onerror = () => {
        if (!this.cache.has(key)) return
        if (!el.src.endsWith('/proxy')) {
          el.src = asset(media.id, 'proxy')
          return
        }
        source.failed = true
        this.request()
        s.toast('Could not preview ' + media.name + '. Try importing it again.')
      }
      el.src = asset(media.id)
    }
    const { el } = record
    record.last = performance.now()
    const active = contains(item, s.time)
    if (el instanceof HTMLVideoElement) {
      const rate = (item.speed ?? 1) * s.speed
      if (el.playbackRate !== rate) el.playbackRate = rate
      const pos = clamp(
        timeAt(item, s.time),
        item.in!,
        Math.max(item.in!, Math.min(item.out!, media.duration!) - 0.001),
      )
      record.hold = timeAt(item, s.time) >= media.duration!
      const diff = Math.abs(el.currentTime - pos)
      const tolerance = s.playing && active && !el.paused ? 0.09 * Math.max(rate, 1) : 0.001
      if (el.readyState >= 1 && diff > tolerance && !el.seeking) {
        try {
          el.currentTime = pos
        } catch {}
      }
      if (media.hasAudio && this.audio && !record.gain) {
        const gain = this.audio.createGain()
        this.audio.createMediaElementSource(el).connect(gain).connect(this.audio.destination)
        record.gain = gain
      }
      const mute = !!record.hold || !active || !audible(s.p, lane, item) || s.quiet || !media.hasAudio
      el.muted = mute
      if (record.gain)
        record.gain.gain.setTargetAtTime(
          mute ? 0 : item.volume! * gainAt(item, s.time),
          this.audio!.currentTime,
          0.006,
        )
    }
    return record
  }
  clean(key: string, record: Source) {
    this.cache.delete(key)
    record.gain?.disconnect()
    if (record.el instanceof HTMLVideoElement) {
      record.el.pause()
      record.el.removeAttribute('src')
      record.el.load()
    }
  }
  destroy() {
    this.destroyed = true
    cancelAnimationFrame(this.frame)
    for (const [k, r] of this.cache) this.clean(k, r)
    void this.audio?.close()
  }
  paint = () => {
    this.frame = 0
    const now = performance.now(),
      p = s.p
    if (s.playing) {
      if (!this.waiting) {
        const target = ((now - this.anchor) * s.speed) / 1000
        if (target >= s.total) {
          if (s.loop) s.seek(0, true)
          else {
            s.setTime(s.total)
            s.pause()
          }
        } else s.setTime(target)
      } else this.anchor = now - (s.time * 1000) / s.speed
    }
    const t = s.time >= s.total ? Math.max(0, s.total - 0.0001) : s.time
    const active = new Set<Source>()
    const layers: {
      source: CanvasImageSource
      item: Item
      lane: Lane
      w: number
      h: number
      tw?: number
      th?: number
    }[] = []
    let ready = true
    if (p.clips !== this.clips) {
      this.clips = p.clips
      this.cachedItems = playbackClips(p)
    }
    for (const lane of ['clips', 'overlays', 'audio'] as Lane[]) {
      for (const item of lane === 'clips' ? this.cachedItems : p[lane]) {
        if (
          !visible(p, lane, item) ||
          item.start > t + 1.2 ||
          item.start + (item.out! - item.in!) / (item.speed ?? 1) < t - 1e-7
        )
          continue
        const r = this.source(item, lane)
        if (!r || !contains(item, t)) continue
        const el = r.el
        active.add(r)
        const m = s.assets.get(item.mediaId!)!
        const pending =
          el instanceof HTMLVideoElement ? el.readyState < 2 || el.seeking : !el.complete || !el.naturalWidth
        if (pending && !r.failed && (lane !== 'audio' || s.playing)) ready = false
        if (lane === 'audio') continue
        let source: CanvasImageSource = el
        if (pending) {
          if (r.strip?.naturalWidth) {
            const pos = Math.min(23, Math.max(0, Math.floor((timeAt(item, t) / m.duration!) * 24)))
            r.scrub ??= makeCanvas(160, 90)
            r.scrub
              .getContext('2d')!
              .drawImage(r.strip, (pos % 6) * 160, Math.floor(pos / 6) * 90, 160, 90, 0, 0, 160, 90)
            source = r.scrub
          } else if (r.poster?.naturalWidth) source = r.poster
          else continue
        }
        const { w, h } = geometry(p, item, m)
        layers.push({ source, item, lane, w, h })
      }
    }
    for (const [k, r] of this.cache) {
      const el = r.el
      if (el instanceof HTMLVideoElement) {
        if (s.playing && ready && active.has(r) && !r.hold) {
          if (el.paused && !el.ended) el.play().catch(() => {})
        } else if (!el.paused) el.pause()
      }
      if (!active.has(r) && (now - r.last > 2400 || this.cache.size > 14)) this.clean(k, r)
    }
    if (s.playing) this.request()
    const wasWaiting = this.waiting
    this.waiting = !ready
    this.stage.classList.toggle('preparing', !ready)
    // Browser decoders handle playback. Repaint the compositor at the output
    // frame rate, but continue to update mixer gains on every animation tick.
    const frame = Math.floor(t * p.fps)
    if (s.playing && ready && !wasWaiting && frame === this.lastTime) return
    this.lastTime = s.playing ? frame : -1
    for (const item of p.titles) {
      if (!contains(item, t) || !visible(p, 'titles', item)) continue
      const signature = JSON.stringify([item, p.height])
      let entry = this.titles.get(item.id)
      try {
        if (!entry || entry.signature !== signature) {
          entry = { signature, bitmap: titleBitmap(p, item, makeCanvas) }
          this.titles.set(item.id, entry)
          if (this.titles.size > 42) this.titles.delete(this.titles.keys().next().value!)
        }
        layers.push({ ...entry.bitmap, source: entry.bitmap.canvas, item, lane: 'titles' })
      } catch {}
    }
    const canvas = this.canvas
    const r = Math.min(1, 1920 / Math.max(p.width, p.height))
    if (canvas.width !== Math.round(p.width * r) || canvas.height !== Math.round(p.height * r)) {
      canvas.width = Math.round(p.width * r)
      canvas.height = Math.round(p.height * r)
    }
    const ctx = canvas.getContext('2d', { alpha: false })!
    ctx.setTransform(r, 0, 0, r, 0, 0)
    ctx.fillStyle = '#000'
    ctx.fillRect(0, 0, p.width, p.height)
    this.boxes = []
    for (const { item, lane, source, w, h, tw, th } of layers) {
      drawLayer(ctx, source, p, item, t, w, h)
      const [dx, dy] = offset(item, p.width, p.height),
        u = Math.pow(Math.max(0, 1 - (t - item.start) / 0.55), 3)
      this.boxes.push({
        x: (item.x ?? 0.5) * p.width + dx * u + shiftAt(item, t, p.width),
        y: (item.y ?? 0.5) * p.height + dy * u,
        w: tw ?? w,
        h: th ?? h,
        angle: ((item.rotation ?? 0) * Math.PI) / 180,
        choice: { lane, id: item.id },
      })
    }
    const b = this.boxes.find((b) => b.choice.id === s.selected?.id)
    const box = this.editBox
    box.style.display = b && b.choice.lane !== 'clips' && !s.playing && !s.locked ? 'block' : 'none'
    if (b)
      Object.assign(box.style, {
        left: (b.x / p.width) * 100 + '%',
        top: (b.y / p.height) * 100 + '%',
        width: (b.w / p.width) * 100 + '%',
        height: (b.h / p.height) * 100 + '%',
        transform: 'translate(-50%,-50%) rotate(' + b.angle + 'rad)',
      })
  }
}

function Timecode() {
  const t = useTime()
  const [draft, setDraft] = useState<string | null>(null)
  if (draft != null)
    return (
      <input
        className="time-input"
        aria-label="Jump to time"
        autoFocus
        value={draft}
        onFocus={(e) => e.target.select()}
        onChange={(e) => setDraft(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Escape') setDraft(null)
          if (e.key === 'Enter') e.currentTarget.blur()
        }}
        onBlur={() => {
          const parts = draft.split(':').map(Number)
          const frames = parts.length >= 3 ? parts.pop()! : 0
          const seconds = parts.reduce((time, n) => time * 60 + n, 0) + frames / s.p.fps
          if (Number.isFinite(seconds)) s.seek(seconds, true)
          setDraft(null)
        }}
      />
    )
  return (
    <button
      className="timecode"
      title="Jump to time (minutes:seconds:frames)"
      onClick={() => {
        s.pause()
        setDraft(clock(t, s.p.fps))
      }}
    >
      <b>{clock(t, s.p.fps)}</b>
      <span>/</span>
      {clock(s.total, s.p.fps)}
    </button>
  )
}
export function Preview() {
  const { p } = useStudio()
  const wrap = useRef<HTMLDivElement>(null),
    stage = useRef<HTMLDivElement>(null),
    canvas = useRef<HTMLCanvasElement>(null),
    outline = useRef<HTMLDivElement>(null),
    engine = useRef<Monitor | null>(null)
  const [fullscreen, setFull] = useState(false)
  const [edit, setEdit] = useState<string | null>(null)
  const [scale, setScale] = useState(0)
  const [bounds, setBounds] = useState({ width: 0, height: 0 })
  const editing = p.titles.find((i) => i.id === edit)
  useLayoutEffect(() => {
    const m = new Monitor(canvas.current!, outline.current!)
    engine.current = m
    const ro = new ResizeObserver(([entry]) => setBounds(entry.contentRect))
    ro.observe(stage.current!)
    s.fullScreen = () =>
      document.fullscreenElement ? void document.exitFullscreen() : void wrap.current?.requestFullscreen()
    const toggle = () => setFull(!!document.fullscreenElement)
    document.addEventListener('fullscreenchange', toggle)
    return () => {
      m.destroy()
      ro.disconnect()
      document.removeEventListener('fullscreenchange', toggle)
    }
  }, [])
  useLayoutEffect(() => {
    engine.current?.request()
  })
  const ratio = Math.min(bounds.width / p.width, bounds.height / p.height)
  const zoom = scale || ratio
  function down(e: React.PointerEvent, resize = false) {
    if (e.button !== 0 || !s.total || edit) return
    const r = canvas.current!.getBoundingClientRect(),
      x = ((e.clientX - r.left) / r.width) * p.width,
      y = ((e.clientY - r.top) / r.height) * p.height
    const target = engine.current?.boxes
      .slice()
      .reverse()
      .find((b) => {
        if (resize) return b.choice.id === s.selected?.id
        const u = x - b.x,
          v = y - b.y,
          a = Math.cos(b.angle),
          d = Math.sin(b.angle)
        return Math.abs(u * a + v * d) <= b.w / 2 + 10 && Math.abs(v * a - u * d) <= b.h / 2 + 8
      })
    s.pause()
    s.select(target?.choice ?? null)
    if (!target || s.locked) return
    const { lane } = target.choice,
      i = s.current!,
      key = uid()
    const pointer = (ev: PointerEvent) => {
      let dx = (ev.clientX - e.clientX) / r.width,
        dy = (ev.clientY - e.clientY) / r.height
      if (resize) {
        const ratio =
          Math.hypot(x - target.x + dx * p.width, y - target.y + dy * p.height) /
          Math.max(1, Math.hypot(x - target.x, y - target.y))
        s.change(
          lane === 'titles'
            ? { size: clamp(i.size! * ratio, 0.01, 1) }
            : { scale: clamp((i.scale ?? 1) * ratio, 0.05, 4) },
          key,
        )
      } else {
        const pos = (v: number) =>
          Math.abs(v - 0.5) < 0.009 && !ev.altKey
            ? 0.5
            : clamp(v, lane === 'titles' ? 0 : -1, lane === 'titles' ? 1 : 2)
        s.change({ x: pos((i.x ?? 0.5) + dx), y: pos((i.y ?? 0.5) + dy) }, key)
      }
    }
    window.addEventListener('pointermove', pointer)
    window.addEventListener('pointerup', () => window.removeEventListener('pointermove', pointer), {
      once: true,
    })
  }
  const aspect =
    (
      [
        ['16:9', 16 / 9],
        ['9:16', 9 / 16],
        ['4:3', 4 / 3],
        ['1:1', 1],
        ['4:5', 0.8],
      ] as const
    ).find(([, value]) => Math.abs(value - p.width / p.height) < 0.001)?.[0] ?? 'Custom'
  return (
    <section className="monitor panel" ref={wrap}>
      <div className="monitor-tools">
        <button title="Project size and frame rate" onClick={() => s.show('settings')}>
          <Proportions />
          {aspect}
          <ChevronDown size={13} />
        </button>
        <div className="flex-end">
          <button
            title="Save current frame as PNG"
            disabled={!s.total}
            onClick={() => {
              const a = document.createElement('a')
              a.href = canvas.current!.toDataURL()
              a.download = p.name + ' ' + clock(s.time, p.fps).replaceAll(':', '-') + '.png'
              a.click()
            }}
          >
            <Camera />
          </button>
          <button
            title="Safe area guides"
            className={s.guides ? 'active' : ''}
            onClick={() => {
              s.guides = !s.guides
              s.update()
            }}
          >
            <Scan />
          </button>
          <label className="select-plain">
            {!scale ? 'Fit' : scale * 100 + '%'} <ChevronDown size={13} />
            <select aria-label="Preview zoom" value={scale} onChange={(e) => setScale(+e.target.value)}>
              {[0, 0.25, 0.5, 1, 2].map((n) => (
                <option key={n} value={n}>
                  {n ? n * 100 + '%' : 'Fit'}
                </option>
              ))}
            </select>
          </label>
        </div>
      </div>
      <div ref={stage} className="stage">
        <div className="stage-scroll">
          <div className="picture" style={{ width: p.width * zoom, height: p.height * zoom }}>
            <canvas
              ref={canvas}
              onPointerDown={(e) => down(e)}
              onDoubleClick={() => {
                if (s.selected?.lane === 'titles' && !s.current?.shape && !s.locked) setEdit(s.selected.id)
              }}
            />
            {s.guides && <div className="safe-area" />}
            <div className="bounds" ref={outline}>
              {['nw', 'ne', 'sw', 'se'].map((pos) => (
                <b key={pos} className={pos} onPointerDown={(e) => down(e, true)} />
              ))}
            </div>
            {editing && (
              <textarea
                className="edit-on-screen"
                autoFocus
                defaultValue={editing.text}
                style={{
                  left: editing.x! * 100 + '%',
                  top: editing.y! * 100 + '%',
                  fontSize: Math.max(16, editing.size! * zoom * p.height),
                  fontFamily: 'Vela' + editing.font,
                  color: editing.color,
                }}
                onFocus={(e) => e.target.select()}
                onBlur={(e) => {
                  if (e.target.value.trim())
                    s.commit(replace(p, 'titles', { ...editing, text: e.target.value }))
                  setEdit(null)
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Escape') {
                    e.currentTarget.value = editing.text!
                    e.currentTarget.blur()
                  } else if (e.key === 'Enter' && !e.shiftKey) e.currentTarget.blur()
                }}
              />
            )}
            {!s.total && (
              <button className="empty-preview" onClick={() => s.openFile?.()}>
                <UploadCloud size={32} /> Import media to start
              </button>
            )}
          </div>
        </div>
      </div>
      <div className="transport">
        <Timecode />
        <div className="transport-main">
          <button title="Go to beginning (Home)" onClick={() => s.seek(0, true)}>
            <SkipBack fill="currentColor" />
          </button>
          <button
            title="Previous frame (←)"
            onClick={() => {
              s.pause()
              s.seek(snap(s.time - 1 / p.fps, p.fps), true)
            }}
          >
            <StepBack fill="currentColor" />
          </button>
          <button className="play" title={s.playing ? 'Pause (Space)' : 'Play (Space)'} onClick={s.toggle}>
            {s.playing ? <Pause fill="currentColor" size={23} /> : <Play fill="currentColor" size={23} />}
          </button>
          <button
            title="Next frame (→)"
            onClick={() => {
              s.pause()
              s.seek(snap(s.time + 1 / p.fps, p.fps), true)
            }}
          >
            <StepForward fill="currentColor" />
          </button>
          <button title="Go to end (End)" onClick={() => s.seek(s.total, true)}>
            <SkipForward fill="currentColor" />
          </button>
        </div>
        <div className="flex-end">
          <button
            title="Loop playback"
            className={s.loop ? 'active' : ''}
            onClick={() => {
              s.loop = !s.loop
              s.update()
            }}
          >
            <Repeat2 />
          </button>
          <button
            title={s.quiet ? 'Unmute preview' : 'Mute preview'}
            onClick={() => {
              s.quiet = !s.quiet
              s.update()
            }}
          >
            {s.quiet ? <VolumeX /> : <Volume2 />}
          </button>
          <button title="Fullscreen (F)" onClick={() => s.fullScreen?.()}>
            {fullscreen ? <Minimize /> : <Maximize />}
          </button>
        </div>
      </div>
    </section>
  )
}
