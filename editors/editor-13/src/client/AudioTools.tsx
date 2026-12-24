import {
  ChevronLeft,
  ChevronRight,
  Diamond,
  LoaderCircle,
  RefreshCw,
  Scissors,
  Volume1,
} from 'lucide-react'
import { useEffect, useMemo, useState, type PointerEvent as RPointer } from 'react'
import {
  audibleSpans,
  duckCurve,
  levelAt,
  setLevel,
  timelineSpans,
  type Span,
  type WaveData,
} from '../shared/audio'
import {
  clamp,
  endOf,
  findItem,
  frame,
  isTitle,
  itemsOn,
  lengthOf,
  rate,
  round,
  tracksOf,
  type Asset,
  type Clip,
  type Track,
} from '../shared/model'
import { waveData } from './Waveform'
import { locked, patch, removePauses } from './actions'
import {
  beginGesture,
  closeDialog,
  edit,
  finishGesture,
  notify,
  pause,
  previewGesture,
  problem,
  retryPreview,
  seek,
  set,
  state,
  useEditor,
  useTransport,
} from './store'
import { Field, IconButton, Modal, Section, Select, Slider, pointerDrag } from './ui'

export function GainControl({ c, m, t }: { c: Clip; m: Asset; t: Track }) {
  const p = useEditor(s => s.p)
  const at = useTransport(s => clamp(s.time - c.start, 0, lengthOf(c)))
  const near = c.levels?.findIndex(v => Math.abs(v.at - at) < 0.5 / p.fps) ?? -1
  const before = c.levels?.findLast(v => v.at < at - 0.5 / p.fps)
  const after = c.levels?.find(v => v.at > at + 0.5 / p.fps)
  const value = levelAt(c.levels, at)
  function change(level: number) {
    edit(
      'Automate volume',
      draft => {
        const item = findItem(draft, c.id)!.item as Clip
        setLevel(item, at, level, 0.5 / p.fps)
      },
      'level' + c.id,
    )
  }
  const others = tracksOf(p).some(
    v =>
      v.id !== t.id &&
      v.group !== 'titles' &&
      itemsOn(p, v).some(item => !isTitle(item) && state().assets[item.mediaId]?.hasAudio),
  )
  return (
    <>
      <Section
        title="Volume automation"
        actions={
          <div className="key-buttons">
            <IconButton
              tip="Previous volume point"
              size={13}
              icon={ChevronLeft}
              disabled={!before}
              onClick={() => {
                pause()
                seek(c.start + before!.at, false)
              }}
            />
            <IconButton
              icon={Diamond}
              size={14}
              className={near >= 0 ? 'keyed' : ''}
              tip={near >= 0 ? 'Remove volume point' : 'Add volume point'}
              onClick={() => {
                if (near >= 0)
                  patch(
                    c.id,
                    { levels: c.levels!.filter((_, j) => j !== near) },
                    'Remove volume point',
                    false,
                  )
                else change(value)
              }}
            />
            <IconButton
              tip="Next volume point"
              size={13}
              icon={ChevronRight}
              disabled={!after}
              onClick={() => {
                pause()
                seek(c.start + after!.at, false)
              }}
            />
          </div>
        }
        reset={() => patch(c.id, { levels: undefined }, 'Clear volume points', false)}
      >
        <Slider label="Level" value={value} onChange={change} />
        <p className="hint">
          Adjust the level at the playhead or drag points on the waveform. Double-click a point to remove
          it.
        </p>
        {others && (
          <button
            className="secondary"
            onClick={() => {
              pause()
              set({ dialog: 'ducking' })
            }}
          >
            <Volume1 size={15} />
            Duck under another track
          </button>
        )}
      </Section>
      <div className="inspector-actions">
        <button
          className="secondary"
          disabled={m.waveform === undefined}
          onClick={() => {
            if (m.waveform === false) return void retryPreview(m.id)
            pause()
            set({ dialog: 'silence' })
          }}
        >
          {m.waveform ? (
            <Scissors size={14} />
          ) : m.waveform === false ? (
            <RefreshCw size={14} />
          ) : (
            <LoaderCircle size={14} className="spin" />
          )}
          {m.waveform
            ? 'Remove silence'
            : m.waveform === false
              ? 'Retry audio analysis'
              : 'Analyzing sound…'}
        </button>
      </div>
    </>
  )
}
export function GainLine({ c }: { c: Clip }) {
  const fps = useEditor(s => s.p.fps)
  const len = lengthOf(c)
  const points = c.levels || []
  function drag(e: RPointer, idx?: number) {
    if (e.button !== 0 || locked(c.id)) return
    e.stopPropagation()
    e.preventDefault()
    pause()
    const bounds = (e.currentTarget.closest('.gain-line') as HTMLElement).getBoundingClientRect()
    const x = (e.clientX - bounds.left) / bounds.width
    const at = clamp(frame(x * len, fps), 0, len)
    const old = idx === undefined ? undefined : points[idx]
    let did = false
    pointerDrag(
      m => {
        if (!did && Math.abs(m.clientX - e.clientX) + Math.abs(m.clientY - e.clientY) < 2) return
        if (!did) {
          beginGesture('Adjust volume point')
          did = true
        }
        const value = clamp(1 - (m.clientY - bounds.top) / bounds.height)
        const desired = frame(((m.clientX - bounds.left) / bounds.width) * len, fps)
        previewGesture(p => {
          const item = findItem(p, c.id)!.item as Clip
          if (idx === undefined) setLevel(item, at, value, 0.5 / fps)
          else {
            const low = idx ? points[idx - 1].at + 0.0001 : 0
            const high = idx + 1 < points.length ? points[idx + 1].at - 0.0001 : len
            item.levels![idx] = {
              at: clamp(old!.at === 0 || old!.at === len ? old!.at : desired, low, high),
              value,
            }
          }
        })
      },
      cancel => {
        if (did) finishGesture(cancel)
        else if (!cancel && idx == null) {
          edit('Add volume point', p =>
            setLevel(findItem(p, c.id)!.item as Clip, at, levelAt(c.levels, at), 0.5 / fps),
          )
          seek(c.start + at, false)
        } else if (!cancel && old) seek(c.start + old.at, false)
      },
      'ns-resize',
    )
  }
  const coords =
    '0,' +
    100 * (1 - levelAt(points, 0)) +
    ' ' +
    points.map(k => (k.at / len) * 100 + ',' + (1 - k.value) * 100).join(' ') +
    ' 100,' +
    100 * (1 - levelAt(points, len))
  return (
    <div className={'gain-line' + (points.length ? ' automated' : '')}>
      <svg viewBox="0 0 100 100" preserveAspectRatio="none">
        <polyline points={coords} className="gain-path" vectorEffect="non-scaling-stroke" />
        <polyline
          points={coords}
          className="gain-hit"
          data-tip="Click to add a volume point"
          vectorEffect="non-scaling-stroke"
          onPointerDown={e => drag(e)}
        />
      </svg>
      {points.map((point, idx) => (
        <button
          className="level-dot"
          key={idx}
          data-tip={Math.round(point.value * 100) + '% · Double-click to remove'}
          aria-label={'Volume point ' + (idx + 1)}
          style={{ left: (point.at / len) * 100 + '%', top: (1 - point.value) * 100 + '%' }}
          onPointerDown={e => drag(e, idx)}
          onDoubleClick={e => {
            e.stopPropagation()
            patch(c.id, { levels: points.filter((_, k) => k !== idx) }, 'Remove volume point', false)
          }}
        />
      ))}
    </div>
  )
}
export function SilenceDialog({ c }: { c: Clip }) {
  const [threshold, setThreshold] = useState(-34),
    [quiet, setQuiet] = useState(0.55),
    [pad, setPad] = useState(0.12)
  const [wave, setWave] = useState<WaveData>()
  const [error, setError] = useState(false)
  useEffect(() => {
    void waveData(c.mediaId)
      .then(setWave)
      .catch(() => setError(true))
  }, [c.mediaId])
  const regions = useMemo(
    () => (wave ? audibleSpans(c, wave, threshold, quiet, pad) : []),
    [c, wave, threshold, quiet, pad],
  )
  const kept = regions.reduce((s, v) => s + (v.end - v.start) / rate(c), 0)
  const removed = lengthOf(c) - kept
  return (
    <Modal
      title="Remove silence"
      width={485}
      subtitle="Find quiet sections and join the remaining takes."
      footer={
        <>
          <button className="ghost" onClick={closeDialog}>
            Cancel
          </button>
          <button
            className="primary"
            disabled={!wave || !regions.length || removed < 0.01}
            onClick={() => {
              closeDialog()
              removePauses(c.id, regions)
            }}
          >
            <Scissors size={15} />
            Apply cuts
          </button>
        </>
      }
    >
      <div className="silence-map">
        {regions.map(r => (
          <i
            key={r.start}
            style={{
              left: ((r.start - c.in) / (c.out - c.in)) * 100 + '%',
              width: ((r.end - r.start) / (c.out - c.in)) * 100 + '%',
            }}
          />
        ))}
      </div>
      <p className="cut-summary">
        {error
          ? 'Could not load the waveform.'
          : !wave
            ? 'Reading audio…'
            : !regions.length
              ? 'No sound above this threshold.'
              : removed < 0.01
                ? 'No pauses found at these settings.'
                : round(removed, 2) +
                  ' s removed · ' +
                  regions.length +
                  ' section' +
                  (regions.length > 1 ? 's' : '') +
                  ' kept · ' +
                  round(kept, 2) +
                  ' s total'}
      </p>
      <div className="modal-form">
        <Slider
          label="Threshold"
          value={threshold}
          min={-48}
          max={-8}
          step={1}
          scale={1}
          suffix="dB"
          onChange={setThreshold}
        />
        <Slider
          label="Min. silence"
          value={quiet}
          min={0.1}
          max={3}
          step={0.05}
          scale={1}
          suffix="s"
          digits={2}
          onChange={setQuiet}
        />
        <Slider
          label="Keep margin"
          value={pad}
          min={0}
          max={0.5}
          step={0.01}
          scale={1}
          suffix="s"
          digits={2}
          onChange={setPad}
        />
        <p className="hint">
          Green sections will stay. This changes the selected clip and closes gaps on its track. You can
          undo all cuts in one step.
        </p>
      </div>
    </Modal>
  )
}
export function DuckingDialog({ c }: { c: Clip }) {
  const { p, assets } = state()
  const track = findItem(p, c.id)!.track
  const options = tracksOf(p).filter(
    t =>
      t.id !== track &&
      t.group !== 'titles' &&
      itemsOn(p, t).some(i => !isTitle(i) && assets[i.mediaId]?.hasAudio),
  )
  const [target, setTarget] = useState(options[0]?.id)
  const [level, setLevel] = useState(0.23),
    [ramp, setRamp] = useState(0.28),
    [busy, setBusy] = useState(false)
  const apply = async () => {
    setBusy(true)
    try {
      const lane = options.find(t => t.id === target)!
      const clips = itemsOn(p, lane).filter(
        (i): i is Clip =>
          !isTitle(i) && assets[i.mediaId]?.hasAudio && !i.muted && !i.disabled && i.freeze == null,
      )
      const spans: Span[] = []
      for (const src of clips) {
        if (endOf(src) <= c.start || src.start >= endOf(c)) continue
        if (!assets[src.mediaId].waveform) {
          spans.push({ start: src.start, end: endOf(src) })
          continue
        }
        const wave = await waveData(src.mediaId)
        spans.push(...timelineSpans(src, audibleSpans(src, wave, -38, 0.45, 0.1)))
      }
      const levels = duckCurve(c, spans, level, ramp)
      if (!levels.length) {
        notify('No overlapping sound was found on this track.', true)
        return
      }
      patch(c.id, { levels }, 'Duck audio', false)
      closeDialog()
    } catch (e) {
      problem(e)
    } finally {
      setBusy(false)
    }
  }
  return (
    <Modal
      title="Duck audio"
      width={453}
      footer={
        <>
          <button className="ghost" onClick={closeDialog}>
            Cancel
          </button>
          <button className="primary" onClick={apply} disabled={busy || !target}>
            Apply ducking
          </button>
        </>
      }
    >
      <div className="modal-form">
        <p className="hint">
          Lower this clip while another track is audible. This replaces its volume points. The clip volume
          stays unchanged.
        </p>
        <Field label="Listen to">
          <Select aria-label="Listen to track" value={target} onChange={e => setTarget(e.target.value)}>
            {options.map(t => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
          </Select>
        </Field>
        <Slider label="Lower to" value={level} onChange={setLevel} />
        <Slider
          label="Ramp"
          value={ramp}
          min={0.02}
          max={2}
          scale={1}
          suffix="s"
          digits={2}
          onChange={setRamp}
        />
      </div>
    </Modal>
  )
}
