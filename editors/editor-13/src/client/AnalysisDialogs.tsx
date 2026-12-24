import { AudioLines, ChevronLeft, ChevronRight, Flag, LoaderCircle, Scissors } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { type AudioStats, type Shot, cutPoints, normalization } from '../shared/analysis'
import {
  type Asset,
  type Clip,
  clamp,
  lengthOf,
  rate,
  round,
  sourceTime,
  timecode,
  uid,
} from '../shared/model'
import { patch, splitScenes } from './actions'
import { playbackUrl, request } from './api'
import { closeDialog, edit, message, notify, seek, useEditor } from './store'
import { Field, IconButton, Modal, Select, Slider, Toggle } from './ui'

function useScan<T>(c: Clip, kind: 'loudness' | 'scenes') {
  const [error, setError] = useState('')
  const [data, setData] = useState<T>()
  useEffect(() => {
    const ctrl = new AbortController()
    request<T>(
      'media/' + c.mediaId + '/' + kind,
      'POST',
      { in: c.in, out: c.out, speed: rate(c), equalizer: kind === 'loudness' ? c.equalizer : undefined },
      ctrl.signal,
    )
      .then(d => {
        if (!ctrl.signal.aborted) setData(d)
      })
      .catch(e => {
        if (!ctrl.signal.aborted) setError(message(e))
      })
    return () => ctrl.abort()
  }, [c.mediaId, c.in, c.out, c.speed, c.equalizer, kind])
  return { error, data }
}
function Pending({ error, label }: { error: string; label: string }) {
  return error ? (
    <p className="error-message" role="alert">
      {error}
    </p>
  ) : (
    <div className="empty-state">
      <LoaderCircle className="spin" size={22} />
      <strong>{label}</strong>
      <p>Scanning the selected part of the source. You can cancel at any time.</p>
    </div>
  )
}
export function LoudnessDialog({ c }: { c: Clip }) {
  const { error, data } = useScan<AudioStats>(c, 'loudness')
  const [mode, setMode] = useState('lufs')
  const [target, setTarget] = useState(-16),
    [peak, setPeak] = useState(-1)
  const peakOnly = mode === 'peak'
  const result = data && normalization(data, peakOnly ? peak : target, peakOnly)
  const apply = () => {
    if (!result) return
    patch(c.id, { trimDb: result.trimDb, volume: 1 }, 'Normalize audio', false)
    closeDialog()
    notify('Normalized clip audio')
  }
  return (
    <Modal
      title="Normalize audio"
      width={450}
      footer={
        <>
          <button className="ghost" onClick={closeDialog}>
            Cancel
          </button>
          <button className="primary" disabled={!result} onClick={apply}>
            <AudioLines size={15} />
            Apply gain
          </button>
        </>
      }
    >
      {!data ? (
        <Pending error={error} label="Measuring loudness…" />
      ) : (
        <div className="modal-form">
          <div className="measured">
            <div>
              <small>Source loudness</small>
              <strong>{data.lufs == null ? '—' : round(data.lufs, 1) + ' LUFS'}</strong>
            </div>
            <div>
              <small>True peak</small>
              <strong>{data.peakDb == null ? '—' : round(data.peakDb, 1) + ' dBTP'}</strong>
            </div>
          </div>
          <Field label="Method">
            <Select aria-label="Normalization method" value={mode} onChange={e => setMode(e.target.value)}>
              <option value="lufs">Integrated loudness</option>
              <option value="peak">True peak</option>
            </Select>
          </Field>
          {peakOnly ? (
            <Slider
              label="Target"
              min={-18}
              max={-1}
              step={0.5}
              scale={1}
              digits={1}
              suffix="dB"
              value={peak}
              onChange={setPeak}
            />
          ) : (
            <Slider
              label="Target"
              min={-28}
              max={-10}
              step={1}
              scale={1}
              suffix="LUFS"
              value={target}
              onChange={setTarget}
            />
          )}
          {result ? (
            <div className="result-preview">
              <div>
                <span>Gain adjustment</span>
                <b>
                  {result.trimDb > 0 ? '+' : ''}
                  {round(result.trimDb, 1)} dB
                </b>
              </div>
              <div>
                <span>Expected result</span>
                <b>
                  {result.lufs == null ? '' : result.lufs + ' LUFS · '}
                  {result.peak} dBTP
                </b>
              </div>
            </div>
          ) : (
            <p className="hint">
              {data.peakDb == null
                ? 'No audible signal in this clip.'
                : 'Too little speech or music to measure. Switch to true peak.'}
            </p>
          )}
          {result?.limited && (
            <p className="hint">
              Gain is limited to leave 1 dB of peak headroom or stay within the ±36 dB trim range.
            </p>
          )}
          <p className="hint">
            Measured after equalization and before mix controls and fades. Applying the gain sets clip
            volume to 100% and keeps volume automation.
          </p>
        </div>
      )}
    </Modal>
  )
}

function CutPreview({ m, at, label }: { m: Asset; at: number; label: string }) {
  const ref = useRef<HTMLVideoElement>(null)
  const point = (v: HTMLVideoElement) => {
    if (v.readyState >= 1) v.currentTime = at
  }
  useEffect(() => {
    if (ref.current) point(ref.current)
  }, [at])
  return (
    <div className="shot-preview">
      <video
        muted
        playsInline
        preload="auto"
        ref={ref}
        src={playbackUrl(m)}
        onLoadedMetadata={e => point(e.currentTarget)}
      />
      <span>{label}</span>
    </div>
  )
}
export function ScenesDialog({ c }: { c: Clip }) {
  const { error, data } = useScan<Shot[]>(c, 'scenes')
  const fps = useEditor(s => s.p.fps),
    m = useEditor(s => s.assets[c.mediaId])
  const [threshold, setThreshold] = useState(12)
  const [min, setMin] = useState(0.35)
  const [index, setIndex] = useState(0)
  const [excluded, setExcluded] = useState<number[]>([])
  const [mode, setMode] = useState('split')
  const points = cutPoints(c, data ?? [], fps, threshold, min)
  const chosen = points.filter(n => !excluded.includes(n))
  const pos = clamp(index, 0, Math.max(0, points.length - 1))
  const point = points[pos]
  const apply = () => {
    if (!chosen.length) return
    closeDialog()
    if (mode === 'split') splitScenes(c.id, chosen)
    else {
      edit('Mark scene changes', p => {
        p.markers ??= []
        for (let i = 0; i < chosen.length; i++)
          p.markers.push({ id: uid(), time: chosen[i], name: 'Scene ' + (i + 2), color: '#efa653' })
      })
      seek(chosen[0], false)
    }
    notify(
      (mode === 'split' ? 'Applied ' : 'Marked ') +
        chosen.length +
        ' scene change' +
        (chosen.length === 1 ? '' : 's'),
    )
  }
  return (
    <Modal
      title="Detect scenes"
      width={500}
      footer={
        <>
          <button className="ghost" onClick={closeDialog}>
            Cancel
          </button>
          <button className="primary" disabled={!chosen.length || chosen.length > 5000} onClick={apply}>
            {mode === 'split' ? <Scissors size={15} /> : <Flag size={15} />}
            {mode === 'split' ? 'Apply cuts' : 'Add markers'}
            {chosen.length ? ' (' + chosen.length + ')' : ''}
          </button>
        </>
      }
    >
      {!data ? (
        <Pending error={error} label="Finding scene changes…" />
      ) : (
        <div className="modal-form">
          {point != null && (
            <>
              {m.preview === 'ready' && (
                <div className="shot-pair">
                  <CutPreview label="Before" m={m} at={sourceTime(c, point - 1 / fps)} />
                  <CutPreview label="After" m={m} at={sourceTime(c, point)} />
                </div>
              )}
              <div
                className="shots-strip"
                onClick={e => {
                  const b = e.currentTarget.getBoundingClientRect()
                  const t = ((e.clientX - b.left) / b.width) * lengthOf(c) + c.start
                  setIndex(
                    points.reduce(
                      (best, v, i) => (Math.abs(v - t) < Math.abs(points[best] - t) ? i : best),
                      0,
                    ),
                  )
                }}
              >
                {points.slice(0, 5000).map((t, n) => (
                  <span
                    key={t}
                    className={(n === pos ? 'current ' : '') + (excluded.includes(t) ? 'skip' : '')}
                    style={{ left: ((t - c.start) / lengthOf(c)) * 100 + '%' }}
                  />
                ))}
              </div>
              <div className="shot-review">
                <IconButton
                  tip="Previous scene change"
                  size={16}
                  icon={ChevronLeft}
                  disabled={!pos}
                  onClick={() => setIndex(pos - 1)}
                />
                <span>
                  {pos + 1} of {points.length}
                </span>
                <IconButton
                  tip="Next scene change"
                  size={16}
                  icon={ChevronRight}
                  disabled={pos >= points.length - 1}
                  onClick={() => setIndex(pos + 1)}
                />
                <span className="mono">{timecode(point, fps, true)}</span>
                <span className="include">Include</span>
                <Toggle
                  label="Include scene change"
                  value={!excluded.includes(point)}
                  onChange={on =>
                    setExcluded(on ? excluded.filter(v => v !== point) : [...excluded, point])
                  }
                />
              </div>
            </>
          )}
          {!points.length && (
            <p className="hint">No cuts found. Raise sensitivity or reduce the minimum shot length.</p>
          )}
          {chosen.length > 5000 && (
            <p className="hint">More than 5,000 cuts. Reduce sensitivity or increase the minimum length.</p>
          )}
          <Slider
            label="Sensitivity"
            min={1}
            max={30}
            step={1}
            value={32 - threshold}
            scale={1}
            suffix=""
            onChange={value => {
              setThreshold(32 - value)
              setIndex(0)
            }}
          />
          <Slider
            label="Min shot"
            min={0.1}
            max={3}
            step={0.05}
            value={min}
            digits={2}
            scale={1}
            suffix="s"
            onChange={v => {
              setMin(v)
              setIndex(0)
            }}
          />
          <Field label="Action">
            <Select aria-label="Scene action" value={mode} onChange={e => setMode(e.target.value)}>
              <option value="split">Split selected clip</option>
              <option value="markers">Add timeline markers</option>
            </Select>
          </Field>
          <p className="hint">
            Review each change and turn off any false cuts. The source file and the length of your edit stay
            the same.
          </p>
        </div>
      )}
    </Modal>
  )
}
