import { memo, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { levelAt, type GainPoint } from '../shared/audio'
import { clamp, type Asset, fadeGain, type LevelRange } from '../shared/model'
import { url } from './api'
import { useSize } from './ui'

type Waves = { step: number; peaks: number[] }
const waves = new Map<string, Promise<Waves>>()
export function waveData(id: string) {
  if (!waves.has(id)) {
    const task = fetch(url(id, 'wave'))
      .then(r => {
        if (!r.ok) throw Error('No waveform yet.')
        return r.json()
      })
      .catch(e => {
        waves.delete(id)
        throw e
      })
    waves.set(id, task)
  }
  return waves.get(id)!
}
type WaveProps = {
  m: Asset
  from?: number
  to?: number
  gain?: number
  levels?: GainPoint[]
  fadeInRange?: LevelRange
  fadeOutRange?: LevelRange
  fadeIn?: number
  fadeOut?: number
  speed?: number
  color?: string
  className?: string
  offset?: number
  visible?: number
  dense?: boolean
}
export const Waveform = memo(function Waveform({
  m,
  from = 0,
  to = m.duration!,
  gain = 1,
  levels,
  fadeIn = 0,
  fadeOut = 0,
  fadeInRange,
  fadeOutRange,
  speed = 1,
  color = '#56dfc4',
  className = '',
  offset = 0,
  visible = 0,
  dense = false,
}: WaveProps) {
  const ref = useRef<HTMLDivElement>(null)
  const canvas = useRef<HTMLCanvasElement>(null)
  const { w, h } = useSize(ref)
  const [data, setData] = useState<Waves>()
  useEffect(() => {
    let active = true
    if (m.waveform)
      void waveData(m.id)
        .then(d => {
          if (active) setData(d)
        })
        .catch(() => {})
    return () => {
      active = false
    }
  }, [m.id, m.waveform])
  const start = clamp(offset, 0, w),
    width = Math.max(0, Math.min(w - start, visible || w, 12000))
  useLayoutEffect(() => {
    const c = canvas.current
    if (!c || !data || !width || !h) return
    const dpr = Math.min(2, devicePixelRatio)
    c.width = Math.ceil(width * dpr)
    c.height = Math.ceil(h * dpr)
    const ctx = c.getContext('2d')!
    ctx.scale(dpr, dpr)
    ctx.fillStyle = color
    const { peaks, step } = data
    const gap = dense ? 1.5 : 2.2,
      bar = dense ? 1 : 1.48
    let max = 1
    for (const n of peaks) if (n > max) max = n
    const span = to - from
    for (let x = 0; x < width; x += gap) {
      const t = ((x + start) / w) * span
      const a = Math.floor((from + t) / step),
        b = Math.min(peaks.length, Math.ceil((from + t + (span * gap) / w) / step))
      let v = 0
      for (let j = a; j < b; j++) v = Math.max(v, peaks[j])
      const env =
        fadeGain(t / speed, fadeIn, fadeInRange) * fadeGain((span - t) / speed, fadeOut, fadeOutRange)
      const amp = Math.max(
        1,
        clamp(Math.pow(v / max, 1.18) * Math.sqrt(gain) * env * levelAt(levels, t / speed) * 1.22, 0, 1) *
          h,
      )
      ctx.fillRect(x, (h - amp) / 2, bar, amp)
    }
  }, [
    data,
    w,
    h,
    from,
    to,
    gain,
    levels,
    fadeIn,
    fadeOut,
    fadeInRange,
    fadeOutRange,
    speed,
    color,
    start,
    width,
    dense,
  ])
  return (
    <div ref={ref} className={'waveform ' + className}>
      <canvas ref={canvas} style={{ width, height: h, left: start }} />
    </div>
  )
})

export const Strip = memo(function Strip({
  m,
  from,
  to,
  height,
  width,
  offset = 0,
  visible,
  freeze,
}: {
  m: Asset
  from: number
  to: number
  height: number
  width: number
  offset?: number
  visible: number
  freeze?: number
}) {
  const tile = Math.max(26, Math.round((height * 16) / 9))
  const start = Math.floor(Math.max(0, offset) / tile)
  const last = Math.min(Math.ceil(width / tile), Math.ceil((offset + visible) / tile) + 1)
  const sheet = !!m.thumbs,
    rows = Math.ceil((m.thumbs || 1) / 8)
  const cells = []
  for (let j = start; j < last; j++) {
    const seconds = freeze ?? from + ((to - from) * (j * tile)) / width
    const index = sheet ? clamp(Math.round((seconds / m.duration!) * m.thumbs!), 0, m.thumbs! - 1) : 0
    cells.push(
      <span
        key={j}
        style={{
          left: j * tile,
          width: tile,
          height,
          backgroundImage: 'url(' + url(m.id, sheet ? 'strip' : 'poster') + ')',
          backgroundSize: sheet ? tile * 8 + 'px ' + height * rows + 'px' : 'cover',
          backgroundPosition: sheet
            ? -(index % 8) * tile + 'px ' + -Math.floor(index / 8) * height + 'px'
            : 'center',
        }}
      />,
    )
  }
  return <div className="filmstrip">{cells}</div>
})
