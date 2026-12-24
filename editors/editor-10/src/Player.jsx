import React, { useEffect, useRef, useState } from 'react'
import {
  Play,
  Pause,
  StepBack,
  StepForward,
  Maximize,
  Minimize,
  Repeat,
  Volume2,
  VolumeX,
  Monitor,
  ChevronDown,
  Scan,
  Ratio,
  LoaderCircle,
  SkipBack,
  SkipForward,
} from 'lucide-react'
import {
  useStore,
  clock,
  S,
  set,
  select,
  locate,
  patch,
  fileUrl,
  pretty,
  toast,
  modal,
  uid,
} from './store'
import { active, byLayer, clamp, drawTitle, end, fade, length, rect, trackState } from '../shared/model'
import { Btn, Range, listenDrag } from './common'
let audio
class Compositor {
  constructor(canvas, loading) {
    this.canvas = canvas
    this.ctx = canvas.getContext('2d', { alpha: false })
    this.loading = loading
    this.pool = new Map()
    this.boxes = []
    this.draw = () => {
      if (this === clock.preview && !S.playing) this.sync()
    }
    this.tick = () => {
      if (!S.playing || this !== clock.preview) return
      if (!this.waiting) {
        const t = (performance.now() - this.origin) / 1000
        if (t >= length(S.project)) {
          if (S.loop) {
            clock.seek(0)
          } else {
            clock.position(length(S.project))
            clock.pause()
            return
          }
        } else clock.position(t)
      }
      this.sync()
      this.raf = requestAnimationFrame(this.tick)
    }
  }
  dispose() {
    cancelAnimationFrame(this.raf)
    for (const { el } of this.pool.values()) {
      el.pause?.()
      el.removeAttribute('src')
      el.load?.()
    }
    this.pool.clear()
  }
  get(c, k, m) {
    const key = c.id + '-' + m.id
    if (!this.pool.has(key)) {
      const el = document.createElement(m.type === 'image' ? 'img' : k === 'audio' ? 'audio' : 'video')
      el.preload = 'auto'
      el.playsInline = true
      el.onloadeddata = el.onseeked = el.oncanplay = el.onload = this.draw
      const entry = { el }
      el.onerror = () => {
        if (!el.hasAttribute('src')) return
        entry.broken = true
        toast('Preview unavailable for ' + m.name)
        this.draw()
      }
      el.src = fileUrl(m.id)
      this.pool.set(key, entry)
    }
    const entry = this.pool.get(key)
    entry.used = performance.now()
    if (audio && !entry.gain && m.hasAudio) {
      entry.gain = audio.createGain()
      entry.gain.gain.value = 0
      audio.createMediaElementSource(entry.el).connect(entry.gain).connect(audio.destination)
    }
    return entry
  }
  toggle() {
    if (S.playing) return clock.pause()
    if (!length(S.project)) return
    audio ??= new AudioContext()
    audio.resume()
    if (clock.time >= length(S.project) - 0.001) clock.position(0)
    this.origin = performance.now() - clock.time * 1000
    set({ playing: true })
    cancelAnimationFrame(this.raf)
    this.tick()
  }
  sync(seek = false) {
    if (!S.project) return
    const { project: p, playing } = S
    const t = Math.max(0, Math.min(length(p) - 0.00001, clock.time))
    if (seek) this.origin = performance.now() - clock.time * 1000
    const canvas = this.canvas,
      ctx = this.ctx
    const factor = Math.min(1, 1920 / Math.max(p.width, p.height))
    const w = Math.round(p.width * factor),
      h = Math.round(p.height * factor)
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w
      canvas.height = h
    }
    const needed = new Set(),
      visual = [],
      sounds = []
    let waiting = false
    for (const k of ['clips', 'overlays', 'audio']) {
      for (const c of k === 'overlays' ? [...(p[k] || [])].sort(byLayer) : p[k]) {
        const state = trackState(p, k, c),
          m = S.byId[c.mediaId]
        const on = active(c, t)
        if (!m || state.hidden || (!on && (c.start < t || c.start > t + 1.3))) continue
        const entry = this.get(c, k, m),
          { el, gain } = entry
        if (entry.broken) continue
        const image = m.type === 'image'
        const speed = c.speed || 1
        const desired = c.in + Math.max(0, t - c.start) * speed
        if (!image) {
          const diff = Math.abs(el.currentTime - desired)
          if (
            el.readyState >= 1 &&
            diff > (playing && on && !seek && !el.paused ? 0.085 * speed : 0.005) &&
            (!el.seeking || seek)
          ) {
            el.currentTime = desired
          }
          if (!on) continue
          if (el.playbackRate !== speed) el.playbackRate = speed
          needed.add(entry)
          if (gain)
            gain.gain.value =
              state.muted || c.muted
                ? 0
                : c.volume *
                  S.monitor *
                  fade(c.audioFadeOut != null ? { ...c, fadeOut: c.audioFadeOut } : c, t)
          else el.muted = !m.hasAudio || state.muted || c.muted || !S.monitor
          sounds.push(entry)
        } else if (!on) continue
        if (image ? !el.naturalWidth : el.readyState < 2) {
          waiting = true
          continue
        }
        if (k !== 'audio') visual.push({ c, m, el })
      }
    }
    for (const [key, v] of this.pool) {
      if ((!playing || waiting || !needed.has(v)) && v.el.pause && !v.el.paused) v.el.pause()
      if (this.pool.size > 10 && !needed.has(v) && performance.now() - v.used > 4000) {
        v.el.removeAttribute('src')
        v.el.load?.()
        v.gain?.disconnect()
        this.pool.delete(key)
      }
    }
    if (this.waiting !== waiting) {
      this.waiting = waiting
      this.loading(waiting)
      if (!waiting && playing) this.origin = performance.now() - clock.time * 1000
    }
    if (playing && !waiting)
      for (const v of sounds)
        if (v.el.paused && !v.el.ended && !v.starting) {
          v.starting = true
          v.el
            .play()
            .catch(() => {})
            .finally(() => (v.starting = false))
        }
    if (waiting && visual.length === 0 && this.drawn) return
    this.drawn = true
    ctx.fillStyle = '#000'
    ctx.fillRect(0, 0, w, h)
    this.boxes = []
    for (const { c, m, el } of visual) {
      const box = rect(c, m, w, h, t)
      ctx.save()
      ctx.translate(box.x, box.y)
      if (c.rotation) ctx.rotate((c.rotation * Math.PI) / 180)
      ctx.scale(c.flipX ? -1 : 1, c.flipY ? -1 : 1)
      ctx.globalAlpha = fade(c, t) * (c.opacity ?? 1)
      if (c.brightness != null || c.contrast != null || c.saturation != null)
        ctx.filter =
          'brightness(' +
          (c.brightness ?? 1) +
          ') contrast(' +
          (c.contrast ?? 1) +
          ') saturate(' +
          (c.saturation ?? 1) +
          ')'
      const sx = (el.videoWidth || el.naturalWidth) / m.width,
        sy = (el.videoHeight || el.naturalHeight) / m.height
      const source = box.src
      ctx.drawImage(
        el,
        source.x * sx,
        source.y * sy,
        source.w * sx,
        source.h * sy,
        -box.w / 2,
        -box.h / 2,
        box.w,
        box.h,
      )
      ctx.restore()
      this.boxes.push({ ...box, c })
    }
    for (const c of [...p.titles].sort(byLayer))
      if (this.editing !== c.id && active(c, t) && !trackState(p, 'titles', c).hidden) {
        const box = drawTitle(ctx, c, w, h, t)
        this.boxes.push({ ...box, c })
      }
    this.onDraw?.()
  }
  hit(e) {
    const r = this.canvas.getBoundingClientRect()
    const x = ((e.clientX - r.left) / r.width) * this.canvas.width
    const y = ((e.clientY - r.top) / r.height) * this.canvas.height
    return [...this.boxes]
      .reverse()
      .find((b) => Math.abs(b.x - x) <= b.w / 2 && Math.abs(b.y - y) <= b.h / 2)
  }
}
export function Time({ total = false }) {
  const { project } = useStore()
  const ref = useRef()
  useEffect(
    () =>
      clock.listen((t) => {
        if (!total && ref.current) ref.current.textContent = pretty(t, true, project.fps)
      }),
    [project.fps, total],
  )
  return <span ref={ref}>{pretty(total ? length(project) : clock.time, true, project.fps)}</span>
}
export function step(n) {
  clock.pause()
  clock.seek((Math.round(clock.time * S.project.fps) + n) / S.project.fps)
}
export function Player() {
  const { project: p, selection, playing, monitor, loop } = useStore()
  const canvas = useRef(),
    stage = useRef(),
    player = useRef(),
    outline = useRef()
  const [typing, beginEdit] = useState(null)
  const [size, setSize] = useState([0, 0]),
    [loading, load] = useState(false),
    [full, fullscreen] = useState(false),
    [guides, setGuides] = useState(false)
  useEffect(() => {
    const preview = (clock.preview = new Compositor(canvas.current, load))
    preview.onDraw = () => {
      const b = preview.boxes.find((v) => v.c.id === S.selection)
      const el = outline.current
      if (!el) return
      el.style.display =
        b && !S.playing && (b.c.end != null || locate().k === 'overlays' || (b.c.scale && b.c.scale < 1))
          ? 'block'
          : 'none'
      if (b)
        Object.assign(el.style, {
          width: (b.w / canvas.current.width) * 100 + '%',
          height: (b.h / canvas.current.height) * 100 + '%',
          left: (b.x / canvas.current.width) * 100 + '%',
          top: (b.y / canvas.current.height) * 100 + '%',
          transform: 'translate(-50%,-50%) rotate(' + (b.c.rotation || 0) + 'deg)',
        })
    }
    const ro = new ResizeObserver(([e]) => setSize([e.contentRect.width, e.contentRect.height]))
    ro.observe(stage.current)
    const change = () => fullscreen(!!document.fullscreenElement)
    document.addEventListener('fullscreenchange', change)
    Promise.all(
      ['Modern', 'Cinema', 'Editorial', 'Light', 'Heavy'].map((f) => document.fonts.load('16px ' + f)),
    ).then(preview.draw)
    return () => {
      clock.preview = null
      preview.dispose()
      ro.disconnect()
      document.removeEventListener('fullscreenchange', change)
    }
  }, [p.id])
  const text = typing && selection === typing && locate().k === 'titles' && !playing ? locate().c : null
  useEffect(() => {
    clock.preview.editing = text?.id
    clock.preview.sync()
  }, [p, selection, monitor, playing, text])
  useEffect(() => {
    if (!text && typing) beginEdit(null)
  }, [selection, playing])
  const f = Math.min(size[0] / p.width, size[1] / p.height)
  function drag(e, resize = false) {
    const box = resize ? clock.preview.boxes.find((b) => b.c.id === selection) : clock.preview.hit(e)
    if (!box) return
    clock.pause()
    const c = box.c
    if (c.id !== selection) select(c.id)
    const r = canvas.current.getBoundingClientRect(),
      x = c.x ?? 0.5,
      y = c.y ?? 0.5,
      title = c.end != null
    const center = [r.left + r.width * x, r.top + r.height * y]
    const dist = (ev) => Math.hypot(ev.clientX - center[0], ev.clientY - center[1])
    const key = 'drag' + uid()
    listenDrag(e, (ev) => {
      if (resize) {
        const ratio = dist(ev) / Math.max(1, dist(e))
        patch(
          title
            ? { size: clamp(c.size * ratio, 0.01, 1) }
            : { scale: clamp((c.scale || 1) * ratio, 0.05, 5) },
          key,
        )
      } else {
        const snap = (v) => (Math.abs(v - 0.5) < 0.009 ? 0.5 : clamp(v, title ? 0 : -1, title ? 1 : 2))
        const pos = {
          x: snap(x + (ev.clientX - e.clientX) / r.width),
          y: snap(y + (ev.clientY - e.clientY) / r.height),
        }
        if (c.pan) {
          pos.endX = clamp((c.endX ?? x) + pos.x - x, -1, 2)
          pos.endY = clamp((c.endY ?? y) + pos.y - y, -1, 2)
        }
        patch(pos, key)
      }
    })
  }
  function toggleFull() {
    if (full) document.exitFullscreen()
    else player.current.requestFullscreen()
  }
  const gcd = (a, b) => (b ? gcd(b, a % b) : a),
    d = gcd(p.width, p.height)
  return (
    <div ref={player} className="player">
      <div className="bar viewerbar">
        <h3>Preview</h3>
        <div className="stretch" />
        <Btn label="Safe area guides" icon={Scan} active={guides} onClick={() => setGuides(!guides)} />
        <Btn label="Project settings" className="ratio" icon={Ratio} onClick={() => modal('settings')}>
          {p.width / d}:{p.height / d}
          <ChevronDown size={12} />
        </Btn>
      </div>
      <div ref={stage} className="stage">
        <div className="screen" style={{ width: p.width * f, height: p.height * f }}>
          <canvas
            ref={canvas}
            onPointerDown={(e) => drag(e)}
            onPointerMove={(e) => {
              e.currentTarget.style.cursor = clock.preview.hit(e) ? 'move' : 'default'
            }}
            onDoubleClick={(e) => {
              const b = clock.preview.hit(e)
              if (b?.c.end != null && !locate(b.c.id).locked) {
                clock.pause()
                select(b.c.id)
                beginEdit(b.c.id)
              } else toggleFull()
            }}
          />
          {text && (
            <textarea
              className="inlineText"
              aria-label="Edit text on picture"
              autoFocus
              wrap="off"
              spellCheck={false}
              style={{
                left: text.x * 100 + '%',
                top: text.y * 100 + '%',
                width:
                  Math.max(
                    100,
                    Math.min(
                      0.98 * p.width * f,
                      Math.max(...text.text.split('\n').map((t) => t.length + 2)) *
                        text.size *
                        p.height *
                        f *
                        (0.88 + (text.spacing || 0)),
                    ),
                  ) + 'px',
                fontFamily: text.font || 'Modern',
                fontSize: text.size * p.height * f + 'px',
                height:
                  (text.text.split('\n').length * 1.16 + 0.2) * text.size * p.height * f + 6 + 'px',
                letterSpacing: (text.spacing || 0) + 'em',
                color: text.color,
                textAlign: text.align || 'center',
                background: text.background || '#16171b55',
              }}
              value={text.text}
              onChange={(e) => patch({ text: e.target.value }, 'text')}
              onFocus={(e) => e.target.select()}
              onBlur={() => beginEdit(null)}
              onKeyDown={(e) => {
                if (e.key === 'Escape' || (e.key === 'Enter' && !e.shiftKey)) {
                  e.preventDefault()
                  e.stopPropagation()
                  beginEdit(null)
                }
              }}
            />
          )}
          {guides && <div className="guides" />}
          {!length(p) && (
            <div className="screenEmpty">
              <Monitor size={32} />
              Add media or a title to begin
            </div>
          )}
          <div ref={outline} className="outline">
            {[0, 1, 2, 3].map((i) => (
              <i key={i} onPointerDown={(e) => drag(e, true)} />
            ))}
          </div>
          {loading && <LoaderCircle className="loading spin" />}
        </div>
      </div>
      <div className="transport">
        <div className="time">
          <Time /> <b>/</b> <Time total />
        </div>
        <div className="playbuttons">
          <Btn
            label="Jump to start (Home)"
            icon={SkipBack}
            size={16}
            onClick={() => {
              clock.pause()
              clock.seek(0)
            }}
          />
          <Btn label="Previous frame (←)" icon={StepBack} onClick={() => step(-1)} />
          <Btn
            label={playing ? 'Pause (Space)' : 'Play (Space)'}
            className="play"
            disabled={!length(p)}
            onClick={() => clock.play()}
          >
            {playing ? <Pause fill="currentColor" size={21} /> : <Play fill="currentColor" size={21} />}
          </Btn>
          <Btn label="Next frame (→)" icon={StepForward} onClick={() => step(1)} />
          <Btn
            label="Jump to end (End)"
            icon={SkipForward}
            size={16}
            onClick={() => {
              clock.pause()
              clock.seek(length(p))
            }}
          />
        </div>
        <div className="viewerActions">
          <Btn icon={Repeat} label="Loop playback" active={loop} onClick={() => set({ loop: !loop })} />
          <div className="volume">
            <Btn
              label="Monitor volume"
              icon={monitor ? Volume2 : VolumeX}
              onClick={() => set({ monitor: monitor ? 0 : 1 })}
            />
            <div>
              <Range
                label="Playback volume"
                value={monitor}
                min={0}
                max={1}
                step={0.01}
                onChange={(v) => set({ monitor: v })}
              />
            </div>
          </div>
          <Btn label="Fullscreen" icon={full ? Minimize : Maximize} onClick={toggleFull} />
        </div>
      </div>
    </div>
  )
}
