import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import {
  ChevronDown,
  ChevronFirst,
  ChevronLast,
  Expand,
  Frame,
  Maximize,
  Minimize,
  Pause,
  Play,
  Repeat,
  StepBack,
  StepForward,
  Volume2,
  VolumeX
} from 'lucide-react'
import {
  active,
  byId,
  changeItem,
  clamp,
  end,
  fade,
  isTitle,
  projectDuration,
  sorted,
  timecode,
  uid,
  type Clip,
  type Media,
  type Project,
  type Title
} from './model'
import { transitionPlan, transitionFrame } from '../server/transitions.mjs'
import { drawTitle, measureTitle, fonts } from '../server/title.mjs'
import { fileURL } from './api'

let audio: AudioContext | undefined
export function unlockSound() {
  if (!audio) audio = new AudioContext()
  if (audio.state === 'suspended') void audio.resume()
}
type NodeEntry = {
  el: HTMLMediaElement | HTMLImageElement
  gain?: GainNode
  last: number
  key: string
  failed?: boolean
  poster?: HTMLImageElement
}
function stopEntry(entry: NodeEntry) {
  const el = entry.el
  entry.gain?.disconnect()
  el.onload = el.onerror = null
  if (el instanceof HTMLMediaElement) {
    el.onloadedmetadata = el.onseeked = el.onloadeddata = null
    el.pause()
    el.removeAttribute('src')
    el.load()
  }
}
function syncMedia(
  entry: NodeEntry,
  clip: Clip,
  media: Media,
  t: number,
  play: boolean,
  volume: number,
  sourceTime: number
) {
  const el = entry.el
  if (!(el instanceof HTMLMediaElement)) return
  const speed = clip.speed ?? 1
  const desired = clamp(sourceTime, 0, Math.max(0, (media.duration ?? 0) - 0.001))
  if (!play && !el.paused) el.pause()
  if (el.playbackRate !== speed) el.playbackRate = speed
  if (
    el.readyState >= 1 &&
    Math.abs(el.currentTime - desired) > (play && !el.paused ? 0.115 * speed + 0.028 : 0.003)
  ) {
    if (!el.seeking || !play) el.currentTime = desired
  }
  if (media.hasAudio && audio && !entry.gain) {
    el.volume = 1
    entry.gain = audio.createGain()
    audio.createMediaElementSource(el).connect(entry.gain).connect(audio.destination)
  }
  const level = media.hasAudio && !clip.muted ? volume * clip.volume * fade(clip, t) : 0
  if (entry.gain && audio) entry.gain.gain.setTargetAtTime(level, audio.currentTime, 0.008)
  else el.volume = Math.min(1, level)
  if (play && el.paused && !el.ended) void el.play().catch(() => {})
}
export function useTransport(p: Project, initialTime: number) {
  const [time, setTime] = useState(initialTime),
    [playing, setPlaying] = useState(false),
    [loop, setLoop] = useState(false)
  const clock = useRef(initialTime),
    total = useMemo(() => projectDuration(p), [p])
  function seek(t: number, limit = total) {
    setPlaying(false)
    setTime((clock.current = clamp(t, 0, limit)))
  }
  function playFrom(t: number) {
    if (!total || t >= total) return
    unlockSound()
    setTime((clock.current = t))
    setPlaying(true)
  }
  function toggle() {
    if (playing) setPlaying(false)
    else playFrom(clock.current >= total ? 0 : clock.current)
  }
  function step(by: number) {
    seek((Math.round(time * p.fps) + by) / p.fps)
  }
  useEffect(() => {
    if (clock.current > total) seek(total)
    if (!playing) return
    const anchor = performance.now() / 1000 - clock.current
    let frame = 0
    function update(now: number) {
      let t = now / 1000 - anchor
      if (t >= total) {
        if (!loop || total === 0) {
          seek(total)
          return
        }
        t = t % total
      }
      // One presentation update per frame, independent of monitor refresh rate.
      const rate = Math.max(30, p.fps)
      setTime((clock.current = Math.floor(Math.max(0, t) * rate) / rate))
      frame = requestAnimationFrame(update)
    }
    frame = requestAnimationFrame(update)
    return () => cancelAnimationFrame(frame)
  }, [playing, loop, total, p.fps])
  return { time, playing, toggle, playFrom, seek, step, loop, setLoop, total, pause: () => setPlaying(false) }
}
type Props = {
  project: Project
  media: Media[]
  transport: ReturnType<typeof useTransport>
  selected: string | null
  select: (id: string | null) => void
  change: (p: Project, group?: string) => void
  settings: () => void
  volume: number
  setVolume: (v: number) => void
}
export default function Player({
  project: p,
  media,
  transport,
  selected,
  select,
  change,
  settings,
  volume,
  setVolume
}: Props) {
  const { time, playing, toggle, seek, step, loop, setLoop, total, pause } = transport
  const t = total > 0 && time >= total ? Math.max(0, total - 0.5 / p.fps) : time
  const [guides, setGuides] = useState(false),
    [expanded, setExpanded] = useState(false)
  const [editing, setEditing] = useState<string | null>(null),
    [dragging, setDragging] = useState(false)
  const [busy, setBusy] = useState('')
  const nodes = useRef(new Map<string, NodeEntry>()),
    canvas = useRef<HTMLCanvasElement>(null),
    shell = useRef<HTMLDivElement>(null)
  const [refresh, setRefresh] = useState(0),
    repaint = () => setRefresh((v) => v + 1)
  const previousVolume = useRef(1)
  const { width: w, height: h } = p
  const ratio = Math.min(1, 1920 / Math.max(w, h))
  const item = byId(p, selected)
  const title = item && isTitle(item) && active(item, t) ? item : null
  const plan = useMemo(() => transitionPlan(p.clips), [p.clips])
  const video = useMemo(() => [...sorted(p.clips), ...(p.overlays ?? [])], [p.clips, p.overlays])
  const sources = useMemo(() => new Map(media.map((m) => [m.id, m])), [media])
  const clips = useMemo(
    () => [...video, ...p.audio].filter((c) => sources.has(c.mediaId)),
    [video, p.audio, sources]
  )
  const buffer = useRef<HTMLCanvasElement | null>(null)
  const draw = () => {
    const screen = canvas.current?.getContext('2d', { alpha: false })
    if (!screen) return
    screen.setTransform(ratio, 0, 0, ratio, 0, 0)
    let waiting = '',
      allReady = true
    const drawables: {
      clip: Clip
      el: HTMLImageElement | HTMLVideoElement
      m: Media
      fx: ReturnType<typeof transitionFrame>
    }[] = []
    const now = performance.now()
    const playingIds = new Set<string>()
    let warm = 0
    for (const clip of clips) {
      if (
        end(clip) <= t ||
        clip.start > t + (playing ? 1.5 : 0.4) + (plan.get(clip.id)?.incoming?.duration ?? 0)
      )
        continue
      const fx = transitionFrame(plan, clip, t),
        on = fx.active,
        m = sources.get(clip.mediaId)!
      if (!on && ++warm > 4) continue
      const visual = !p.audio.includes(clip)
      let node = nodes.current.get(clip.id)
      if (!node || node.key !== clip.mediaId) {
        if (node) stopEntry(node)
        const el = m.type === 'image' ? new Image() : document.createElement(visual ? 'video' : 'audio')
        node = { el, key: clip.mediaId, last: now }
        if (el instanceof HTMLMediaElement) {
          el.preload = 'auto'
          el.onseeked = el.onloadedmetadata = el.onloadeddata = repaint
          if (el instanceof HTMLVideoElement) {
            el.playsInline = true
            node.poster = new Image()
            node.poster.onload = repaint
            node.poster.src = fileURL(m.id, 'thumb')
          }
        } else el.onload = repaint
        const entry = node
        el.onerror = () => {
          entry.failed = true
          repaint()
        }
        el.src = fileURL(m.id)
        nodes.current.set(clip.id, node)
      }
      node.last = now
      syncMedia(node, clip, m, t, playing && on && !fx.held, volume * fx.gain, fx.sourceTime)
      if (!on) continue
      playingIds.add(clip.id)
      const el = node.el
      if (node.failed) {
        waiting = 'Preview unavailable for ' + m.name
        continue
      }
      if (el instanceof HTMLImageElement ? !el.naturalWidth : el.readyState < 2) {
        if (visual && node.poster?.naturalWidth && !(el instanceof HTMLMediaElement && el.seeking)) {
          drawables.push({ el: node.poster, clip, m, fx })
        } else if (visual) allReady = false
        if (!el.src || !(el instanceof HTMLMediaElement && el.seeking)) waiting = 'Preparing preview…'
        continue
      }
      if (visual && (el instanceof HTMLImageElement || el instanceof HTMLVideoElement))
        drawables.push({ el, clip, m, fx })
    }
    for (const [key, node] of nodes.current) {
      if (!playingIds.has(key) && node.el instanceof HTMLMediaElement && !node.el.paused) node.el.pause()
      if (now - node.last > 15000 || (nodes.current.size > 12 && now !== node.last)) {
        stopEntry(node)
        nodes.current.delete(key)
      }
    }
    if (waiting !== busy) setBusy(waiting)
    if (!allReady && !waiting) return
    screen.fillStyle = '#000'
    screen.fillRect(0, 0, w, h)
    for (const { el, clip, m, fx } of drawables) {
      let ctx = screen
      if (fx.preroll) {
        const layer = (buffer.current ??= document.createElement('canvas'))
        if (layer.width !== screen.canvas.width || layer.height !== screen.canvas.height) {
          layer.width = screen.canvas.width
          layer.height = screen.canvas.height
        }
        ctx = layer.getContext('2d', { alpha: false })!
        ctx.setTransform(ratio, 0, 0, ratio, 0, 0)
        ctx.fillStyle = '#000'
        ctx.fillRect(0, 0, w, h)
      }
      ctx.save()
      const scale = Math.min(w / m.width!, h / m.height!) * (clip.scale ?? 1)
      ctx.translate((clip.x ?? 0.5) * w, (clip.y ?? 0.5) * h)
      ctx.rotate(((clip.rotation ?? 0) * Math.PI) / 180)
      ctx.scale(clip.flipX ? -scale : scale, scale)
      ctx.globalAlpha = (clip.opacity ?? 1) * fade(clip, t) * (fx.preroll ? 1 : fx.alpha)
      if ((clip.brightness ?? 1) !== 1 || (clip.contrast ?? 1) !== 1 || (clip.saturation ?? 1) !== 1)
        ctx.filter =
          'brightness(' +
          (clip.brightness ?? 1) +
          ') contrast(' +
          (clip.contrast ?? 1) +
          ') saturate(' +
          (clip.saturation ?? 1) +
          ')'
      ctx.drawImage(el, -m.width! / 2, -m.height! / 2, m.width!, m.height!)
      ctx.restore()
      if (fx.preroll) {
        screen.save()
        screen.globalAlpha = fx.alpha
        screen.beginPath()
        screen.rect(0, 0, w * fx.wipe, h)
        screen.clip()
        screen.drawImage(ctx.canvas, 0, 0, w, h)
        screen.restore()
      }
    }
    const ctx = screen
    for (const i of p.titles)
      if (active(i, t) && i.id !== editing) {
        ctx.save()
        ctx.globalAlpha = fade(i, t)
        drawTitle(ctx, i, w, h)
        ctx.restore()
      }
  }
  useLayoutEffect(draw, [p, media, time, playing, refresh, editing, volume])
  useEffect(() => {
    const map = nodes.current
    for (const font of fonts)
      for (const style of ['normal', 'italic'])
        for (const weight of [400, 700])
          void document.fonts.load(style + ' ' + weight + ' 16px "' + font + '"')
    document.fonts.ready.then(repaint)
    function fullscreen() {
      setExpanded(document.fullscreenElement === shell.current)
    }
    document.addEventListener('fullscreenchange', fullscreen)
    return () => {
      for (const entry of map.values()) stopEntry(entry)
      map.clear()
      document.removeEventListener('fullscreenchange', fullscreen)
    }
  }, [])
  useEffect(() => {
    if (busy) {
      const id = setTimeout(repaint, 800)
      return () => clearTimeout(id)
    }
  }, [busy, refresh])
  useEffect(() => {
    if (playing || (editing && editing !== title?.id)) setEditing(null)
  }, [title?.id, playing])
  function bounds(title: Title) {
    const ctx = canvas.current?.getContext('2d')
    return ctx ? measureTitle(ctx, title, w, h) : null
  }
  const overlay = p.overlays?.find((c) => c.id === selected && active(c, t))
  const source = overlay && sources.get(overlay.mediaId)
  function pictureBounds(clip: Clip, m: Media) {
    const scale = Math.min(w / m.width!, h / m.height!) * (clip.scale ?? 1)
    const width = m.width! * scale,
      height = m.height! * scale
    return { width, height, x: w * (clip.x ?? 0.5) - width / 2, y: h * (clip.y ?? 0.5) - height / 2 }
  }
  const box = title ? bounds(title) : overlay && source ? pictureBounds(overlay, source) : null
  function hit(e: React.MouseEvent) {
    const rect = canvas.current!.getBoundingClientRect(),
      x = (e.clientX - rect.left) / rect.width,
      y = (e.clientY - rect.top) / rect.height
    const a = [...p.titles].reverse().find((i) => {
      if (!active(i, t)) return false
      const b = bounds(i)!
      return Math.abs(x - i.x) < (b.width / 2 + 10) / w && Math.abs(y - i.y) < (b.height / 2 + 8) / h
    })
    return (
      a ||
      [...video].reverse().find((i) => {
        if (!active(i, t)) return false
        const m = sources.get(i.mediaId)
        if (!m) return false
        const z = Math.min(w / m.width!, h / m.height!) * (i.scale ?? 1),
          ang = (-(i.rotation ?? 0) * Math.PI) / 180
        const dx = (x - (i.x ?? 0.5)) * w,
          dy = (y - (i.y ?? 0.5)) * h
        return (
          Math.abs(dx * Math.cos(ang) - dy * Math.sin(ang)) <= (m.width! * z) / 2 &&
          Math.abs(dx * Math.sin(ang) + dy * Math.cos(ang)) <= (m.height! * z) / 2
        )
      })
    )
  }
  function beginDrag(e: React.PointerEvent, resize = false) {
    if (e.button !== 0) return
    const target = resize ? (title ?? overlay) : hit(e)
    select(target?.id ?? null)
    if (!target || editing) return
    const rect = canvas.current!.getBoundingClientRect(),
      group = uid()
    const move = (ev: PointerEvent) => {
      const dx = (ev.clientX - e.clientX) / rect.width,
        dy = (ev.clientY - e.clientY) / rect.height
      if (Math.abs(dx) + Math.abs(dy) < 0.003) return
      pause()
      setDragging(true)
      const centre = (v: number) => (Math.abs(v - 0.5) < 0.008 && !ev.altKey ? 0.5 : clamp(v, 0, 1))
      const cx = rect.x + rect.width * (target.x ?? 0.5),
        cy = rect.y + rect.height * (target.y ?? 0.5)
      const factor =
        Math.hypot(ev.clientX - cx, ev.clientY - cy) / Math.max(1, Math.hypot(e.clientX - cx, e.clientY - cy))
      const patch = resize
        ? isTitle(target)
          ? { size: clamp(target.size * factor, 0.01, 1) }
          : { scale: clamp((target.scale ?? 1) * factor, 0.1, 5) }
        : { x: centre((target.x ?? 0.5) + dx), y: centre((target.y ?? 0.5) + dy) }
      change(changeItem(p, target.id, patch), group)
    }
    const up = () => {
      window.removeEventListener('pointermove', move)
      setDragging(false)
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up, { once: true })
  }
  const ratioName = () => {
    const gcd = (a: number, b: number): number => (b ? gcd(b, a % b) : a)
    const g = gcd(w, h)
    return w / g + ':' + h / g
  }
  function editTime(el: HTMLInputElement) {
    const parts = el.value.split(':').map(Number)
    if (parts.every(Number.isFinite) && parts.length <= 4) {
      const frames = parts.length === 4 ? (parts.pop() ?? 0) / p.fps : 0
      seek(parts.reduce((v, n) => v * 60 + n, 0) + frames)
    }
    el.value = timecode(time, p.fps)
  }
  return (
    <section className="player" ref={shell}>
      <div className="viewer-header">
        <span>Preview</span>
        <div className="viewer-tools">
          <button title="Project format" onClick={settings}>
            <Frame /> {ratioName()} <ChevronDown size={12} />
          </button>
          <button
            className={guides ? 'active' : ''}
            title="Toggle safe areas"
            onClick={() => setGuides(!guides)}
          >
            <Expand />
          </button>
        </div>
      </div>
      <div className="viewer-stage">
        <div
          className="picture"
          style={{ aspectRatio: w + '/' + h, width: 'min(100cqw, ' + (w / h) * 100 + 'cqh)' }}
        >
          <canvas
            width={Math.round(w * ratio)}
            height={Math.round(h * ratio)}
            ref={canvas}
            onPointerDown={(e) => beginDrag(e)}
            onMouseMove={(e) => {
              const i = hit(e)
              e.currentTarget.style.cursor = i && isTitle(i) ? 'move' : i ? 'grab' : 'default'
            }}
            onDoubleClick={(e) => {
              const i = hit(e)
              if (i && isTitle(i)) {
                pause()
                setEditing(i.id)
              }
            }}
          />
          {guides && (
            <div className="guides">
              <div />
            </div>
          )}
          {dragging && <div className="crosshair" />}
          {!playing && box && !editing && (
            <div
              className="text-bounds"
              style={{
                left: (box.x / w) * 100 + '%',
                top: (box.y / h) * 100 + '%',
                width: (box.width / w) * 100 + '%',
                height: (box.height / h) * 100 + '%',
                transform: 'rotate(' + (overlay?.rotation ?? 0) + 'deg)'
              }}
            >
              {[0, 1, 2, 3].map((k) => (
                <b key={k} onPointerDown={(e) => beginDrag(e, true)} />
              ))}
            </div>
          )}
          {title && editing === title.id && (
            <textarea
              ref={(el) => {
                if (el && document.activeElement !== el) {
                  el.focus()
                  el.select()
                }
              }}
              className="inline-title"
              value={title.text}
              rows={Math.max(1, title.text.split('\n').length)}
              style={{
                fontSize: title.size * 100 + 'cqh',
                fontFamily: title.font || 'Inter',
                fontStyle: title.italic ? 'italic' : 'normal',
                fontWeight: title.bold === false ? 400 : 700,
                color: title.color,
                background: title.background || '#0002',
                left: title.x * 100 + '%',
                top: title.y * 100 + '%'
              }}
              onBlur={() => setEditing(null)}
              onKeyDown={(e) => {
                if (e.key === 'Escape' || (e.key === 'Enter' && !e.shiftKey)) {
                  e.preventDefault()
                  setEditing(null)
                }
              }}
              onChange={(e) =>
                change(changeItem(p, title.id, { text: e.target.value }), 'on-screen' + title.id)
              }
            />
          )}
          {busy && <div className="preview-busy">{busy}</div>}
        </div>
      </div>
      <div className="player-controls">
        <div className="times">
          <input
            aria-label="Jump to timecode"
            key={playing ? 'playing' : time}
            readOnly={playing}
            defaultValue={timecode(time, p.fps)}
            ref={(el) => {
              if (el && playing) el.value = timecode(time, p.fps)
            }}
            onFocus={(e) => e.target.select()}
            onBlur={(e) => !playing && editTime(e.target)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') e.currentTarget.blur()
            }}
          />
          <span>/</span>
          <span>{timecode(total, p.fps)}</span>
        </div>
        <div className="transport">
          <button title="Jump to start (Home)" onClick={() => seek(0)}>
            <ChevronFirst />
          </button>
          <button title="Previous frame (←)" onClick={() => step(-1)}>
            <StepBack />
          </button>
          <button
            className="play"
            title={playing ? 'Pause (Space)' : 'Play (Space)'}
            aria-label={playing ? 'Pause' : 'Play'}
            onClick={toggle}
          >
            {playing ? <Pause fill="currentColor" /> : <Play fill="currentColor" />}
          </button>
          <button title="Next frame (→)" onClick={() => step(1)}>
            <StepForward />
          </button>
          <button title="Jump to end (End)" onClick={() => seek(total)}>
            <ChevronLast />
          </button>
        </div>
        <div className="monitor">
          <button title="Loop playback" className={loop ? 'active' : ''} onClick={() => setLoop(!loop)}>
            <Repeat />
          </button>
          <div className="volume">
            <button
              title={volume ? 'Mute preview' : 'Unmute preview'}
              onClick={() => {
                if (volume) previousVolume.current = volume
                setVolume(volume ? 0 : previousVolume.current)
              }}
            >
              {volume ? <Volume2 /> : <VolumeX />}
            </button>
            <div>
              <input
                aria-label="Preview volume"
                type="range"
                min="0"
                max="1"
                step=".01"
                value={volume}
                onChange={(e) => setVolume(+e.target.value)}
              />
            </div>
          </div>
          <button
            title="Full screen"
            onClick={() => (expanded ? document.exitFullscreen() : shell.current?.requestFullscreen())}
          >
            {expanded ? <Minimize /> : <Maximize />}
          </button>
        </div>
      </div>
    </section>
  )
}
