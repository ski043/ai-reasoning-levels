import { useEffect, useRef, useState } from 'react'
import { getPlayer } from './Preview'
import { Section, Select } from './ui'

const modes = ['Luma waveform', 'RGB parade', 'RGB histogram', 'Vectorscope'] as const
type Scope = (typeof modes)[number]
const w = 480,
  h = 256,
  sw = 240,
  sh = 135
const luma = (r: number, g: number, b: number) => 0.2126 * r + 0.7152 * g + 0.0722 * b
const colors = ['#ff6576', '#63efa6', '#72a7ff']

function grid(ctx: CanvasRenderingContext2D, steps: number) {
  ctx.strokeStyle = 'rgba(232,237,240,.16)'
  ctx.lineWidth = 1
  ctx.beginPath()
  for (let i = 1; i < 4; i++) {
    ctx.moveTo(0, (h * i) / 4)
    ctx.lineTo(w, (h * i) / 4)
  }
  for (let i = 1; i < steps; i++) {
    ctx.moveTo((w * i) / steps, 0)
    ctx.lineTo((w * i) / steps, h)
  }
  ctx.stroke()
}
function graticule(ctx: CanvasRenderingContext2D) {
  ctx.save()
  ctx.translate(w / 2, h / 2)
  ctx.strokeStyle = 'rgba(232,237,240,.24)'
  ctx.lineWidth = 1
  ctx.beginPath()
  for (const radius of [60, 115]) {
    ctx.moveTo(radius, 0)
    ctx.arc(0, 0, radius, 0, 2 * Math.PI)
  }
  ctx.moveTo(0, -h / 2)
  ctx.lineTo(0, h / 2)
  ctx.moveTo(-w / 2, 0)
  ctx.lineTo(w / 2, 0)
  ctx.stroke()
  ctx.font = '14px "Inter Variable",sans-serif'
  ctx.textAlign = 'center'
  const targets = [
    ['R', 1, 0, 0],
    ['Yl', 1, 1, 0],
    ['G', 0, 1, 0],
    ['Cy', 0, 1, 1],
    ['B', 0, 0, 1],
    ['Mg', 1, 0, 1],
  ] as const
  for (const [name, r, g, b] of targets) {
    const y = luma(r, g, b)
    const x = (172.5 * (b - y)) / 1.8556,
      dy = (-172.5 * (r - y)) / 1.5748
    ctx.strokeStyle = ctx.fillStyle =
      'rgb(' + (r * 150 + 80) + ',' + (g * 150 + 80) + ',' + (b * 150 + 80) + ')'
    ctx.strokeRect(x - 4, dy - 4, 8, 8)
    ctx.fillText(name, x * 1.19, dy * 1.19 + 5)
  }
  ctx.restore()
}
function paint(ctx: CanvasRenderingContext2D, mode: Scope, data: Uint8ClampedArray) {
  const graph = ctx.createImageData(w, h)
  const pixels = graph.data
  const hist = [new Uint32Array(256), new Uint32Array(256), new Uint32Array(256)]
  let min = 255,
    max = 0
  function plot(x: number, y: number, r: number, g: number, b: number) {
    const offset = (Math.round(x) + Math.round(y) * w) * 4
    pixels[offset] += r
    pixels[offset + 1] += g
    pixels[offset + 2] += b
    pixels[offset + 3] = 255
  }
  for (let j = 0; j < data.length; j += 4) {
    const x = (j / 4) % sw
    const r = data[j],
      g = data[j + 1],
      b = data[j + 2]
    const y = luma(r, g, b)
    min = Math.min(y, min)
    max = Math.max(y, max)
    if (mode === 'RGB histogram') {
      hist[0][r]++
      hist[1][g]++
      hist[2][b]++
    } else if (mode === 'Vectorscope') {
      const u = w / 2 + ((b - y) * 230) / (255 * 1.8556)
      const v = h / 2 - ((r - y) * 230) / (255 * 1.5748)
      plot(u, v, 10 + r * 0.25, 10 + g * 0.25, 10 + b * 0.25)
    } else if (mode === 'RGB parade') {
      const col = (x * (w / 3 - 1)) / (sw - 1)
      plot(col, 255 - r, 56, 14, 20)
      plot(col + w / 3, 255 - g, 18, 52, 26)
      plot(col + (2 * w) / 3, 255 - b, 18, 34, 57)
    } else {
      plot(2 * x, 255 - y, 40, 49, 46)
      plot(2 * x + 1, 255 - y, 40, 49, 46)
    }
  }
  ctx.putImageData(graph, 0, 0)
  if (mode === 'Vectorscope') graticule(ctx)
  else grid(ctx, mode === 'RGB parade' ? 3 : 4)
  if (mode === 'RGB histogram') {
    ctx.save()
    ctx.globalCompositeOperation = 'lighter'
    const peak = Math.max(...hist.map(bins => Math.max(...bins)))
    for (let c = 0; c < 3; c++) {
      ctx.beginPath()
      ctx.moveTo(0, h)
      for (let b = 0; b < 256; b++) ctx.lineTo((b * w) / 255, h - (h - 6) * Math.sqrt(hist[c][b] / peak))
      ctx.lineTo(w, h)
      ctx.closePath()
      ctx.lineWidth = 2
      ctx.strokeStyle = colors[c]
      ctx.stroke()
      ctx.fillStyle = colors[c] + '55'
      ctx.fill()
    }
    ctx.restore()
  }
  return Math.round((100 * min) / 255) + ' – ' + Math.round((100 * max) / 255) + '%'
}

function Monitor() {
  const [mode, setMode] = useState<Scope>('Luma waveform')
  const canvas = useRef<HTMLCanvasElement>(null),
    label = useRef<HTMLSpanElement>(null)
  useEffect(() => {
    const display = canvas.current!
    const ctx = display.getContext('2d')!
    const small = Object.assign(document.createElement('canvas'), { width: sw, height: sh })
    const sample = small.getContext('2d', { willReadFrequently: true })!
    let sequence = -1
    const draw = () => {
      const player = getPlayer()
      if (!player || sequence === player.drawCount) return
      sequence = player.drawCount
      sample.drawImage(player.canvas, 0, 0, sw, sh)
      const pixels = sample.getImageData(0, 0, sw, sh).data
      const range = paint(ctx, mode, pixels)
      if (label.current) label.current.textContent = range
    }
    // Keep analysis independent of the transport clock. No frame readbacks
    // when hidden, or when a paused image hasn't changed.
    let timer = 0
    const visible = new IntersectionObserver(([entry]) => {
      clearInterval(timer)
      if (entry.isIntersecting) {
        draw()
        timer = window.setInterval(draw, 125)
      }
    })
    visible.observe(display)
    return () => {
      clearInterval(timer)
      visible.disconnect()
    }
  }, [mode])
  return (
    <>
      <Select aria-label="Scope type" value={mode} onChange={e => setMode(e.target.value as Scope)}>
        {modes.map(m => (
          <option key={m}>{m}</option>
        ))}
      </Select>
      <canvas className="color-scope" aria-label={mode} ref={canvas} width={w} height={h} />
      <div className="scope-key">
        <span>Preview luma</span>
        <span className="mono" ref={label} />
      </div>
    </>
  )
}

export function Scopes() {
  return (
    <Section title="Video scopes" collapsed>
      <Monitor />
    </Section>
  )
}
