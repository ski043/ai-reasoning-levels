import { useEffect, useRef, useState } from 'react'
import { CircleAlert, Headphones, LoaderCircle, Mic, Plus, RotateCcw, Square } from 'lucide-react'
import { Modal } from './Dialogs'
import { upload } from './api'
import { timecode, uid, type Media } from './model'
import { unlockSound } from './Player'
import './voiceover.css'

type Props = {
  time: number
  fps: number
  close: () => void
  onStart: () => void
  onStop: () => void
  add: (m: Media, start: number) => void
}
type Phase = 'idle' | 'request' | 'countdown' | 'recording' | 'finishing' | 'review' | 'upload'
type Capture = {
  context: AudioContext
  stream?: MediaStream
  recorder?: MediaRecorder
  frame?: number
  timer?: number
  started?: number
  stopPlayback?: () => void
}

function release(c: Capture) {
  if (c.timer !== undefined) clearTimeout(c.timer)
  if (c.frame !== undefined) cancelAnimationFrame(c.frame)
  if (c.recorder?.state === 'recording') c.recorder.stop()
  c.stream?.getTracks().forEach((track) => track.stop())
  void c.context.close().catch(() => {})
  c.stopPlayback?.()
}

function microphoneError(error: unknown) {
  switch ((error as DOMException)?.name) {
    case 'NotAllowedError':
    case 'SecurityError':
      return 'Allow microphone access in your browser’s site settings, then try again.'
    case 'NotFoundError':
    case 'OverconstrainedError':
      return 'No microphone found. Connect a microphone or choose another input.'
    case 'NotReadableError':
      return 'The microphone is busy. Close other apps that use it and try again.'
    default:
      return 'Could not start the microphone. Check the input device and try again.'
  }
}

export default function Voiceover({ time, fps, close, onStart, onStop, add }: Props) {
  const [start] = useState(time)
  const [phase, setPhase] = useState<Phase>('idle')
  const [seconds, setSeconds] = useState(0),
    [count, setCount] = useState(3),
    [level, setLevel] = useState(-60)
  const [devices, setDevices] = useState<MediaDeviceInfo[]>([]),
    [device, setDevice] = useState('')
  const [take, setTake] = useState<{ file: File; url: string } | null>(null)
  const [error, setError] = useState(''),
    [progress, setProgress] = useState(0)
  const capture = useRef<Capture | null>(null),
    sending = useRef<AbortController | null>(null)
  const audition = useRef<HTMLAudioElement>(null)
  const active = phase === 'countdown' || phase === 'recording' || phase === 'finishing'
  const unsupported = !window.isSecureContext
    ? 'Open the editor on localhost or over HTTPS to use the microphone.'
    : !navigator.mediaDevices?.getUserMedia || !window.MediaRecorder || !window.AudioContext
      ? 'This browser cannot record audio. Use a browser with microphone recording support.'
      : ''

  useEffect(() => {
    if (unsupported) return
    let disposed = false
    const media = navigator.mediaDevices
    function inputs() {
      media
        .enumerateDevices?.()
        .then((list) => {
          if (!disposed)
            setDevices(list.filter((d) => d.kind === 'audioinput' && d.deviceId && d.deviceId !== 'default'))
        })
        .catch(() => {})
    }
    inputs()
    media.addEventListener('devicechange', inputs)
    return () => {
      disposed = true
      media.removeEventListener('devicechange', inputs)
      sending.current?.abort()
      const c = capture.current
      capture.current = null
      if (c) release(c)
    }
  }, [unsupported])
  useEffect(() => {
    const player = audition.current
    return () => {
      player?.pause()
      if (take) URL.revokeObjectURL(take.url)
    }
  }, [take])

  function finish() {
    const c = capture.current
    if (!c?.started || c.recorder?.state !== 'recording') return
    setSeconds((performance.now() - c.started) / 1000)
    setPhase('finishing')
    c.recorder.stop()
    c.stopPlayback?.()
    c.stopPlayback = undefined
  }

  async function record() {
    if (unsupported || capture.current) return
    audition.current?.pause()
    setError('')
    setLevel(-60)
    setPhase('request')
    let c: Capture
    function fail(message: string) {
      if (capture.current !== c) return
      capture.current = null
      release(c)
      setError(message)
      setPhase(take ? 'review' : 'idle')
    }
    try {
      // Unlock reference playback during the click, before the count-in.
      unlockSound()
      c = { context: new AudioContext() }
    } catch {
      setError('Could not open the audio device. Check your sound settings and try again.')
      setPhase(take ? 'review' : 'idle')
      return
    }
    capture.current = c
    c.timer = window.setTimeout(() => {
      if (capture.current === c)
        setError(
          'Still waiting for the microphone. Check browser and system permissions, or cancel to choose a different input.'
        )
    }, 10000)
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          deviceId: device ? { exact: device } : undefined,
          channelCount: 1,
          echoCancellation: true,
          autoGainControl: false
        }
      })
      // A permission prompt can outlive the dialog.
      if (capture.current !== c) {
        stream.getTracks().forEach((track) => track.stop())
        return
      }
      c.stream = stream
      // Device labels may only become available once access is granted.
      navigator.mediaDevices
        .enumerateDevices?.()
        .then((list) => {
          if (capture.current === c)
            setDevices(list.filter((d) => d.kind === 'audioinput' && d.deviceId && d.deviceId !== 'default'))
        })
        .catch(() => {})
      await c.context.resume()
      if (capture.current !== c) return
      clearTimeout(c.timer)
      setError('')
      const meter = c.context.createAnalyser()
      meter.fftSize = 2048
      c.context.createMediaStreamSource(stream).connect(meter)
      const samples = new Float32Array(meter.fftSize)
      let last = 0,
        db = -60
      function measure(now: number) {
        if (capture.current !== c) return
        if (now - last >= 40) {
          meter.getFloatTimeDomainData(samples)
          let peak = 0
          for (const sample of samples) peak = Math.max(peak, Math.abs(sample))
          db = Math.min(0, Math.max(-60, db - (now - last) * 0.03, 20 * Math.log10(peak)))
          setLevel(Math.round(db))
          if (c.started) setSeconds(Math.max(0, (now - c.started) / 1000))
          last = now
        }
        c.frame = requestAnimationFrame(measure)
      }
      c.frame = requestAnimationFrame(measure)
      const mimeType = ['audio/webm;codecs=opus', 'audio/mp4', 'audio/ogg;codecs=opus'].find((type) =>
        MediaRecorder.isTypeSupported?.(type)
      )
      const recorder = (c.recorder = new MediaRecorder(stream, { mimeType, audioBitsPerSecond: 160000 }))
      const chunks: Blob[] = []
      recorder.ondataavailable = (e) => {
        if (e.data.size) chunks.push(e.data)
      }
      recorder.onerror = () => fail('Recording stopped unexpectedly. Check the microphone and try again.')
      recorder.onstop = () => {
        if (capture.current !== c) return
        if (!chunks.length) {
          fail('No audio was captured. Try a longer recording.')
          return
        }
        capture.current = null
        release(c)
        const type = recorder.mimeType || chunks[0].type
        const ext = type.includes('mp4') ? 'm4a' : type.includes('ogg') ? 'ogg' : 'webm'
        const file = new File(
          chunks,
          'Voiceover ' + timecode(start, fps).replaceAll(':', '-') + ' ' + uid().slice(0, 8) + '.' + ext,
          { type }
        )
        setTake({ file, url: URL.createObjectURL(file) })
        setPhase('review')
      }
      stream.getAudioTracks()[0].onended = () => {
        if (capture.current !== c) return
        if (!c.started) fail('The microphone disconnected. Reconnect it to start recording.')
        else setError('The microphone disconnected. Review the audio captured so far.')
      }

      const target = performance.now() + 3000
      function countdown() {
        if (capture.current !== c) return
        const left = target - performance.now()
        if (left > 0) {
          const n = Math.ceil(left / 1000)
          setCount(n)
          setPhase('countdown')
          c.timer = window.setTimeout(countdown, left - (n - 1) * 1000)
          return
        }
        try {
          recorder.start(1000)
          c.started = performance.now()
          c.stopPlayback = onStop
          onStart()
          setSeconds(0)
          setPhase('recording')
        } catch {
          fail('Could not begin recording. Choose another input and try again.')
        }
      }
      countdown()
    } catch (e) {
      fail(microphoneError(e))
    }
  }

  async function insert() {
    if (!take || sending.current) return
    audition.current?.pause()
    const ctrl = (sending.current = new AbortController())
    setError('')
    setProgress(0)
    setPhase('upload')
    try {
      const media = await upload(take.file, setProgress, ctrl.signal)
      if (!ctrl.signal.aborted) {
        sending.current = null
        add(media, start)
        close()
      }
    } catch (e) {
      if (ctrl.signal.aborted) return
      sending.current = null
      setError((e as Error).message)
      setPhase('review')
    }
  }

  const waiting = phase === 'request' || phase === 'finishing'
  const reviewing = phase === 'review' || phase === 'upload'
  return (
    <div className={'vo-layer' + (active ? ' vo-live' : '')}>
      <Modal title="Record voice-over" close={phase === 'recording' ? finish : close}>
        <div className="vo-info">
          <span>Start at playhead</span>
          <code>{timecode(start, fps)}</code>
        </div>
        {active ? (
          <div className="vo-monitor">
            <div className={'vo-status ' + (phase === 'recording' ? 'vo-rec' : '')} aria-live="polite">
              <Mic size={15} />
              {phase === 'countdown' ? 'Recording in' : phase === 'recording' ? 'Recording' : 'Finishing…'}
            </div>
            <div className="vo-clock" aria-live={phase === 'countdown' ? 'polite' : 'off'}>
              {phase === 'countdown' ? count : timecode(seconds, fps)}
            </div>
            <div className="vo-db">
              <span>Input level</span>
              <span>{level <= -60 ? '−∞' : level} dB</span>
            </div>
            <div
              className="vo-meter"
              role="meter"
              aria-label="Microphone level"
              aria-valuenow={level}
              aria-valuemin={-60}
              aria-valuemax={0}
            >
              <div style={{ clipPath: 'inset(0 ' + (-level / 60) * 100 + '% 0 0)' }} />
            </div>
          </div>
        ) : (
          <>
            {reviewing && take && (
              <div className="vo-listen">
                <div className="vo-info">
                  <strong>Recorded take</strong>
                  <code>{timecode(seconds, fps)}</code>
                </div>
                <audio
                  controls
                  preload="metadata"
                  src={take.url}
                  ref={audition}
                  aria-label="Listen to voiceover"
                />
              </div>
            )}
            {!unsupported && (
              <label className="vo-source">
                <Mic size={16} />
                <select
                  aria-label="Microphone"
                  disabled={waiting || phase === 'upload'}
                  value={device}
                  onChange={(e) => setDevice(e.target.value)}
                >
                  <option value="">Default microphone</option>
                  {devices.map((d, i) => (
                    <option key={d.deviceId} value={d.deviceId}>
                      {d.label || 'Microphone ' + (i + 1)}
                    </option>
                  ))}
                </select>
              </label>
            )}
            {!reviewing && !unsupported && (
              <p className="subtle vo-hint">
                <Headphones size={16} />
                Playback starts after a three-second countdown. Wear headphones to keep the project audio out
                of your recording.
              </p>
            )}
          </>
        )}
        {(unsupported || error) && (
          <p role="alert" className="vo-error">
            <CircleAlert size={16} />
            {unsupported || error}
          </p>
        )}
        {phase === 'upload' && <progress className="vo-progress" value={progress} max={1} />}
        <footer className="vo-actions">
          <button className="chip" onClick={close}>
            Cancel
          </button>
          <i />
          {phase === 'recording' && (
            <button className="primary vo-stop" onClick={finish} autoFocus>
              <Square fill="currentColor" />
              Stop
            </button>
          )}
          {waiting && (
            <button className="chip" disabled>
              <LoaderCircle className="spin" />
              {phase === 'request' ? 'Connecting…' : 'Finishing…'}
            </button>
          )}
          {phase === 'idle' && !unsupported && (
            <button className="primary" onClick={record} autoFocus>
              <Mic />
              Start recording
            </button>
          )}
          {phase === 'review' && (
            <button className="chip" onClick={record}>
              <RotateCcw />
              Re-record
            </button>
          )}
          {reviewing && (
            <button className="primary" onClick={insert} disabled={phase === 'upload'}>
              {phase === 'upload' ? (
                <>
                  <LoaderCircle className="spin" />
                  Saving…
                </>
              ) : (
                <>
                  <Plus />
                  Add to timeline
                </>
              )}
            </button>
          )}
        </footer>
      </Modal>
    </div>
  )
}
