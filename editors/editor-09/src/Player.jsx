import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import {
  Maximize,
  Minimize,
  Volume2,
  VolumeX,
  Play,
  Pause,
  SkipBack,
  SkipForward,
  ChevronDown,
  Repeat,
  Grid3X3,
  Ratio,
  StepForward,
  StepBack,
} from 'lucide-react'
import {
  S,
  watch,
  seek,
  select,
  find,
  media,
  emit,
  locked,
  pause,
  toggle,
  time,
  step,
  jump,
  tc,
  previewChange,
  finishChange,
  changeClip,
  source,
  patch,
} from './store'
import {
  gain,
  audioGain,
  active,
  dimensions,
  drawText,
  flags,
  duration,
  end,
  speed,
  clamp,
  position,
  setPosition,
} from '../shared/model'
import { Button, Range, drag, useSize, ratio } from './ui'
let context
const nodes = new WeakMap()
function unlock() {
  context ??= new AudioContext()
  if (context.state === 'suspended') context.resume()
}
window.addEventListener('pointerdown', unlock)
window.addEventListener('keydown', unlock)
function volume(el, v) {
  if (!context) {
    el.volume = Math.min(v, 1)
    return
  }
  if (!nodes.has(el)) {
    const node = context.createGain()
    context.createMediaElementSource(el).connect(node).connect(context.destination)
    nodes.set(el, node)
    el.volume = 1
  }
  nodes.get(el).gain.setTargetAtTime(v, context.currentTime, 0.006)
}
const pct = (n) => n * 100 + '%'
function MediaLayer({ c, k, p }) {
  const m = media(c.mediaId),
    ref = useRef(),
    audio = k === 'audio',
    state = flags(p, k, c)
  const [failed, fail] = useState(false)
  const src = source(m, m.ready ? 'proxy' : 'file')
  useLayoutEffect(() => {
    const el = ref.current
    const sync = () => {
      const t = time.now,
        on = active(c, t)
      if (!audio) {
        const { x, y } = position(c, t)
        el.style.left = pct(x)
        el.style.top = pct(y)
        el.style.visibility = on && !state.hidden ? 'visible' : 'hidden'
        el.style.opacity = (c.opacity ?? 1) * gain(c, t)
      }
      if (m.type === 'image') return
      if (m.hasAudio)
        volume(el, on && !state.muted && !c.muted ? audioGain(c, t) * c.volume * S.monitor : 0)
      else el.muted = true
      const target = clamp(c.in + (t - c.start) * speed(c), c.in, Math.max(c.in, c.out - 0.001))
      const playing = on && S.playing
      if (!playing && !el.paused) el.pause()
      if (playing && el.playbackRate !== speed(c)) el.playbackRate = speed(c)
      // A seek temporarily drops readyState. Request playback even if the
      // decoder is still priming, or repeated seeks can starve the first frame.
      const drift = Math.abs(el.currentTime - target)
      if ((on || t < c.start) && drift > (playing ? 0.065 : 0.0009) && (!playing || !el.seeking))
        el.currentTime = target
      if (playing && el.paused && !el.ended && !el.error) el.play().catch(() => {})
    }
    el.addEventListener('loadedmetadata', sync)
    const sub = watch(sync)
    return () => {
      sub()
      el.removeEventListener('loadedmetadata', sync)
    }
  }, [c, k, state.hidden, state.muted, src])
  useEffect(() => {
    const el = ref.current
    return () => {
      if (el.pause) el.pause()
      nodes.get(el)?.disconnect()
    }
  }, [])
  const handleError = () => {
    if (!m.ready) fail(true)
  }
  if (audio) return <audio src={src} ref={ref} preload="auto" onError={handleError} />
  const [w, h] = dimensions(p, m, c)
  const Tag = m.type === 'image' ? 'img' : 'video'
  return (
    <>
      <Tag
        ref={ref}
        src={src}
        onError={handleError}
        playsInline
        preload="auto"
        draggable={false}
        style={{
          width: pct(w / p.width),
          height: pct(h / p.height),
          left: pct(c.x ?? 0.5),
          top: pct(c.y ?? 0.5),
          transform: `translate(-50%,-50%) rotate(${c.rotation || 0}deg) scaleX(${c.flip ? -1 : 1})`,
          filter: `brightness(${c.brightness ?? 1}) contrast(${c.contrast ?? 1}) saturate(${c.saturation ?? 1})`,
        }}
      />
      {failed && !m.ready && active(c, time.now) && (
        <span className="preview-pending">
          {m.pending ? 'Preparing preview…' : 'Source preview unavailable'}
        </span>
      )}
    </>
  )
}
function TextLayer({ c, p, edit }) {
  const ref = useRef(),
    hit = useRef()
  useLayoutEffect(() => {
    const canvas = ref.current,
      ctx = canvas.getContext('2d')
    function draw() {
      ctx.clearRect(0, 0, p.width, p.height)
      ctx.save()
      ctx.translate(p.width / 2, p.height / 2)
      const box = drawText(ctx, c.motion?.length ? { ...c, x: 0.5, y: 0.5 } : c, p)
      ctx.restore()
      if (hit.current) {
        hit.current.style.width = pct(box.w / p.width)
        hit.current.style.height = pct(box.h / p.height)
      }
    }
    draw()
    document.fonts.ready.then(() => {
      if (ref.current === canvas) draw()
    })
    return watch((t) => {
      const { x, y } = position(c, t)
      canvas.style.left = c.motion?.length ? pct(x - 0.5) : '0'
      canvas.style.top = c.motion?.length ? pct(y - 0.5) : '0'
      if (hit.current) {
        hit.current.style.left = pct(x)
        hit.current.style.top = pct(y)
      }
      canvas.style.opacity = gain(c, t) * (c.opacity ?? 1)
      canvas.style.display = active(c, t) ? 'block' : 'none'
      if (hit.current) hit.current.style.display = canvas.style.display
    })
  }, [p, c])
  return (
    <>
      <canvas ref={ref} width={p.width} height={p.height} />
      <div
        ref={hit}
        className={'text-hit ' + (S.sel === c.id && !S.playing ? 'chosen' : '')}
        style={{
          left: pct(c.x),
          top: pct(c.y),
          transform: 'translate(-50%,-50%) rotate(' + (c.rotation || 0) + 'deg)',
        }}
        onDoubleClick={(e) => {
          e.stopPropagation()
          if (!locked(c)) edit(c.id)
        }}
        onPointerDown={(e) => moveObject(e, c)}
      >
        {S.sel === c.id && !S.playing && <Handles c={c} />}
      </div>
    </>
  )
}
function moveObject(e, c, corner = false) {
  if (e.button !== 0) return
  e.stopPropagation()
  if (locked(c)) return
  pause()
  select(c.id)
  const box = e.currentTarget.closest('.picture').getBoundingClientRect(),
    base = S.p
  const { x, y } = position(c, time.now),
    cx = box.x + x * box.width,
    cy = box.y + y * box.height
  const d = Math.hypot(e.clientX - cx, e.clientY - cy)
  const pos = (v) => clamp(Math.abs(v - 0.5) < 0.008 ? 0.5 : v, 0, 1)
  drag(
    e,
    (dx, dy, ev) => {
      const scale = Math.hypot(ev.clientX - cx, ev.clientY - cy) / Math.max(1, d)
      const update = corner
        ? c.text
          ? { size: clamp(c.size * scale, 0.01, 1) }
          : { scale: clamp((c.scale || 1) * scale, 0.01, 5) }
        : setPosition(c, time.now, { x: pos(x + dx / box.width), y: pos(y + dy / box.height) })
      previewChange(changeClip(base, c, update))
    },
    () => finishChange(base, S.p),
  )
}
function Handles({ c }) {
  return ['tl', 'tr', 'bl', 'br'].map((n) => (
    <b key={n} className={'handle ' + n} onPointerDown={(e) => moveObject(e, c, true)} />
  ))
}
function VideoHit({ c, p, k }) {
  const ref = useRef(),
    m = media(c.mediaId),
    [w, h] = dimensions(p, m, c)
  useLayoutEffect(
    () =>
      watch((t) => {
        const { x, y } = position(c, t)
        ref.current.style.left = pct(x)
        ref.current.style.top = pct(y)
        ref.current.style.display = active(c, t) ? 'block' : 'none'
      }),
    [c],
  )
  const chosen =
    S.sel === c.id &&
    !S.playing &&
    (k === 'overlays' || (c.scale && c.scale !== 1) || c.motion?.length || c.rotation)
  return (
    <div
      ref={ref}
      className={'video-hit ' + (chosen ? 'chosen' : '')}
      style={{
        width: pct(w / p.width),
        height: pct(h / p.height),
        left: pct(c.x ?? 0.5),
        top: pct(c.y ?? 0.5),
        transform: 'translate(-50%,-50%) rotate(' + (c.rotation || 0) + 'deg)',
      }}
      onPointerDown={(e) => moveObject(e, c)}
    >
      {!!chosen && <Handles c={c} />}
    </div>
  )
}
function Picture({ p, guides }) {
  const [range, set] = useState(Math.floor(time.now)),
    [editing, edit] = useState(null)
  useLayoutEffect(
    () =>
      watch((t) => {
        const now = Math.floor(t)
        if (range !== now) set(now)
      }),
    [range],
  )
  const relevant = (c) => c.start <= range + 2.5 && end(c) > range - 0.4
  const layers = (k) => (p[k] || []).filter(relevant).sort((a, b) => (a.track || 0) - (b.track || 0))
  const text = editing && find(editing)
  return (
    <>
      {['clips', 'overlays', 'audio'].flatMap((k) =>
        layers(k).map((c) => <MediaLayer key={c.id} {...{ c, p, k }} />),
      )}
      {['clips', 'overlays'].flatMap((k) =>
        layers(k)
          .filter((c) => !flags(p, k, c).hidden)
          .map((c) => <VideoHit key={'hit' + c.id} {...{ c, p, k }} />),
      )}
      {layers('titles')
        .filter((c) => !flags(p, 'titles', c).hidden)
        .map((c) => (
          <TextLayer key={c.id} {...{ c, p, edit }} />
        ))}
      {guides && <div className="guides" />}
      {text && (
        <textarea
          autoFocus
          defaultValue={text.text}
          onFocus={(e) => e.target.select()}
          className="direct"
          style={{ top: pct(clamp(text.y, 0.1, 0.9)), left: pct(clamp(text.x, 0.25, 0.75)) }}
          onBlur={(e) => {
            if (e.target.value.trim()) patch(text, { text: e.target.value })
            edit(null)
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault()
              e.target.blur()
            }
            if (e.key === 'Escape') edit(null)
          }}
        />
      )}
    </>
  )
}
export default function Player() {
  const host = useRef(),
    viewport = useRef(),
    clock = useRef(),
    { p, playing, loop } = S
  const { width, height } = useSize(viewport)
  const [guides, toggleGuides] = useState(false),
    [full, fullscreen] = useState(false),
    [zoom, setZoom] = useState(1)
  const scale = Math.min(width / p.width, height / p.height)
  useLayoutEffect(
    () =>
      watch((t) => {
        clock.current.textContent = tc(t, p.fps)
      }),
    [p.fps],
  )
  useEffect(() => {
    const sync = () => fullscreen(!!document.fullscreenElement)
    document.addEventListener('fullscreenchange', sync)
    return () => document.removeEventListener('fullscreenchange', sync)
  }, [])
  const expand = () => (full ? document.exitFullscreen() : host.current.requestFullscreen())
  return (
    <main className="player panel" ref={host}>
      <header>
        <h3>Preview</h3>
        <div className="spacer" />
        <Button
          label="Canvas settings"
          icon={Ratio}
          size={16}
          onClick={() => emit({ modal: 'settings' })}
        >
          {ratio()} <ChevronDown size={12} />
        </Button>
        <div className="zoom-fit">
          <select aria-label="Preview zoom" value={zoom} onChange={(e) => setZoom(+e.target.value)}>
            <option value="1">Fit</option>
            <option value="0.5">50%</option>
            <option value="1.5">150%</option>
            <option value="2">200%</option>
          </select>
          <ChevronDown size={12} />
        </div>
        <Button
          icon={Grid3X3}
          active={guides}
          label="Toggle composition guides"
          onClick={() => toggleGuides(!guides)}
        />
      </header>
      <div className="viewport" ref={viewport} onDoubleClick={expand} onPointerDown={() => select(null)}>
        <div
          className="picture"
          style={{ width: scale * p.width * zoom, height: scale * p.height * zoom }}
        >
          <Picture p={p} guides={guides} />
        </div>
      </div>
      <footer>
        <div className="timecode">
          <b ref={clock} />
          <span> / </span>
          {tc(duration(p))}
        </div>
        <div className="transport">
          <Button label="Previous edit (↑)" icon={SkipBack} size={15} onClick={() => jump(-1)} />
          <Button label="Previous frame (←)" icon={StepBack} onClick={() => step(-1)} />
          <button
            className="play"
            title={playing ? 'Pause (Space)' : 'Play (Space)'}
            aria-label={playing ? 'Pause' : 'Play'}
            onClick={toggle}
          >
            {playing ? <Pause fill="currentColor" size={20} /> : <Play fill="currentColor" size={20} />}
          </button>
          <Button label="Next frame (→)" icon={StepForward} onClick={() => step(1)} />
          <Button label="Next edit (↓)" icon={SkipForward} size={15} onClick={() => jump(1)} />
        </div>
        <div className="monitor">
          <Button
            label="Loop playback (L)"
            icon={Repeat}
            active={loop}
            onClick={() => emit({ loop: !loop })}
          />
          <div className="volume">
            <Button
              label="Monitor volume"
              icon={S.monitor ? Volume2 : VolumeX}
              onClick={() => {
                emit({ monitor: S.monitor ? 0 : 1 })
                seek(time.now)
              }}
            />
            <div>
              <Range
                label="Monitor level"
                value={S.monitor}
                min={0}
                max={1}
                step={0.01}
                onChange={(v) => {
                  emit({ monitor: v })
                  seek(time.now)
                }}
              />
            </div>
          </div>
          <Button icon={full ? Minimize : Maximize} label="Full screen" onClick={expand} />
        </div>
      </footer>
    </main>
  )
}
