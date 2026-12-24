import { useState, useRef, useLayoutEffect, useEffect } from 'react'
import {
  Undo2,
  Redo2,
  MousePointer2,
  Scissors,
  Copy,
  Trash2,
  Magnet,
  Maximize2,
  LockKeyholeOpen,
  LockKeyhole,
  Eye,
  EyeOff,
  Volume2,
  VolumeX,
  Film,
  Music,
  Type,
  Layers,
  Flag,
  Plus,
  BetweenHorizontalEnd,
  Images,
  Minus,
} from 'lucide-react'
import {
  S,
  find,
  laneOf,
  media,
  watch,
  tc,
  emit,
  seek,
  time,
  source,
  select,
  commit,
  previewChange,
  finishChange,
  changeClip,
  undo,
  split,
  duplicate,
  remove,
  addMedia,
  importFiles,
  toast,
  locked,
  fitMain,
  pause,
  stamp,
  id,
} from './store'
import {
  duration,
  end,
  clamp,
  length,
  speed,
  byTime,
  track,
  items,
  audioGain,
  sliceMotion,
} from '../shared/model'
import { Button, Range, useSize, drag } from './ui'
const HEAD = 172,
  PAD = 14
export function Wave({ m, c, color = '#66ddc5', mini = false, offset = 0, width }) {
  const host = useRef(),
    canvas = useRef(),
    size = useSize(host)
  const data = m?.samples
  useLayoutEffect(() => {
    const el = canvas.current,
      w = width ?? size.width,
      h = size.height
    if (!data?.length || w <= 0 || !h) return
    el.width = w * 2
    el.height = h * 2
    const ctx = el.getContext('2d')
    ctx.scale(2, 2)
    ctx.fillStyle = color
    const start = c ? c.in / m.duration : 0,
      span = c ? (c.out - c.in) / m.duration : 1
    const total = size.width || 1,
      step = mini ? 3 : 2
    for (let x = 0; x < w; x += step) {
      const t = (offset + x) / total
      const lo = Math.floor((start + t * span) * data.length),
        hi = Math.ceil((start + (t + step / total) * span) * data.length)
      let v = 0
      for (let i = lo; i < Math.min(hi, data.length); i++) v = Math.max(data[i], v)
      const level = c ? audioGain(c, c.start + t * length(c)) * c.volume : 1
      const a = Math.min(h, Math.max(1.1, Math.pow(v / 255, 0.63) * h * 1.38 * level))
      ctx.fillRect(x, mini ? (h - a) / 2 : h - a, step - 0.7, a)
    }
  }, [data, size, c, offset, width, mini, color])
  return (
    <div ref={host} className={'wave ' + (mini ? 'mini' : '')}>
      <canvas ref={canvas} style={{ width: width ?? '100%', left: offset }} />
    </div>
  )
}
const labels = {
  titles: ['Text', Type],
  overlays: ['Overlay', Layers],
  clips: ['Video', Film],
  audio: ['Audio', Music],
}
function tracks(p) {
  return ['titles', 'overlays', 'clips', 'audio'].flatMap((k) => {
    const rows = new Map()
    if (k !== 'overlays') rows.set(0, [])
    for (const c of p[k] || []) {
      const index = c.track || 0
      if (!rows.has(index)) rows.set(index, [])
      rows.get(index).push(c)
    }
    const result = []
    for (const [index, list] of [...rows].sort(([a], [b]) => (k === 'audio' ? a - b : b - a))) {
      const groups = [[]]
      for (const c of [...list].sort(byTime)) {
        const bucket = groups.find((g) => !g.length || end(g.at(-1)) <= c.start + 0.00001)
        if (bucket) bucket.push(c)
        else groups.push([c])
      }
      for (const group of groups) result.push({ k, index, list: group })
    }
    return result
  })
}
function TrackHeader({ k, index }) {
  const [name, Icon] = labels[k],
    key = k + index,
    state = S.p.tracks?.[key] || {}
  const toggle = (field) =>
    commit({ ...S.p, tracks: { ...S.p.tracks, [key]: { ...state, [field]: !state[field] } } })
  return (
    <div className="track-label" style={{ width: HEAD }}>
      <Icon size={15} />
      <span>
        {name} {index + 1}
      </span>
      <Button
        label={(state.locked ? 'Unlock ' : 'Lock ') + name}
        active={state.locked}
        icon={state.locked ? LockKeyhole : LockKeyholeOpen}
        size={14}
        onClick={() => toggle('locked')}
      />
      {k !== 'audio' && (
        <Button
          label={(state.hidden ? 'Show ' : 'Hide ') + name}
          active={state.hidden}
          icon={state.hidden ? EyeOff : Eye}
          size={15}
          onClick={() => toggle('hidden')}
        />
      )}
      {k !== 'titles' && (
        <Button
          label={(state.muted ? 'Unmute ' : 'Mute ') + name}
          active={state.muted}
          icon={state.muted ? VolumeX : Volume2}
          size={15}
          onClick={() => toggle('muted')}
        />
      )}
    </div>
  )
}
export function trimPatch(c, side, target, p = S.p) {
  const k = laneOf(c, p),
    image = media(c.mediaId)?.type === 'image',
    rate = speed(c),
    min = Math.min(1 / p.fps, length(c))
  const others = k === 'clips' ? p.clips.filter((v) => v.id !== c.id) : []
  const before = Math.max(0, ...others.filter((x) => x.start < c.start).map(end))
  const after = Math.min(Infinity, ...others.filter((x) => x.start > c.start).map((x) => x.start))
  if (side === 'left') {
    const low = Math.max(before, image || k === 'titles' ? 0 : c.start - c.in / rate)
    const start = clamp(target, low, end(c) - min)
    if (k === 'titles') return { start }
    if (image) return { start, out: (end(c) - start) * rate }
    return { start, in: Math.max(0, c.in + (start - c.start) * rate) }
  }
  const max = image || k === 'titles' ? Infinity : c.start + (media(c.mediaId).duration - c.in) / rate
  const stop = clamp(target, c.start + min, Math.min(max, after))
  return k === 'titles' ? { end: stop } : { out: c.in + (stop - c.start) * rate }
}
function begin(e, c, side, pps, scroller) {
  if (e.button !== 0) return
  e.stopPropagation()
  if (locked(c)) return toast('Unlock this track to edit it.')
  pause()
  select(c.id)
  const k = laneOf(c),
    startX = scroller.scrollLeft,
    base = S.p
  const pointerAt = () =>
    clamp(
      (e.clientX - scroller.getBoundingClientRect().left - HEAD - PAD + startX) / pps,
      c.start,
      end(c),
    )
  if (S.tool === 'blade' && !side) {
    const t = Math.round(pointerAt() * base.fps) / base.fps
    seek(t)
    split(c, t)
    return
  }
  const points = [
    time.now,
    0,
    ...(base.markers || []).map((m) => m.time),
    ...items(base)
      .filter((i) => i.id !== c.id)
      .flatMap((i) => [i.start, end(i)]),
  ]
  let moved = false,
    final = base
  drag(
    e,
    (dx, dy, ev) => {
      if (!moved && Math.abs(dx) < 3 && Math.abs(dy) < 5) return
      moved = true
      const delta = (dx + scroller.scrollLeft - startX) / pps
      const anchor = side === 'right' ? end(c) : c.start
      let target = Math.max(0, Math.round((anchor + delta) * base.fps) / base.fps)
      let threshold = 7 / pps
      if (S.snap && !ev.altKey) {
        for (const n of points)
          for (const value of side ? [n] : [n, n - length(c)]) {
            if (value >= 0 && Math.abs(target - value) < threshold) {
              threshold = Math.abs(target - value)
              target = value
            }
          }
      }
      if (side) {
        const update = trimPatch(c, side, target, base),
          next = { ...c, ...update }
        final = changeClip(base, c, { ...update, ...sliceMotion(c, next.start, end(next)) })
      } else if (k === 'clips') {
        const list = [...base.clips].sort(byTime)
        const ix = list.findIndex((x) => x.id === c.id)
        const rest = list.filter((x) => x.id !== c.id)
        let updated = { ...c, start: target }
        const overlap = rest.some((x) => end(x) > target + 0.00001 && x.start < end(updated) - 0.00001)
        if (overlap && !ev.altKey) {
          const center = target + length(c) / 2
          let dest = rest.findIndex((v) => center < v.start + length(v) / 2)
          if (dest < 0) dest = rest.length
          const slots = list.map((x, i) => (i ? x.start - end(list[i - 1]) : x.start))
          rest.splice(dest, 0, c)
          let pos = 0
          final = {
            ...base,
            clips: rest.map((x, i) => {
              pos += slots[i]
              const start = Math.max(0, pos)
              pos += length(x)
              return { ...x, start }
            }),
          }
        } else {
          const nearest = rest.filter((v) => end(v) <= c.start + 0.00001).at(-1)
          if (overlap)
            updated.start = clamp(
              target,
              nearest ? end(nearest) : 0,
              (rest[ix]?.start ?? Infinity) - length(c),
            )
          final = { ...base, clips: fitMain(rest, updated) }
        }
      } else {
        const row = document.elementFromPoint(ev.clientX, ev.clientY)?.closest('.track')
        const track =
          row?.dataset.kind === k && !base.tracks?.[k + row.dataset.index]?.locked
            ? +row.dataset.index
            : c.track
        final = changeClip(base, c, {
          start: target,
          track,
          ...(k === 'titles' ? { end: target + length(c) } : {}),
        })
      }
      previewChange(final)
      const box = scroller.getBoundingClientRect()
      if (ev.clientX > box.right - 30) scroller.scrollLeft += 16
      if (ev.clientX < box.left + HEAD + 20) scroller.scrollLeft -= 16
    },
    () => {
      if (moved) finishChange(base, final, c.id)
      else if (!side) seek(Math.min(end(c) - 0.0001, Math.round(pointerAt() * base.fps) / base.fps))
    },
  )
}
function Clip({ c, k, pps, scroller, scroll, view }) {
  const m = media(c.mediaId),
    w = length(c) * pps,
    title = k === 'titles',
    audio = k === 'audio'
  const off = Math.max(0, Math.floor(scroll - c.start * pps - HEAD - PAD)),
    width = Math.max(0, Math.min(w - off, view + 8))
  const film = !title && !audio,
    step = 110
  const sound = m?.hasAudio && k !== 'titles'
  const name = title ? c.text : m.name
  return (
    <div
      data-id={c.id}
      className={'clip ' + k + (S.sel === c.id ? ' selected' : '') + (c.muted ? ' muted' : '')}
      style={{ left: PAD + c.start * pps, width: Math.max(2, w - 1) }}
      title={name + ' · ' + tc(length(c))}
      onPointerDown={(e) => begin(e, c, null, pps, scroller.current)}
      onContextMenu={(e) => {
        e.preventDefault()
        select(c.id, { menu: { x: e.clientX, y: e.clientY, clip: c } })
      }}
    >
      {film && (
        <div className="frames">
          {Array.from({ length: Math.ceil(width / step) + 1 }, (_, i) => {
            const x = (i + Math.floor(off / step)) * step,
              n = Math.min(11, Math.floor((12 * (c.in + (x * speed(c)) / pps)) / (m.duration || 1)))
            return (
              <div
                key={x}
                style={{
                  left: x,
                  width: step,
                  backgroundImage: m.thumb ? 'url("' + source(m, m.strip ? 'strip' : 'thumb') + '")' : '',
                  backgroundSize: m.strip ? '1200% 100%' : 'cover',
                  backgroundPosition: m.strip ? (100 * n) / 11 + '% center' : 'center',
                }}
              />
            )
          })}
        </div>
      )}
      {sound && <Wave m={m} c={c} offset={off} width={width} color={audio ? '#62dfc5' : '#d5fcff'} />}
      <div className="clip-name" style={{ left: off }}>
        {title ? (
          <Type size={14} />
        ) : audio ? (
          <Music size={13} />
        ) : m.type === 'image' ? (
          <Images size={13} />
        ) : (
          <Film size={13} />
        )}
        <span>{name}</span>
        {speed(c) !== 1 && <em>{speed(c)}×</em>}
        {c.muted && <VolumeX size={13} />}
      </div>
      {!!c.fadeIn && <div className="ramp start" style={{ width: c.fadeIn * pps }} />}
      {!!c.fadeOut && <div className="ramp end" style={{ width: c.fadeOut * pps }} />}
      {c.motion?.map((key) => (
        <b className="motion-key" key={key.at} style={{ left: key.at * 100 + '%' }} />
      ))}
      {['left', 'right'].map((side) => (
        <div
          key={side}
          className={'trim ' + side}
          title={'Trim ' + side}
          onPointerDown={(e) => begin(e, c, side, pps, scroller.current)}
        />
      ))}
    </div>
  )
}
export function marker() {
  const t = time.now,
    markers = S.p.markers || [],
    prev = markers.find((m) => Math.abs(m.time - t) < 0.001)
  commit({
    ...S.p,
    markers: prev ? markers.filter((m) => m !== prev) : [...markers, { id: id(), time: t }],
  })
}
function Ruler({ scroll, view, pps }) {
  const step =
    [1 / S.p.fps, 2 / S.p.fps, 0.1, 0.2, 0.5, 1, 2, 5, 10, 15, 30, 60, 120, 300, 600, 1800, 3600].find(
      (n) => n * pps > 72,
    ) || 7200
  const from = Math.floor(scroll / pps / step)
  return (
    <div className="ruler">
      <div className="counter" style={{ width: HEAD }}>
        <Timecode />
      </div>
      {Array.from({ length: Math.ceil(view / (step * pps)) + 2 }, (_, i) => {
        const t = (i + from) * step
        return (
          <div key={i} className="tick" style={{ left: HEAD + PAD + t * pps, width: step * pps }}>
            {step < 1 ? tc(t).slice(3) : t >= 3600 ? tc(t).slice(0, -3) : stamp(t)}
            {[1, 2, 3, 4].map((j) => (
              <i key={j} style={{ left: j * 20 + '%' }} />
            ))}
          </div>
        )
      })}
      {S.p.markers?.map((m) => (
        <button
          key={m.id}
          className="marker"
          title="Jump to marker · double-click to remove"
          onPointerDown={(e) => {
            e.stopPropagation()
            seek(m.time)
          }}
          onDoubleClick={marker}
          style={{ left: HEAD + PAD + m.time * pps }}
        >
          <Flag size={13} fill="currentColor" />
        </button>
      ))}
    </div>
  )
}
function Timecode() {
  const el = useRef()
  useLayoutEffect(() => watch((t) => (el.current.textContent = tc(t))), [S.p.fps])
  return <button ref={el} onClick={() => emit({ modal: 'time' })} title="Go to timecode" />
}
export function zoomTo(factor) {
  const vp = document.querySelector('.timeline-body')
  if (!vp) return
  const current = +vp.dataset.pps
  const z = factor ? clamp(current * factor, 0.01, 1600) : 0
  const center = time.now * current - vp.scrollLeft
  emit({ zoom: z })
  requestAnimationFrame(() => {
    vp.scrollLeft = z ? Math.max(0, time.now * z - clamp(center, 0, vp.clientWidth - HEAD - 50)) : 0
  })
}
export default function Timeline() {
  const scroller = useRef(),
    cursor = useRef(),
    size = useSize(scroller),
    [scroll, setScroll] = useState(0)
  const { p, sel, tool, snap, zoom } = S,
    d = duration(p),
    rows = tracks(p),
    selected = find()
  const fit = Math.max(0.01, (size.width - HEAD - 56) / Math.max(10, d)),
    pps = zoom || fit
  const width = Math.max(size.width, Math.ceil(HEAD + PAD + d * pps + 32))
  useLayoutEffect(
    () =>
      watch((t) => {
        const view = scroller.current,
          left = t * pps + PAD
        cursor.current.style.transform = 'translateX(' + (left - view.scrollLeft) + 'px)'
        if (S.playing && (left < view.scrollLeft || left > view.scrollLeft + view.clientWidth - HEAD - 8))
          view.scrollLeft = Math.max(0, left - 30)
      }),
    [pps],
  )
  useEffect(() => {
    const el = scroller.current
    const wheel = (e) => {
      if (e.ctrlKey || e.metaKey) {
        e.preventDefault()
        zoomTo(e.deltaY > 0 ? 0.85 : 1.18)
      }
    }
    el.addEventListener('wheel', wheel, { passive: false })
    return () => el.removeEventListener('wheel', wheel)
  }, [])
  function at(x) {
    return Math.max(
      0,
      (x - scroller.current.getBoundingClientRect().left + scroller.current.scrollLeft - HEAD - PAD) /
        pps,
    )
  }
  function scrub(e) {
    if (e.button !== 0 || e.target.closest('.track-label,.counter')) return
    pause()
    if (!e.target.closest('.ruler,.cursor')) select(null)
    const move = (x) => seek(Math.round(at(x) * p.fps) / p.fps)
    move(e.clientX)
    drag(e, (dx, dy, ev) => move(ev.clientX))
  }
  function closeGap(e) {
    if (!e.target.classList.contains('lane') || p.tracks?.clips0?.locked) return
    const t = at(e.clientX)
    const before = Math.max(0, ...p.clips.filter((c) => end(c) <= t).map(end))
    const after = Math.min(Infinity, ...p.clips.filter((c) => c.start >= t).map((c) => c.start))
    if (!Number.isFinite(after) || after <= before) return
    commit({
      ...p,
      clips: p.clips.map((c) => (c.start < after ? c : { ...c, start: c.start - after + before })),
    })
    seek(before)
  }
  function drop(e, k, track) {
    e.preventDefault()
    e.stopPropagation()
    let start = Math.round(at(e.clientX) * p.fps) / p.fps
    if (S.snap)
      for (const n of [0, time.now, ...items(p).flatMap((c) => [c.start, end(c)])])
        if (Math.abs(start - n) * pps < 9) start = n
    const m = media(e.dataTransfer.getData('rivet'))
    if (k === 'titles') k = 'overlays'
    if (m) addMedia(m, k, start, track)
    else if (e.dataTransfer.files.length) importFiles(e.dataTransfer.files, { k, start, track })
  }
  return (
    <section className="timeline panel">
      <header className="toolbar">
        <Button icon={Undo2} label="Undo (⌘ Z)" disabled={!S.undo.length} onClick={() => undo()} />
        <Button icon={Redo2} label="Redo (⌘ ⇧ Z)" disabled={!S.redo.length} onClick={() => undo(true)} />
        <i />
        <Button
          icon={MousePointer2}
          active={tool === 'select'}
          label="Selection tool (V)"
          onClick={() => emit({ tool: 'select' })}
        />
        <Button icon={Scissors} label="Split at playhead (S)" onClick={() => split()} />
        <Button icon={Copy} label="Duplicate (⌘ D)" disabled={!selected} onClick={() => duplicate()} />
        <Button
          icon={Trash2}
          label="Delete (Backspace)"
          disabled={!selected || locked(selected)}
          onClick={() => remove()}
        />
        <i />
        <Button icon={Flag} label="Toggle marker (M)" onClick={marker} />
        <Button
          icon={BetweenHorizontalEnd}
          label="Ripple delete mode (R)"
          active={S.ripple}
          onClick={() => emit({ ripple: !S.ripple })}
        />
        <Button icon={Magnet} active={snap} label="Snapping (N)" onClick={() => emit({ snap: !snap })} />
        <div className="spacer" />
        <Button icon={Maximize2} label="Fit timeline (Shift Z)" size={16} onClick={() => zoomTo(0)} />
        <i />
        <Button icon={Minus} label="Zoom out (-)" size={16} onClick={() => zoomTo(0.75)} />
        <Range
          label="Timeline zoom"
          min={Math.log(Math.min(fit / 2, 0.2))}
          max={Math.log(1600)}
          step={0.005}
          value={Math.log(pps)}
          onChange={(v) => zoomTo(Math.exp(v) / pps)}
        />
        <Button icon={Plus} label="Zoom in (+)" size={16} onClick={() => zoomTo(1.35)} />
      </header>
      <div
        className={'timeline-body ' + tool}
        ref={scroller}
        data-pps={pps}
        onPointerDown={scrub}
        onScroll={(e) => {
          setScroll(e.target.scrollLeft)
          cursor.current.style.transform =
            'translateX(' + (time.now * pps + PAD - e.target.scrollLeft) + 'px)'
        }}
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => drop(e, 'clips', 0)}
      >
        <div className="track-stack" style={{ width }}>
          <Ruler {...{ scroll, view: size.width, pps }} />
          {rows.map(({ k, index, list }, i) => (
            <div
              key={k + index + '_' + i}
              className={'track ' + k + (p.tracks?.[k + index]?.locked ? ' locked' : '')}
              data-kind={k}
              data-index={index}
              onDrop={(e) => drop(e, k, index)}
            >
              <TrackHeader {...{ k, index }} />
              <div
                className="lane"
                title={k === 'clips' ? 'Double-click a gap to close it' : undefined}
                onDoubleClick={k === 'clips' ? closeGap : undefined}
              >
                {list
                  .filter((c) => end(c) * pps >= scroll - PAD && c.start * pps < scroll + size.width)
                  .map((c) => (
                    <Clip key={c.id} {...{ k, c, pps, scroller, scroll, view: size.width }} />
                  ))}
              </div>
            </div>
          ))}
        </div>
      </div>
      <div className="cursor-wrap" style={{ left: HEAD }}>
        <div ref={cursor} className="cursor">
          <button aria-label="Drag playhead" onPointerDown={scrub} />
        </div>
      </div>
    </section>
  )
}
