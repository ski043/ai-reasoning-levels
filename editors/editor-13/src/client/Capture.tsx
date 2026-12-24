import {
  Check,
  Download,
  LoaderCircle,
  Mic,
  Monitor,
  Pause,
  PictureInPicture2,
  Play,
  RotateCcw,
  Square,
  Video,
} from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'
import { type Asset, timecode } from '../shared/model'
import { insertRecording, mainEnd } from './actions'
import { api, download, upload } from './api'
import {
  CaptureSession,
  connectSources,
  previousRecordings,
  recoverRecording,
  releaseSources,
  removeRecording,
  type Channel,
  type Mode,
  type RecordedFile,
  type Recording,
  type Source,
} from './recordings'
import { clock, closeDialog, flush, message, notify, refreshMedia, set, state } from './store'
import { Field, IconButton, Modal, Select, Toggle } from './ui'

const modes = [
  ['Screen', Monitor],
  ['Camera', Video],
  ['Screen + camera', PictureInPicture2],
] as const
type Phase = 'setup' | 'waiting' | 'ready' | 'recording' | 'paused' | 'stopping' | 'review' | 'importing'
function LiveView({ sources }: { sources: Source[] }) {
  const mic = sources.find(s => s.kind === 'Microphone')
  const level = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!mic || !window.AudioContext) return
    const ctx = new AudioContext()
    const meter = ctx.createAnalyser()
    meter.fftSize = 1024
    ctx.createMediaStreamSource(mic.stream).connect(meter)
    void ctx.resume().catch(() => {})
    const data = new Float32Array(meter.fftSize)
    let raf = 0
    const update = () => {
      meter.getFloatTimeDomainData(data)
      let peak = 0
      for (const v of data) peak = Math.max(peak, Math.abs(v))
      if (level.current) level.current.style.transform = 'scaleX(' + Math.sqrt(peak) + ')'
      raf = requestAnimationFrame(update)
    }
    update()
    return () => {
      cancelAnimationFrame(raf)
      void ctx.close()
    }
  }, [mic])
  return (
    <>
      <div className="capture-preview">
        {sources
          .filter(s => s.kind !== 'Microphone')
          .map(s => (
            <video
              key={s.kind}
              aria-label={s.kind + ' input'}
              autoPlay
              muted
              playsInline
              ref={el => {
                if (el && el.srcObject !== s.stream) el.srcObject = s.stream
              }}
            />
          ))}
      </div>
      {mic && (
        <div className="capture-meter">
          <Mic size={14} /> Microphone{' '}
          <span>
            <div ref={level} />
          </span>
        </div>
      )}
    </>
  )
}
export function CaptureDialog() {
  const [phase, setPhase] = useState<Phase>('setup')
  const [mode, setMode] = useState<Mode>('Screen')
  const [mic, setMic] = useState(false),
    [system, setSystem] = useState(false)
  const [notice, setNotice] = useState(''),
    [error, setError] = useState('')
  const [previous, setPrevious] = useState<Recording[]>([])
  const [files, setFiles] = useState<RecordedFile[]>([])
  const [discard, setDiscard] = useState(false)
  const [percent, setPercent] = useState(0)
  const [elapsed, setElapsed] = useState(0)
  const [p] = useState(state().p)
  const [at, setAt] = useState(clock().time)
  const [overlay, setOverlay] = useState(!!p.tracks?.some(t => t.group === 'clips' && t.locked))
  const controller = useRef(new AbortController())
  const streams = useRef<Source[]>([])
  const take = useRef<Recording | undefined>(undefined)
  const session = useRef<CaptureSession | null>(null)
  const clockStart = useRef(0),
    accumulated = useRef(0)
  const uploaded = useRef(new Map<Channel, Asset>()),
    inserted = useRef(false)
  const recording = phase === 'recording' || phase === 'paused'
  const busy = phase === 'importing' || phase === 'stopping'
  const review = phase === 'review' || phase === 'importing'
  const release = useCallback(() => {
    releaseSources(streams.current)
    streams.current = []
  }, [])
  useEffect(() => {
    void previousRecordings(p.id)
      .then(setPrevious)
      .catch(() => {})
    return () => {
      controller.current.abort()
      if (session.current) void session.current.finish()
      release()
    }
  }, [p.id, release])
  useEffect(() => {
    if (phase !== 'recording') return
    const timer = window.setInterval(
      () => setElapsed(accumulated.current + (performance.now() - clockStart.current) / 1000),
      120,
    )
    return () => clearInterval(timer)
  }, [phase])
  const finish = useCallback(async () => {
    const active = session.current
    if (!active) return
    session.current = null
    setPhase('stopping')
    try {
      const result = await active.finish()
      release()
      if (controller.current.signal.aborted) return
      if (!result.length) throw Error('No frames were captured. Record for a few seconds and try again.')
      take.current = active.take
      setFiles(result)
      setPhase('review')
    } catch (e) {
      release()
      setError(message(e))
      setPhase('setup')
    }
  }, [release])
  const close = useCallback(() => {
    if (phase === 'recording' || phase === 'paused') {
      void finish()
      return
    }
    if (phase === 'importing' || phase === 'stopping') return
    if (phase === 'review' && notice.includes('unavailable') && !discard) {
      setDiscard(true)
      return
    }
    closeDialog()
  }, [phase, finish, notice, discard])
  const connect = async () => {
    setError('')
    setNotice('')
    setPhase('waiting')
    try {
      const sources = await connectSources(mode, mic, system, controller.current.signal)
      if (controller.current.signal.aborted) return releaseSources(sources)
      streams.current = sources
      for (const s of sources)
        for (const t of s.stream.getTracks())
          t.onended = () => {
            if (!streams.current.includes(s)) return
            if (session.current) void finish()
            else {
              release()
              setPhase('setup')
              setNotice('A source disconnected. Connect again to record.')
            }
          }
      if (mode !== 'Camera' && system && !sources[0].stream.getAudioTracks().length)
        setNotice('No shared audio was provided by the browser. The screen track will be silent.')
      setPhase('ready')
    } catch (e) {
      if (controller.current.signal.aborted) return
      release()
      setPhase('setup')
      setError(
        (e as Error).name === 'NotAllowedError'
          ? 'Capture was cancelled or permission was denied. Allow the selected sources to continue.'
          : message(e),
      )
    }
  }
  const start = () => {
    try {
      const capture = new CaptureSession(streams.current, p.id, at, () => void finish(), setNotice)
      session.current = capture
      capture.start()
      clockStart.current = performance.now()
      accumulated.current = 0
      setElapsed(0)
      setPhase('recording')
    } catch (e) {
      session.current = null
      release()
      setError(message(e))
      setPhase('setup')
    }
  }
  const pause = () => {
    const pausing = phase === 'recording'
    session.current?.pause(pausing)
    if (pausing) {
      accumulated.current += (performance.now() - clockStart.current) / 1000
      setElapsed(accumulated.current)
    } else clockStart.current = performance.now()
    setPhase(pausing ? 'paused' : 'recording')
  }
  const recover = async (r: Recording) => {
    try {
      setError('')
      setPhase('stopping')
      const restored = await recoverRecording(r)
      if (!restored.length) throw Error('No recording chunks are available.')
      take.current = r
      setAt(r.at)
      setFiles(restored)
      setPhase('review')
      setNotice('Recovered from this browser. An interrupted recording may end before the last second.')
    } catch (e) {
      setError(message(e))
      setPhase('setup')
    }
  }
  const reset = async () => {
    if (!discard) {
      setDiscard(true)
      return
    }
    const id = take.current?.id
    if (id) await removeRecording(id).catch(() => {})
    setPrevious(rows => rows.filter(v => v.id !== id))
    take.current = undefined
    uploaded.current.clear()
    setFiles([])
    setDiscard(false)
    setError('')
    setNotice('')
    setPhase('setup')
    setAt(clock().time)
  }
  const accept = async () => {
    if (!files.length) return
    setError('')
    setPhase('importing')
    setPercent(0)
    try {
      if (!inserted.current) {
        for (const [index, { kind, file }] of files.entries()) {
          if (!uploaded.current.has(kind)) {
            const m = await upload(
              file,
              v => setPercent(Math.floor(((index + v) * 100) / files.length)),
              controller.current.signal,
            )
            uploaded.current.set(kind, await api.media(m.id))
          }
        }
        if (controller.current.signal.aborted || state().p.id !== p.id) return
        const inputs = Array.from(uploaded.current.entries()).map(([kind, asset]) => ({ kind, asset }))
        set(s => ({
          assets: { ...s.assets, ...Object.fromEntries(inputs.map(v => [v.asset.id, v.asset])) },
        }))
        insertRecording(inputs, at, overlay)
        inserted.current = true
      }
      await flush()
      if (take.current) await removeRecording(take.current.id).catch(() => {})
      void refreshMedia().catch(() => {})
      closeDialog()
      notify(
        files.length > 1
          ? 'Added a grouped recording. Option-click a layer to edit it.'
          : 'Added recording to the timeline',
      )
    } catch (e) {
      setError(message(e))
      setPhase('review')
    }
  }
  return (
    <Modal
      title="Record video"
      width={538}
      onClose={close}
      className="capture-dialog"
      footer={
        <>
          {recording ? (
            <>
              <button className="ghost" onClick={pause}>
                {phase === 'paused' ? <Play size={14} /> : <Pause size={14} />}
                {phase === 'paused' ? 'Resume' : 'Pause'}
              </button>
              <button className="primary" onClick={() => void finish()}>
                <Square fill="currentColor" size={13} />
                Stop recording
              </button>
            </>
          ) : review ? (
            <>
              {!inserted.current && (
                <button
                  className={discard ? 'destructive' : 'ghost'}
                  disabled={busy}
                  onClick={() => void reset()}
                >
                  {discard ? 'Confirm discard' : 'Discard take'}
                </button>
              )}
              <button className="primary" disabled={busy} onClick={() => void accept()}>
                {busy ? <LoaderCircle size={15} className="spin" /> : <Check size={15} />}
                {busy ? 'Importing ' + percent + '%' : inserted.current ? 'Retry save' : 'Add to timeline'}
              </button>
            </>
          ) : phase === 'ready' ? (
            <>
              <button
                className="ghost"
                onClick={() => {
                  release()
                  setPhase('setup')
                  setNotice('')
                }}
              >
                Change sources
              </button>
              <button className="primary" onClick={start}>
                <i className="capture-dot" />
                Start recording
              </button>
            </>
          ) : (
            <>
              <button className="ghost" disabled={busy} onClick={close}>
                Cancel
              </button>
              <button className="primary" disabled={phase !== 'setup'} onClick={() => void connect()}>
                {phase === 'setup' ? <Video size={16} /> : <LoaderCircle size={15} className="spin" />}
                {phase === 'stopping'
                  ? 'Preparing take…'
                  : phase === 'waiting'
                    ? 'Connecting…'
                    : 'Connect sources'}
              </button>
            </>
          )}
        </>
      }
    >
      <div className="capture-content">
        {phase === 'setup' || phase === 'waiting' ? (
          <>
            <div className="capture-modes">
              {modes.map(([name, Icon]) => (
                <button
                  key={name}
                  aria-pressed={mode === name}
                  disabled={phase !== 'setup'}
                  onClick={() => setMode(name)}
                >
                  <Icon size={23} />
                  {name}
                </button>
              ))}
            </div>
            <Field label="Microphone">
              <Toggle label="Record microphone" value={mic} onChange={setMic} />
            </Field>
            {mode !== 'Camera' && (
              <Field label="Shared audio">
                <Toggle label="Record shared audio" value={system} onChange={setSystem} />
              </Field>
            )}
            <p className="hint">
              Preview your sources before recording. Screen, camera and microphone stay on separate,
              editable tracks.
              {system && mode !== 'Camera' ? ' Choose a tab or screen with audio sharing enabled.' : ''}
            </p>
            {previous.map(r => (
              <button
                key={r.id}
                className="capture-take"
                onClick={() => void recover(r)}
                disabled={phase !== 'setup'}
              >
                <RotateCcw size={16} />
                <strong>Recover recording</strong>
                <span>{new Date(r.created).toLocaleString()}</span>
              </button>
            ))}
          </>
        ) : review ? (
          <>
            <p className="hint">Download individual sources or add the take to your project.</p>
            {files.map(({ kind, file }) => (
              <div key={kind} className="capture-take">
                {kind === 'Microphone' ? (
                  <Mic size={17} />
                ) : kind === 'Camera' ? (
                  <Video size={17} />
                ) : (
                  <Monitor size={17} />
                )}
                <strong>{kind}</strong>
                <span>{(file.size / 1024 ** 2).toFixed(2)} MB</span>
                <IconButton
                  icon={Download}
                  tip={'Download ' + kind.toLowerCase() + ' recording'}
                  onClick={() => download(file, file.name)}
                />
              </div>
            ))}
            {!inserted.current && (
              <Field label="Placement">
                <Select
                  aria-label="Recording placement"
                  disabled={busy}
                  value={overlay ? 'overlay' : 'append'}
                  onChange={e => setOverlay(e.target.value === 'overlay')}
                >
                  <option value="append">End of video · {timecode(mainEnd(p), p.fps)}</option>
                  <option value="overlay">Overlay at playhead · {timecode(at, p.fps)}</option>
                </Select>
              </Field>
            )}
          </>
        ) : phase === 'stopping' ? (
          <p className="hint">Preparing the captured files…</p>
        ) : (
          <>
            <LiveView sources={streams.current} />
            <div className="capture-time">
              {recording && phase !== 'paused' && <i className="capture-dot" />}
              {phase === 'ready' ? (
                'Ready to record'
              ) : (
                <>
                  {phase === 'paused' ? 'Paused · ' : ''}
                  {timecode(elapsed, p.fps)}
                </>
              )}
            </div>
          </>
        )}
        {notice && <p className="hint">{notice}</p>}
        {error && (
          <p className="job-error" role="alert">
            {error}
          </p>
        )}
      </div>
    </Modal>
  )
}
