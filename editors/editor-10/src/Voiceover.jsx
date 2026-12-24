import React, { useEffect, useRef, useState } from 'react'
import { Mic, Square } from 'lucide-react'
import { S, clock, importFiles, toast, pretty } from './store'
import { length } from '../shared/model'
import { Btn } from './common'

function recording(chunks, rate) {
  const samples = chunks.reduce((v, b) => v + b.length, 0)
  const header = new ArrayBuffer(44),
    view = new DataView(header)
  const put = (pos, s) => [...s].forEach((letter, i) => view.setUint8(pos + i, letter.charCodeAt(0)))
  put(0, 'RIFF')
  view.setUint32(4, 36 + samples * 2, true)
  put(8, 'WAVEfmt ')
  view.setUint32(16, 16, true)
  view.setUint16(20, 1, true)
  view.setUint16(22, 1, true)
  view.setUint32(24, rate, true)
  view.setUint32(28, rate * 2, true)
  view.setUint16(32, 2, true)
  view.setUint16(34, 16, true)
  put(36, 'data')
  view.setUint32(40, samples * 2, true)
  const name = 'Voiceover ' + new Date().toTimeString().slice(0, 8).replaceAll(':', '-') + '.wav'
  return new File([header, ...chunks], name, { type: 'audio/wav' })
}
export function Voiceover() {
  const [state, status] = useState('idle'),
    [time, count] = useState(0)
  const level = useRef(),
    session = useRef(null)
  function stop(keep) {
    const s = session.current
    if (!s) return
    session.current = null
    clearInterval(s.timer)
    s.stream?.getTracks().forEach((t) => t.stop())
    s.ctx?.close()
    if (s.started) clock.pause()
    if (keep && s.chunks.length && s.project === S.project.id) {
      importFiles([recording(s.chunks, s.ctx.sampleRate)], { at: s.at, k: 'audio', lane: 0 })
      clock.seek(s.at)
    }
    status('idle')
    count(0)
  }
  useEffect(() => () => stop(true), [])
  async function start() {
    clock.pause()
    const s = (session.current = { chunks: [], at: clock.time, project: S.project.id })
    status('permission')
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, channelCount: 1 },
      })
      if (session.current !== s) {
        stream.getTracks().forEach((t) => t.stop())
        return
      }
      s.stream = stream
      const ctx = (s.ctx = new AudioContext())
      await ctx.audioWorklet.addModule('/capture.js')
      if (session.current !== s) return
      const recorder = new AudioWorkletNode(ctx, 'capture')
      ctx.createMediaStreamSource(stream).connect(recorder).connect(ctx.destination)
      recorder.port.onmessage = ({ data }) => {
        if (session.current !== s) return
        if (level.current) level.current.style.width = Math.min(100, data.peak * 145) + '%'
        if (s.started) s.chunks.push(data.samples)
      }
      const ready = performance.now() + 3000
      status('countdown')
      count(3)
      s.timer = setInterval(() => {
        const seconds = (performance.now() - ready) / 1000
        count(seconds < 0 ? Math.ceil(-seconds) : Math.floor(seconds))
        if (seconds >= 0 && !s.started) {
          s.started = true
          status('recording')
          clock.seek(s.at)
          if (s.at < length(S.project) - 0.01) clock.play()
        }
      }, 50)
    } catch (e) {
      if (session.current === s) {
        stop(false)
        toast('Microphone unavailable. Check browser permission and use localhost or HTTPS.')
      }
    }
  }
  if (state === 'idle')
    return (
      <Btn icon={Mic} className="box" label="Record voiceover" onClick={start}>
        Record voiceover
      </Btn>
    )
  return (
    <div className="capture">
      <div className="voiceStatus">
        {state === 'permission'
          ? 'Waiting for microphone…'
          : state === 'countdown'
            ? 'Recording in ' + time
            : 'Recording · ' + pretty(time)}
      </div>
      <div className="meter">
        <i ref={level} />
      </div>
      {state === 'recording' && (
        <Btn
          className="box"
          icon={Square}
          size={14}
          label="Stop and add recording"
          onClick={() => stop(true)}
        >
          Stop and add
        </Btn>
      )}
      <Btn label="Discard recording" onClick={() => stop(false)}>
        Cancel
      </Btn>
    </div>
  )
}
