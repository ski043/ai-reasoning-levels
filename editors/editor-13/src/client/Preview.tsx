import {
  Camera,
  Check,
  ChevronDown,
  Frame,
  LoaderCircle,
  Maximize,
  Minimize,
  Monitor,
  Pause,
  Play,
  Ratio,
  Repeat2,
  RotateCw,
  Scan,
  SkipBack,
  SkipForward,
  StepBack,
  StepForward,
  Volume1,
  Volume2,
  VolumeX,
} from 'lucide-react'
import { useEffect, useLayoutEffect, useRef, useState, type PointerEvent as RPointer } from 'react'
import { fontFor, titleFamily } from '../shared/fonts'
import {
  clamp,
  duration,
  endOf,
  findItem,
  frameCeil,
  isTitle,
  timecode,
  transformAt,
  type Title,
} from '../shared/model'
import { type Bounds } from '../shared/scene'
import { importFiles, locked, patch, setTransform } from './actions'
import { download } from './api'
import { Player } from './player'
import {
  beginGesture,
  clock,
  finishGesture,
  flush,
  notify,
  pause,
  previewGesture,
  problem,
  seek,
  select,
  set,
  state,
  step,
  toggle,
  transport,
  useEditor,
  useTransport,
} from './store'
import { acceptDrop, readDrop } from './transfers'
import { IconButton, Range, TimeInput, menuFor, pointerDrag, useSize } from './ui'

let activePlayer: Player | undefined
export function getPlayer() {
  return activePlayer
}
export async function captureFrame() {
  pause()
  const { p, capturing } = state()
  if (capturing || !duration(p)) return
  const n = clamp(Math.floor(clock().time * p.fps + 1e-5), 0, frameCeil(duration(p), p.fps) - 1)
  set({ capturing: true })
  try {
    await flush()
    const saved = state().p
    const response = await fetch(
      '/api/projects/' + saved.id + '/frame?n=' + n + '&version=' + saved.version,
      { method: 'POST' },
    )
    if (!response.ok) throw Error((await response.json()).error || 'Could not render this frame.')
    const blob = await response.blob()
    download(blob, p.name + ' ' + timecode(n / p.fps, p.fps).replaceAll(':', '-') + '.png')
  } catch (e) {
    problem(e)
  } finally {
    set({ capturing: false })
  }
}
export function toggleFull() {
  const el = document.querySelector('.viewer') as HTMLElement
  if (document.fullscreenElement) void document.exitFullscreen()
  else el?.requestFullscreen().catch(() => notify('Full screen is unavailable in this window.'))
}
function Controls({ fullscreen }: { fullscreen: boolean }) {
  const p = useEditor(s => s.p)
  const tr = useTransport()
  const [volume, setVolume] = useState(false)
  const total = duration(p)
  return (
    <div className="transport">
      <div className="time-display">
        <TimeInput
          value={tr.time}
          fps={p.fps}
          label="Go to time"
          onChange={v => {
            pause()
            seek(v)
          }}
        />
        <span className="slash">/</span>
        <span className="total">{timecode(total, p.fps)}</span>
      </div>
      <div className="play-buttons">
        <IconButton
          className="skip"
          icon={SkipBack}
          tip="Previous cut|↑"
          onClick={() => seekCut(-1)}
          size={15}
        />
        <IconButton icon={StepBack} tip="Previous frame|←" onClick={() => step(-1)} size={17} />
        <button
          className="play-btn"
          aria-label={tr.playing ? 'Pause' : 'Play'}
          data-tip={(tr.playing ? 'Pause' : 'Play') + '|Space'}
          onClick={toggle}
        >
          {tr.playing ? (
            <Pause size={20} fill="currentColor" strokeWidth={1} />
          ) : (
            <Play size={20} fill="currentColor" strokeWidth={1.7} />
          )}
        </button>
        <IconButton icon={StepForward} tip="Next frame|→" onClick={() => step(1)} size={17} />
        <IconButton
          className="skip"
          icon={SkipForward}
          tip="Next cut|↓"
          onClick={() => seekCut(1)}
          size={15}
        />
      </div>
      <div className="transport-right">
        {tr.playing && tr.speed !== 1 && <span className="rate-tag">{tr.speed}×</span>}
        <IconButton
          icon={Repeat2}
          tip={tr.loop ? 'Turn off loop|L' : 'Loop playback|L'}
          active={tr.loop}
          onClick={() => transport({ loop: !tr.loop })}
          size={18}
        />
        <div
          className="monitor-volume"
          onMouseEnter={() => setVolume(true)}
          onMouseLeave={() => setVolume(false)}
          onFocus={() => setVolume(true)}
          onBlur={e => {
            if (!e.currentTarget.contains(e.relatedTarget)) setVolume(false)
          }}
        >
          <IconButton
            icon={tr.muted || !tr.volume ? VolumeX : tr.volume < 0.5 ? Volume1 : Volume2}
            tip={tr.muted ? 'Unmute preview' : 'Mute preview'}
            size={18}
            onClick={() => transport({ muted: !tr.muted, volume: tr.volume || 1 })}
          />
          {volume && (
            <div className="volume-pop">
              <div>
                <Range
                  label="Monitor volume"
                  value={tr.muted ? 0 : tr.volume}
                  onChange={v => transport({ volume: v, muted: false })}
                />
                <span>{Math.round((tr.muted ? 0 : tr.volume) * 100)}</span>
              </div>
            </div>
          )}
        </div>
        <IconButton
          icon={fullscreen ? Minimize : Maximize}
          tip={fullscreen ? 'Exit full screen|F' : 'Full screen|F'}
          onClick={toggleFull}
          size={16}
        />
      </div>
    </div>
  )
}
export function seekCut(dir: number) {
  pause()
  const { p } = state()
  const cuts = [
    0,
    ...p.clips.flatMap(c => [c.start, endOf(c)]),
    ...(p.markers || []).map(m => m.time),
    duration(p),
  ].sort((a, b) => a - b)
  const at = clock().time
  const next =
    dir > 0 ? cuts.find(t => t > at + 0.5 / p.fps) : cuts.reverse().find(t => t < at - 0.5 / p.fps)
  if (next != null) seek(next, false)
}
function InlineTitle({ i, w, h }: { i: Title; w: number; h: number }) {
  const ref = useRef<HTMLTextAreaElement>(null)
  const m = transformAt(i, clock().time - i.start)
  const textHeight = h * i.size * m.scale
  const fontSize = textHeight / fontFor(i.font).cap
  const spacing = (i.tracking || 0) * textHeight
  useLayoutEffect(() => {
    ref.current?.focus()
    ref.current?.select()
  }, [i.id])
  const width = clamp(
    Math.max(...i.text.split('\n').map(l => l.length)) * (fontSize * 0.72 + spacing) + 40,
    Math.min(w, 0.32 * w + 32),
    w * 0.98,
  )
  const height = clamp(i.text.split('\n').length * textHeight * (i.lineHeight ?? 1.45) + 18, 36, h)
  return (
    <textarea
      className="edit-in-place"
      aria-label="Edit text on canvas"
      ref={ref}
      dir="auto"
      spellCheck={false}
      maxLength={50000}
      style={{
        width,
        height,
        left: clamp(m.x * w, width / 2, w - width / 2),
        top: clamp(m.y * h, height / 2, h - height / 2),
        fontFamily: titleFamily(i.font, i.bold, i.text),
        fontSize,
        lineHeight: textHeight * (i.lineHeight ?? 1.45) + 'px',
        color: i.color,
        letterSpacing: spacing,
        textAlign: i.align ?? 'center',
        fontStyle: i.italic ? 'italic' : undefined,
        background: i.background || 'rgba(8,8,10,0.48)',
        transform: 'translate(-50%,-50%) rotate(' + m.rotation + 'deg)',
      }}
      value={i.text}
      onChange={e => patch(i.id, { text: e.target.value }, 'Edit text')}
      onBlur={() => set({ editing: undefined })}
      onKeyDown={e => {
        if (e.key === 'Escape' || (e.key === 'Enter' && !e.shiftKey)) {
          e.preventDefault()
          e.currentTarget.blur()
        }
      }}
    />
  )
}
function aspect(w: number, h: number) {
  for (const [x, y] of [
    [16, 9],
    [9, 16],
    [1, 1],
    [4, 5],
    [4, 3],
    [3, 2],
    [21, 9],
  ])
    if (Math.abs(w / h - x / y) < 0.005) return x + ':' + y
  return w + '×' + h
}
function hit(b: Bounds, x: number, y: number, pad = 0) {
  const angle = (-b.rotation * Math.PI) / 180,
    dx = x - b.x,
    dy = y - b.y
  return (
    Math.abs(dx * Math.cos(angle) - dy * Math.sin(angle)) <= b.w / 2 + pad &&
    Math.abs(dx * Math.sin(angle) + dy * Math.cos(angle)) <= b.h / 2 + pad
  )
}
export function Preview() {
  const viewport = useRef<HTMLDivElement>(null),
    surface = useRef<HTMLCanvasElement>(null),
    shell = useRef<HTMLDivElement>(null)
  const { w: available, h: height } = useSize(viewport)
  const p = useEditor(s => s.p),
    selected = useEditor(s => s.selection.at(-1))
  const capturing = useEditor(s => s.capturing)
  const editing = useEditor(s => s.editing),
    guides = useEditor(s => s.guides),
    quality = useEditor(s => s.quality),
    zoom = useEditor(s => s.canvasZoom)
  const playing = useTransport(s => s.playing)
  const sampling = useEditor(s => s.sampling)
  const [fullscreen, setFull] = useState(false)
  const [box, setBox] = useState<Bounds>()
  const [point, setPoint] = useState({ x: false, y: false })
  const [wait, setWait] = useState(false),
    waitRef = useRef(0)
  const [showMain, setShowMain] = useState(false)
  const [hover, setHover] = useState(false)
  const [drop, setDrop] = useState(false)
  const [offset, setOffset] = useState({ x: 0, y: 0 })
  const factor = Math.min(available / p.width, height / p.height) * zoom
  const w = Math.max(2, Math.round(p.width * factor)),
    h = Math.max(2, Math.round(p.height * factor))
  const ratio =
    quality === 'Full'
      ? 1
      : quality === 'Half'
        ? 0.5
        : quality === 'Quarter'
          ? 0.25
          : Math.min(1, Math.max(0.33, factor * Math.max(1.5, window.devicePixelRatio)))
  const cw = Math.max(2, Math.round(p.width * ratio)),
    ch = Math.max(2, Math.round(p.height * ratio))
  const empty = !duration(p)
  const editTitle = editing ? p.titles.find(t => t.id === editing) : undefined
  const active = findItem(p, selected)
  useEffect(() => {
    const player = new Player(
      surface.current!,
      boxes => {
        const { selection } = state()
        const next = boxes.find(b => b.id === selection.at(-1))
        setBox(old => (JSON.stringify(old) === JSON.stringify(next) ? old : next))
      },
      loading => {
        clearTimeout(waitRef.current)
        if (loading) waitRef.current = window.setTimeout(() => setWait(true), 370)
        else setWait(false)
      },
    )
    activePlayer = player
    const changed = () => setFull(document.fullscreenElement === shell.current)
    document.addEventListener('fullscreenchange', changed)
    return () => {
      player.dispose()
      clearTimeout(waitRef.current)
      activePlayer = undefined
      document.removeEventListener('fullscreenchange', changed)
    }
  }, [])
  useLayoutEffect(() => {
    activePlayer?.invalidate()
  }, [cw, ch])
  useEffect(() => setShowMain(false), [selected, p.id])
  useEffect(() => setOffset({ x: 0, y: 0 }), [zoom, p.id])
  function find(e: { clientX: number; clientY: number }) {
    const r = surface.current!.getBoundingClientRect()
    const x = ((e.clientX - r.left) * cw) / r.width,
      y = ((e.clientY - r.top) * ch) / r.height
    return activePlayer?.bounds
      .slice()
      .reverse()
      .find(b => hit(b, x, y, (3 * cw) / r.width) && !locked(b.id))
  }
  function startDrag(e: RPointer, mode: 'move' | 'scale' | 'rotate' = 'move') {
    if (sampling && surface.current) {
      const canvas = surface.current,
        rect = canvas.getBoundingClientRect()
      const item = findItem(p, sampling)?.item
      if (item && !isTitle(item) && item.chroma && e.button === 0) {
        const x = clamp(Math.floor(((e.clientX - rect.left) / rect.width) * cw), 0, cw - 1)
        const y = clamp(Math.floor(((e.clientY - rect.top) / rect.height) * ch), 0, ch - 1)
        const pixel = canvas.getContext('2d')!.getImageData(x, y, 1, 1).data
        const color = '#' + Array.from(pixel.slice(0, 3), c => c.toString(16).padStart(2, '0')).join('')
        patch(item.id, { chroma: { ...item.chroma, color } }, 'Sample color', false)
      }
      set({ sampling: undefined })
      return
    }
    if (editing || playing || fullscreen || e.button === 2) return
    if (zoom > 1 && (e.button === 1 || e.altKey || state().tool === 'Hand')) {
      e.preventDefault()
      pointerDrag(m =>
        setOffset({
          x: clamp(offset.x + m.clientX - e.clientX, -w / 2, w / 2),
          y: clamp(offset.y + m.clientY - e.clientY, -h / 2, h / 2),
        }),
      )
      return
    }
    const b = mode === 'move' ? find(e) : box
    if (!b) {
      select([])
      return
    }
    const item = findItem(p, b.id)?.item
    if (!item || locked(item.id)) return
    e.stopPropagation()
    const cx = e.clientX,
      cy = e.clientY,
      rect = surface.current!.getBoundingClientRect()
    const base = transformAt(item, clock().time - item.start)
    const x0 = rect.left + (b.x / cw) * rect.width,
      y0 = rect.top + (b.y / ch) * rect.height
    let moved = false
    select(item.id)
    if (mode !== 'move') setShowMain(true)
    const time = clock().time
    pointerDrag(
      m => {
        const dx = m.clientX - cx,
          dy = m.clientY - cy
        if (!moved && Math.abs(dx) + Math.abs(dy) < 3) return
        if (!moved) {
          moved = true
          beginGesture('Transform')
          setShowMain(true)
        }
        if (mode === 'move') {
          let x = base.x + dx / rect.width,
            y = base.y + dy / rect.height
          const sx = !m.altKey && Math.abs(x - 0.5) * rect.width < 6,
            sy = !m.altKey && Math.abs(y - 0.5) * rect.height < 6
          if (sx) x = 0.5
          if (sy) y = 0.5
          setPoint({ x: sx, y: sy })
          previewGesture(draft =>
            setTransform(draft, b.id, { x: clamp(x, -5, 6), y: clamp(y, -5, 6) }, time),
          )
        } else if (mode === 'scale') {
          const scale = clamp(
            (base.scale * Math.hypot(m.clientX - x0, m.clientY - y0)) /
              Math.max(1, Math.hypot(cx - x0, cy - y0)),
            0.02,
            8,
          )
          previewGesture(draft => setTransform(draft, b.id, { scale }, time))
        } else {
          const angle =
            ((Math.atan2(m.clientY - y0, m.clientX - x0) - Math.atan2(cy - y0, cx - x0)) * 180) / Math.PI
          const r = base.rotation + angle
          previewGesture(draft =>
            setTransform(draft, b.id, { rotation: m.shiftKey ? Math.round(r / 15) * 15 : r }, time),
          )
        }
      },
      cancelled => {
        if (moved) finishGesture(cancelled)
        setPoint({ x: false, y: false })
      },
      mode === 'move' ? 'move' : mode === 'rotate' ? 'grabbing' : 'nwse-resize',
    )
  }
  const showBox =
    !sampling &&
    box &&
    selected === box.id &&
    active &&
    !editing &&
    !playing &&
    !fullscreen &&
    (active.group !== 'clips' || showMain)
  return (
    <main className={'viewer' + (fullscreen ? ' fullscreen' : '')} ref={shell}>
      <div className="preview-head">
        <div className="flex-gap">
          <button
            className="text-btn frame-settings"
            data-tip="Project settings"
            onClick={() => set({ dialog: 'settings' })}
          >
            <Ratio size={16} />
            {aspect(p.width, p.height)}
            <ChevronDown size={12} />
          </button>
          <span className="preview-resolution">
            {p.height}p <span>·</span> {p.fps} fps
          </span>
        </div>
        <div className="flex-gap">
          <IconButton
            icon={Scan}
            tip="Safe areas"
            size={16}
            active={guides}
            onClick={() => set({ guides: !guides })}
          />
          <IconButton
            icon={capturing ? LoaderCircle : Camera}
            className={capturing ? 'capture-busy' : ''}
            tip="Save full-resolution frame|⇧ P"
            disabled={empty || capturing}
            size={16}
            onClick={captureFrame}
          />
          <button
            className="text-btn"
            data-tip="Preview quality"
            onClick={e =>
              menuFor(
                e.currentTarget,
                (['Auto', 'Full', 'Half', 'Quarter'] as const).map(v => ({
                  label: v + ' resolution',
                  icon: v === quality ? Check : undefined,
                  run: () => set({ quality: v }),
                })),
                true,
              )
            }
          >
            <Monitor size={15} />
            {quality}
            <ChevronDown size={12} />
          </button>
          <div className="v-rule" />
          <button
            className="text-btn"
            data-tip="Canvas zoom"
            onClick={e =>
              menuFor(
                e.currentTarget,
                [0.5, 0.75, 1, 1.25, 1.5, 2].map(v => ({
                  label: v === 1 ? 'Fit canvas' : Math.round(v * 100) + '%',
                  icon: zoom === v ? Check : undefined,
                  run: () => set({ canvasZoom: v }),
                })),
                true,
              )
            }
          >
            {zoom === 1 ? 'Fit' : Math.round(zoom * 100) + '%'}
            <ChevronDown size={12} />
          </button>
        </div>
      </div>
      <div className="viewport-pad">
        <div
          className={'viewport' + (drop ? ' is-drop' : '')}
          ref={viewport}
          onDragOver={e => {
            if (acceptDrop(e)) {
              e.preventDefault()
              e.stopPropagation()
              setDrop(true)
            }
          }}
          onDragLeave={e => {
            if (!e.currentTarget.contains(e.relatedTarget as Node)) setDrop(false)
          }}
          onDrop={e => {
            e.preventDefault()
            e.stopPropagation()
            setDrop(false)
            const group = p.clips.length ? 'overlays' : 'clips'
            const at = clock().time
            if (e.dataTransfer.files.length) {
              void importFiles(e.dataTransfer.files, { group, at })
              return
            }
            readDrop(e, { at, group })
          }}
        >
          <div
            className="picture"
            style={{
              width: w,
              height: h,
              transform: 'translate(' + offset.x + 'px,' + offset.y + 'px)',
              cursor: sampling ? 'crosshair' : hover && !playing ? 'move' : 'default',
            }}
            onPointerDown={e => startDrag(e)}
            onPointerMove={e => {
              if (!e.buttons) {
                const b = find(e)
                setHover(!!b && findItem(p, b.id)?.group !== 'clips')
              }
            }}
            onPointerLeave={() => setHover(false)}
            onDoubleClick={e => {
              if (editing) return
              const b = find(e),
                item = findItem(p, b?.id)
              if (item && isTitle(item.item) && !item.item.shape) {
                pause()
                select(item.item.id)
                set({ editing: item.item.id })
                return
              }
              if (item?.group === 'clips') {
                setShowMain(v => !v)
                return
              }
              toggleFull()
            }}
          >
            <canvas ref={surface} width={cw} height={ch} aria-label="Video preview" />
            {!fullscreen && guides && (
              <div className="guides">
                <i />
                <i />
                <i />
                <i />
              </div>
            )}
            {point.x && <div className="center-guide vertical" />}
            {point.y && <div className="center-guide horizontal" />}
            {showBox && (
              <div
                className="picture-selection"
                style={{
                  left: (box.x / cw) * w,
                  top: (box.y / ch) * h,
                  width: (box.w / cw) * w,
                  height: (box.h / ch) * h,
                  transform: 'translate(-50%, -50%) rotate(' + box.rotation + 'deg)',
                }}
              >
                {['tl', 'tr', 'bl', 'br'].map(k => (
                  <span key={k} className={'resize-dot ' + k} onPointerDown={e => startDrag(e, 'scale')} />
                ))}
                <button
                  className="rotate-dot"
                  aria-label="Rotate on canvas"
                  onPointerDown={e => startDrag(e, 'rotate')}
                >
                  <RotateCw size={12} />
                </button>
              </div>
            )}
            {editTitle && <InlineTitle i={editTitle} w={w} h={h} />}
            {empty && (
              <div className="canvas-empty">
                <Frame size={32} />
                <strong>Start your edit</strong>
                <span>Drop media here or add a title</span>
              </div>
            )}
            {sampling && (
              <div className="preview-wait pick-hint">Click a color to remove · Esc to cancel</div>
            )}
            {wait && (
              <div className="preview-wait">
                <LoaderCircle className="spin" size={14} />
                Preparing preview
              </div>
            )}
          </div>
          {drop && (
            <div className="drop-message">{p.clips.length ? 'Add as overlay' : 'Add to timeline'}</div>
          )}
        </div>
      </div>
      <Controls fullscreen={fullscreen} />
    </main>
  )
}
