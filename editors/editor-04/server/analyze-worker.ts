// Slow looks at a sound, away from the server's main thread.
import fs from 'node:fs'
import { parentPort, workerData } from 'node:worker_threads'
import { loudness, RATE } from '../shared/audio.ts'

const { task, file, from, to } = workerData as { task: 'loudness' | 'beats'; file: string; from: number; to: number }
const fd = fs.openSync(file, 'r')
const total = fs.fstatSync(fd).size >> 2
const a = Math.max(0, Math.min(total, Math.round(from * RATE))), b = Math.max(a, Math.min(total, Math.round(to * RATE)))

function reader(n: number) {
  let at = a
  const buf = Buffer.alloc(n * 4), x = new Int16Array(buf.buffer, buf.byteOffset, n * 2)
  return (l: Float32Array, r: Float32Array) => {
    if (at + n > b) return false
    fs.readSync(fd, buf, 0, buf.length, at * 4)
    at += n
    for (let i = 0; i < n; i++) { l[i] = x[i * 2] / 32768; r[i] = x[i * 2 + 1] / 32768 }
    return true
  }
}

function beats(): { bpm: number; beats: number[] } {
  const hop = 480, next = reader(hop), l = new Float32Array(hop), r = new Float32Array(hop)
  const flux: number[] = []
  let low = 0, pl = 0, ph = 0
  while (next(l, r)) {
    let el = 0, eh = 0
    for (let i = 0; i < hop; i++) { const v = (l[i] + r[i]) / 2; low += (v - low) * 0.02; el += low * low; const h = v - low; eh += h * h }
    const x = Math.log1p(el * 80), y = Math.log1p(eh * 20)
    flux.push(Math.max(0, x - pl) * 1.6 + Math.max(0, y - ph))
    pl = x; ph = y
  }
  const n = flux.length
  if (n < 200) return { bpm: 0, beats: [] }
  const mean = new Float64Array(n)
  let s = 0
  for (let i = 0; i < n; i++) { s += flux[i]; if (i >= 60) s -= flux[i - 60]; mean[i] = s / Math.min(60, i + 1) }
  const on = flux.map((v, i) => Math.max(0, v - (mean[Math.min(n - 1, i + 30)] ?? 0)))
  // The distance at which the sound repeats itself best, between 70 and 180 beats per minute.
  let best = 0, lag = 50
  const span = Math.min(n, 12000)
  for (let k = 33; k <= 86; k++) {
    let v = 0
    for (let i = 0; i + k * 2 < span; i++) v += on[i] * (on[i + k] + 0.5 * on[i + k * 2])
    v *= Math.exp(-0.5 * (Math.log2(6000 / k / 120) / 0.9) ** 2)
    if (v > best) { best = v; lag = k }
  }
  if (!best) return { bpm: 0, beats: [] }
  // Finer than one hop: fit the whole song.
  let fine = lag, top = -1, phase = 0
  for (let q = lag - 0.6; q <= lag + 0.6; q += 0.02) for (let p = 0; p < q; p += 1) {
    let v = 0
    for (let t = p; t < span; t += q) { const i = Math.round(t); v += on[i] ?? 0 }
    v /= span / q
    if (v > top) { top = v; fine = q; phase = p }
  }
  const out: number[] = []
  let t = phase
  while (t < n) {
    // follow small changes of tempo
    let bi = Math.round(t), bv = -1
    for (let d = -3; d <= 3; d++) { const i = Math.round(t) + d, v = (on[i] ?? 0) * (1 - Math.abs(d) * 0.12); if (v > bv) { bv = v; bi = i } }
    const at = bv > 0.02 ? t + (bi - t) * 0.35 : t
    out.push(a / RATE + (at * hop) / RATE)
    t = at + fine
  }
  return { bpm: Math.round((60 / ((fine * hop) / RATE)) * 10) / 10, beats: out }
}

parentPort?.postMessage(task === 'loudness' ? loudness(reader(RATE / 10)) : beats())
