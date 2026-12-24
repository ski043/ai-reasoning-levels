import React, { useLayoutEffect, useEffect, useState, useRef, memo } from 'react'
import {
  MousePointer2,
  Scissors,
  Copy,
  Trash2,
  Magnet,
  Flag,
  ZoomIn,
  ZoomOut,
  Volume2,
  VolumeX,
  Type,
  Video,
  Music2,
  Lock,
  LockOpen,
  Eye,
  EyeOff,
  Layers2,
  Image,
  Film,
  Plus,
  ChevronsLeftRight,
  SquareSplitHorizontal,
  UnfoldHorizontal,
  FoldHorizontal,
} from 'lucide-react'
import {
  closeGaps,
  clock,
  useStore,
  S,
  set,
  select,
  dragClip,
  pretty,
  addMarker,
  duplicate,
  remove,
  split,
  edit,
  uid,
  locate,
  fileUrl,
  addMedia,
  importFiles,
  magnet,
  modal,
} from './store'
import { duration, end, length, clamp, track } from '../shared/model'
import { Btn, Range, listenDrag } from './common'
import { Time } from './Player'
const peakCache = new Map()
export const Wave = memo(function Wave({ id, from = 0, to = 1, volume = 1, fadeIn = 0, fadeOut = 0 }) {
  const ref = useRef()
  useEffect(() => {
    const canvas = ref.current
    let data,
      alive = true
    const draw = () => {
      if (!alive || !data) return
      const ctx = canvas.getContext('2d')
      const w = Math.min(16000, 2 * canvas.clientWidth),
        h = canvas.clientHeight * 2
      canvas.width = w
      canvas.height = h
      const span = (to - from) * data.length
      ctx.fillStyle = 'currentColor'
      ctx.fillStyle = getComputedStyle(canvas).color
      const step = 4
      for (let x = 0; x < w; x += step) {
        const pos = from * data.length + (span * x) / w
        let v = 0
        for (let i = Math.floor(pos); i < Math.ceil(pos + (span * step) / w); i++)
          v = Math.max(v, data[i] || 0)
        const a = Math.max(
          1,
          h *
            Math.min(
              1,
              (v / 255) ** 0.83 *
                volume *
                (fadeIn ? Math.min(1, x / w / fadeIn) : 1) *
                (fadeOut ? Math.min(1, (1 - x / w) / fadeOut) : 1),
            ),
        )
        ctx.fillRect(x, (h - a) / 2, 2.75, a)
      }
    }
    if (!peakCache.has(id))
      peakCache.set(
        id,
        fetch(fileUrl(id, 'peaks.json')).then((r) => r.json()),
      )
    peakCache
      .get(id)
      .then((d) => {
        data = d
        draw()
      })
      .catch(() => peakCache.delete(id))
    const resize = new ResizeObserver(draw)
    resize.observe(canvas)
    return () => {
      alive = false
      resize.disconnect()
    }
  }, [id, from, to, volume, fadeIn, fadeOut])
  return <canvas className="wave" ref={ref} />
})
const Strip = memo(function Strip({ m, from, to, width }) {
  const n = m.type === 'image' ? 1 : Math.min(64, Math.max(1, Math.ceil(m.duration * 2)))
  const count = Math.min(240, Math.max(1, Math.round(width / 94)))
  return (
    <div className="strip">
      {Array.from({ length: count }, (_, i) => {
        const frame =
          m.type === 'image'
            ? 0
            : Math.max(
                0,
                Math.min(n - 1, Math.floor(((from + ((to - from) * i) / count) / m.duration) * n)),
              )
        return (
          <div
            key={i}
            style={{
              backgroundImage: 'url(' + fileUrl(m.id, 'strip.jpg') + ')',
              backgroundSize: n * 100 + '% 100%',
              backgroundPosition: (n === 1 ? 0 : (frame / (n - 1)) * 100) + '% 50%',
            }}
          />
        )
      })}
    </div>
  )
})
const icons = { titles: Type, clips: Video, overlays: Layers2, audio: Music2 }
const labels = { titles: 'Text', clips: 'Video', overlays: 'Overlay', audio: 'Audio' }
const rows = (p) => {
  const result = []
  for (const k of ['titles', 'overlays', 'clips', 'audio']) {
    const count = Math.max(
      k === 'overlays' ? 0 : 1,
      p.lanes?.[k] || 0,
      ...(p[k] || []).map((c) => (c.lane || 0) + 1),
    )
    for (let i = count - 1; i >= 0; i--)
      result.push({ k, lane: i, id: k + i, state: p.tracks?.[k + i] || {} })
  }
  return result
}
function TimelineClip({ c, k, lane, pps, seek }) {
  const m = S.byId[c.mediaId],
    d = duration(c)
  const width = d * pps
  const audio = k === 'audio',
    title = k === 'titles'
  const Icon = title ? Type : audio ? Music2 : m?.type === 'image' ? Image : Film
  function start(e, action = 'move') {
    if (e.button !== 0) return
    e.stopPropagation()
    clock.pause()
    select(c.id)
    if (S.tool === 'blade') {
      split(c.id, seek(e))
      return
    }
    if (locate(c.id).locked) return
    const base = S.project,
      key = 'drag' + uid()
    const scroll = e.target.closest('.tracks')
    const left = scroll.scrollLeft
    let moved = false
    listenDrag(
      e,
      (ev) => {
        const delta = (ev.clientX - e.clientX + scroll.scrollLeft - left) / pps
        if (!moved && Math.abs(delta * pps) < 3 && Math.abs(ev.clientY - e.clientY) < 6) return
        moved = true
        const bounds = scroll.getBoundingClientRect()
        if (ev.clientX > bounds.right - 18) scroll.scrollLeft += 12
        if (ev.clientX < bounds.left + 140) scroll.scrollLeft -= 12
        const row = document.elementFromPoint(ev.clientX, ev.clientY)?.closest('[data-lane]')
        let to = row?.dataset.track || k
        if (to !== k && !(['clips', 'overlays'].includes(to) && ['clips', 'overlays'].includes(k)))
          to = k
        dragClip(
          base,
          c.id,
          action,
          delta,
          to,
          row?.dataset.track === to ? +row.dataset.lane : lane,
          key,
        )
      },
      () => {
        if (!moved && action === 'move') clock.seek(seek(e))
      },
    )
  }
  return (
    <div
      className={'clip ' + k + (S.selection === c.id ? ' selected' : '') + (c.muted ? ' muted' : '')}
      data-clip={c.id}
      style={{ left: c.start * pps, width: Math.max(3, width) }}
      onPointerDown={(e) => start(e)}
      onDoubleClick={() => {
        if (title) modal('text')
      }}
      onContextMenu={(e) => {
        e.preventDefault()
        select(c.id)
        set({ context: { x: e.clientX, y: e.clientY } })
      }}
    >
      <div className="clipLabel">
        <Icon size={12} />
        <span>{title ? c.text : m?.name}</span>
        {c.speed && c.speed !== 1 ? <em>{c.speed}×</em> : null}
      </div>
      {!title && !audio && m && <Strip m={m} width={width} from={c.in} to={c.out} />}
      {!title && m?.hasAudio && (
        <Wave
          id={m.id}
          from={c.in / m.duration}
          to={c.out / m.duration}
          volume={c.muted ? 0 : c.volume}
          fadeIn={c.fadeIn / d}
          fadeOut={(c.audioFadeOut ?? c.fadeOut) / d}
        />
      )}
      {!!c.fadeIn && <div className="fadeLeft" style={{ width: (c.fadeIn / d) * 100 + '%' }} />}
      {!!c.fadeOut && <div className="fadeRight" style={{ width: (c.fadeOut / d) * 100 + '%' }} />}
      {width > 60 &&
        !S.project.tracks?.[k + lane]?.locked &&
        ['fadeIn', 'fadeOut'].map((key) => {
          const left = key === 'fadeIn'
          return (
            <button
              key={key}
              className="fadeHandle"
              title={left ? 'Drag fade in' : 'Drag fade out'}
              style={{
                [left ? 'left' : 'right']: Math.max(11, Math.min(width - 19, (c[key] || 0) * pps - 4)),
              }}
              onPointerDown={(e) => {
                e.stopPropagation()
                select(c.id)
                const group = 'drag' + uid()
                listenDrag(e, (ev) => {
                  const time = clamp(
                    (c[key] || 0) + ((left ? 1 : -1) * (ev.clientX - e.clientX)) / pps,
                    0,
                    d,
                  )
                  edit((p) => {
                    const item = locate(c.id, p).c
                    item[key] = Math.min(d, Math.round(time * p.fps) / p.fps)
                    if (!left) delete item.audioFadeOut
                  }, group)
                })
              }}
            />
          )
        })}
      <div aria-label="Trim start" className="handle left" onPointerDown={(e) => start(e, 'left')} />
      <div aria-label="Trim end" className="handle right" onPointerDown={(e) => start(e, 'right')} />
    </div>
  )
}
const gutter = 132
export function Timeline() {
  const { project: p, selection, zoom, tool, snap, ripple } = useStore()
  const [width, setWidth] = useState(1000),
    [menu, toggle] = useState(false),
    [drop, highlight] = useState('')
  const viewport = useRef(),
    head = useRef(),
    guide = useRef()
  const total = length(p)
  const fit = Math.min(90, Math.max(0.001, (width - gutter - 40) / Math.max(10, total)))
  const pps = zoom || fit
  const contentWidth = Math.max(width - gutter, Math.ceil(Math.max(10, total) * pps) + 40)
  const list = rows(p)
  useLayoutEffect(() => {
    const ro = new ResizeObserver(([entry]) => setWidth(entry.contentRect.width))
    ro.observe(viewport.current)
    return () => ro.disconnect()
  }, [])
  useLayoutEffect(() => {
    S.pps = pps
    const update = (t) => {
      if (!head.current) return
      head.current.style.transform = 'translateX(' + t * pps + 'px)'
      const v = viewport.current
      if (S.playing && (t * pps > v.scrollLeft + v.clientWidth - gutter - 10 || t * pps < v.scrollLeft))
        v.scrollLeft = Math.max(t * pps - 24, 0)
    }
    const view = viewport.current
    const clipHead = () => {
      head.current.style.visibility = clock.time * pps < view.scrollLeft ? 'hidden' : 'visible'
    }
    view.addEventListener('scroll', clipHead)
    update(clock.time)
    clipHead()
    const stop = clock.listen((t) => {
      update(t)
      clipHead()
    })
    return () => {
      stop()
      view.removeEventListener('scroll', clipHead)
    }
  }, [pps, p.id])
  function toggleState(id, key) {
    edit((v) => {
      v.tracks ??= {}
      v.tracks[id] ??= {}
      v.tracks[id][key] = !v.tracks[id][key]
    })
  }
  const seek = (e) => {
    const v = viewport.current
    return Math.max(0, (e.clientX - v.getBoundingClientRect().left - gutter + v.scrollLeft) / pps)
  }
  function scrub(e) {
    if (e.button !== 0) return
    clock.pause()
    const go = (ev) => clock.seek(Math.round(seek(ev) * p.fps) / p.fps)
    go(e)
    listenDrag(e, go)
  }
  const every =
    [
      1 / p.fps,
      2 / p.fps,
      5 / p.fps,
      0.25,
      0.5,
      1,
      2,
      3,
      5,
      10,
      15,
      30,
      60,
      120,
      300,
      600,
      1200,
      3600,
      7200,
      14400,
      43200,
    ].find((v) => v * pps > 66) || 86400
  const interval = every * pps
  function scale(v) {
    const value = clamp(v, Math.min(0.1, fit), Math.max(600, p.fps * 14))
    const scroll = viewport.current
    const x = clock.time * pps - scroll.scrollLeft
    set({ zoom: value })
    requestAnimationFrame(
      () => (scroll.scrollLeft = Math.max(0, clock.time * value - clamp(x, 0, width - gutter))),
    )
  }
  function onDrop(e, k, lane) {
    e.preventDefault()
    e.stopPropagation()
    highlight('')
    const at = magnet(seek(e))
    if (e.dataTransfer.files.length) return importFiles(e.dataTransfer.files, { at, k, lane })
    const id = e.dataTransfer.getData('cutline/media')
    if (id) addMedia(S.byId[id], at, k, lane)
  }
  function addRow(k) {
    const count = list.filter((r) => r.k === k).length
    edit((v) => {
      v.lanes ??= {}
      v.lanes[k] = count + 1
    })
    toggle(false)
  }
  return (
    <div
      className="timeline"
      onPointerLeave={() => {
        guide.current.style.display = 'none'
      }}
    >
      <div className="bar tools">
        <Btn
          label="Selection tool (V)"
          active={tool === 'select'}
          onClick={() => set({ tool: 'select' })}
        >
          <MousePointer2 size={17} fill="currentColor" />
        </Btn>
        <Btn
          label="Blade tool (B)"
          icon={Scissors}
          active={tool === 'blade'}
          onClick={() => set({ tool: 'blade' })}
        />
        <i />
        <Btn
          icon={SquareSplitHorizontal}
          label="Split at playhead (S)"
          disabled={!selection}
          onClick={() => split()}
        />
        <Btn label="Duplicate (⌘D)" icon={Copy} disabled={!selection} onClick={() => duplicate()} />
        <Btn label="Delete (Backspace)" icon={Trash2} disabled={!selection} onClick={() => remove()} />
        <i />
        <Btn
          label="Snap to edges (N)"
          icon={Magnet}
          active={snap}
          onClick={() => set({ snap: !snap })}
        />
        <Btn
          label="Ripple delete mode"
          icon={ChevronsLeftRight}
          active={ripple}
          onClick={() => set({ ripple: !ripple })}
        />
        <Btn label="Close all main track gaps" icon={FoldHorizontal} onClick={closeGaps} />
        <Btn label="Toggle marker (M)" icon={Flag} onClick={addMarker} />
        <div className="stretch" />
        <Btn
          label="Fit timeline (Shift Z)"
          icon={UnfoldHorizontal}
          onClick={() => {
            set({ zoom: 0 })
            viewport.current.scrollLeft = 0
          }}
        />
        <i />
        <Btn icon={ZoomOut} label="Zoom out (-)" onClick={() => scale(pps / 1.4)} />
        <Range
          label="Timeline zoom"
          min={Math.log(fit / 3)}
          max={Math.log(Math.max(600, p.fps * 14))}
          step={0.001}
          value={Math.log(pps)}
          onChange={(v) => scale(Math.exp(v))}
        />
        <Btn icon={ZoomIn} label="Zoom in (+)" onClick={() => scale(pps * 1.4)} />
      </div>
      <div
        className={'tracks ' + (tool === 'blade' ? 'blade' : '')}
        ref={viewport}
        onWheel={(e) => {
          if (e.ctrlKey || e.metaKey) scale(pps * Math.exp(-e.deltaY * 0.008))
        }}
        onPointerMove={(e) => {
          if (tool === 'blade') {
            guide.current.style.display = 'block'
            guide.current.style.transform = 'translateX(' + seek(e) * pps + 'px)'
          }
        }}
        onDragLeave={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget)) highlight('')
        }}
      >
        <div className="trackbody" style={{ minWidth: gutter + contentWidth }}>
          <div className="ruler">
            <div className="trackTitle clock">
              <Time />
              <button title="Add track" onClick={() => toggle(!menu)}>
                <Plus size={15} />
              </button>
            </div>
            <div
              className="ticks"
              style={{ backgroundSize: interval / 5 + 'px 5px' }}
              onPointerDown={scrub}
            >
              {Array.from({ length: Math.min(5000, Math.ceil(contentWidth / interval)) }, (_, i) => (
                <span key={i} style={{ left: i * interval }}>
                  {every < 1 ? pretty(i * every, true, p.fps).slice(3) : pretty(i * every)}
                </span>
              ))}
              {p.markers?.map((m, i) => (
                <button
                  className="marker"
                  key={i}
                  title={m.name + ' · double-click to remove'}
                  style={{ left: m.time * pps }}
                  onPointerDown={(e) => {
                    e.stopPropagation()
                    clock.seek(m.time)
                  }}
                  onDoubleClick={() => edit((v) => v.markers.splice(i, 1))}
                >
                  <Flag size={13} fill="currentColor" />
                </button>
              ))}
            </div>
          </div>
          {list.map(({ k, lane, id, state }) => {
            const Icon = icons[k],
              label = labels[k] + (lane ? ' ' + (lane + 1) : '')
            return (
              <div
                key={id}
                className={
                  'row ' + k + (state.locked ? ' locked' : '') + (state.hidden ? ' hiddenTrack' : '')
                }
              >
                <div className="trackTitle">
                  <Icon size={15} />
                  <span>{label}</span>
                  {(k === 'audio' || k === 'clips' || k === 'overlays') && (
                    <Btn
                      label={(state.muted ? 'Unmute ' : 'Mute ') + label}
                      icon={state.muted ? VolumeX : Volume2}
                      size={14}
                      active={state.muted}
                      onClick={() => toggleState(id, 'muted')}
                    />
                  )}
                  {k !== 'audio' && (
                    <Btn
                      label={(state.hidden ? 'Show ' : 'Hide ') + label}
                      icon={state.hidden ? EyeOff : Eye}
                      size={14}
                      active={state.hidden}
                      onClick={() => toggleState(id, 'hidden')}
                    />
                  )}
                  <Btn
                    label={(state.locked ? 'Unlock ' : 'Lock ') + label}
                    icon={state.locked ? Lock : LockOpen}
                    size={13}
                    active={state.locked}
                    onClick={() => toggleState(id, 'locked')}
                  />
                </div>
                <div
                  data-track={k}
                  data-lane={lane}
                  className={'lane' + (drop === id ? ' dropping' : '')}
                  onPointerDown={scrub}
                  onDrop={(e) => onDrop(e, k, lane)}
                  onDragOver={(e) => {
                    e.preventDefault()
                    highlight(id)
                  }}
                >
                  {(p[k] || [])
                    .filter((c) => (c.lane || 0) === lane)
                    .map((c) => (
                      <TimelineClip key={c.id} {...{ c, k, lane, pps, seek }} />
                    ))}
                  {!total && k === 'clips' && <div className="dropHint">Drag video or images here</div>}
                </div>
              </div>
            )
          })}
          <div className="filler" onPointerDown={scrub} />
          <div className="playhead" ref={head} onPointerDown={scrub}>
            <i />
          </div>
          <div className="bladeLine" ref={guide} />
        </div>
      </div>
      {menu && (
        <>
          <div className="dismiss" onClick={() => toggle(false)} />
          <div className="popover tracksMenu">
            {['overlays', 'audio', 'titles'].map((k) => (
              <button key={k} onClick={() => addRow(k)}>
                <Plus size={14} />
                {labels[k]} track
              </button>
            ))}
            {['overlays', 'audio', 'titles']
              .filter(
                (k) =>
                  list.filter((r) => r.k === k).length > (k === 'overlays' ? 0 : 1) &&
                  !p[k]?.some((c) => (c.lane || 0) === list.filter((r) => r.k === k).length - 1),
              )
              .map((k) => (
                <button
                  key={k}
                  onClick={() => {
                    edit((v) => v.lanes[k]--)
                    toggle(false)
                  }}
                >
                  Remove empty {labels[k].toLowerCase()} track
                </button>
              ))}
          </div>
        </>
      )}
    </div>
  )
}
