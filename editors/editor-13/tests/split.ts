import assert from 'node:assert/strict'
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { chromium } from 'playwright-core'
import { activeAt, blank, envelope, transformAt, type Project } from '../src/shared/model'
import { TestServer, ffmpeg, fixtures, work } from './fixture'

const folder = join(work, 'split')
mkdirSync(folder, { recursive: true })
process.env.TMPDIR = folder
fixtures()
const s = await new TestServer().start()
const browser = await chromium.launch({ channel: 'chrome' })
const page = await browser.newPage({ viewport: { width: 1440, height: 910 } })
const errors: string[] = []
page.on('pageerror', e => errors.push(String(e)))
try {
  const [image, audio] = await Promise.all([s.media('green.png'), s.media('tone.wav')])
  const p = blank('Split continuity', 384, 216, 24)
  const fields = { start: 0, in: 0, out: 4, volume: 1, fadeIn: 2.5, fadeOut: 2.5 }
  p.clips = [
    {
      ...fields,
      id: 'a',
      mediaId: image.id,
      easing: 'smooth',
      motion: [
        { at: 0, x: 0.2, y: 0.4, rotation: 0, opacity: 1, scale: 0.4 },
        { at: 2.25, x: 0.77, y: 0.63, rotation: 165, opacity: 0.68, scale: 1.05 },
        { at: 4, x: 0.6, y: 0.3, rotation: 355, opacity: 1, scale: 0.8 },
      ],
    },
  ]
  p.audio = [
    {
      ...fields,
      id: 'b',
      mediaId: audio.id,
      levels: [
        { at: 0, value: 0.86 },
        { at: 2.25, value: 0.45 },
        { at: 4, value: 1 },
      ],
    },
  ]
  p.titles = [
    {
      id: 't',
      text: 'A little higher',
      start: 0,
      end: 4,
      x: 0.5,
      y: 0.74,
      color: '#ffd875',
      size: 0.09,
      animation: 'type',
      animationDuration: 3.6,
      fadeIn: 0.9,
      fadeOut: 1.5,
    },
    {
      id: 'u',
      text: 'ALTITUDE',
      start: 0,
      end: 4,
      x: 0.5,
      y: 0.3,
      color: '#ffffff',
      size: 0.1,
      animation: 'drift',
    },
  ]
  const saved = await s.call<Project>('projects', 'POST', p, 201)
  const first = await s.render(saved.id)
  await page.goto(s.base + '/?project=' + saved.id)
  const time = page.getByLabel('Go to time')
  for (const cut of [0.5, 1.75, 2, 3.5]) {
    await time.fill(String(cut))
    await time.press('Enter')
    await page.keyboard.press('Shift+s')
  }
  await page.keyboard.press('Control+s')
  await page.waitForFunction(() => document.querySelector('.save-status')?.textContent === 'Saved')
  const split = await s.call<Project>('projects/' + saved.id)
  assert.deepEqual([split.clips.length, split.audio.length, split.titles.length], [5, 5, 10])
  for (let n = 0; n < 960; n++) {
    const t = n / 240
    const item = split.clips.find(i => activeAt(i, t))!
    const a = transformAt(saved.clips[0], t),
      b = transformAt(item, t - item.start)
    assert.ok(Math.abs(envelope(saved.clips[0], t) - envelope(item, t - item.start)) < 1e-8)
    for (const key of Object.keys(a) as (keyof typeof a)[])
      assert.ok(Math.abs(a[key] - b[key]) < 1e-7, 'Transform ' + key + ' at ' + t)
  }
  const last = await s.render(saved.id)
  await Promise.all([s.wait(first.id), s.wait(last.id)])
  const frames = (id: string) =>
    ffmpeg(['-i', s.output(id), '-an', '-pix_fmt', 'rgb24', '-threads', '1', '-f', 'rawvideo', 'pipe:1'])
  const orig = frames(first.id),
    edited = frames(last.id)
  const stride = 384 * 216 * 3
  assert.equal(edited.length, 96 * stride)
  assert.equal(edited.length, orig.length)
  let worst = 0
  for (let n = 0; n < 96; n++) {
    let error = 0
    for (let i = n * stride; i < (n + 1) * stride; i++) error += Math.abs(orig[i] - edited[i])
    worst = Math.max(worst, error / stride)
  }
  const pcm = (id: string) => {
    const b = ffmpeg(['-i', s.output(id), '-vn', '-f', 'f32le', '-ac', '2', '-ar', '48000', 'pipe:1'])
    return new Float32Array(b.buffer, b.byteOffset, b.length / 4)
  }
  const a = pcm(first.id),
    b = pcm(last.id)
  assert.equal(a.length, b.length)
  const audioError = Math.sqrt(a.reduce((sum, sample, n) => sum + (b[n] - sample) ** 2, 0) / a.length)
  console.log('Worst per-frame pixel error', worst, 'decoded audio RMS error', audioError)
  assert.ok(worst < 0.5 && audioError < 0.001)
  assert.deepEqual(errors, [])
  console.log(
    '✓ Repeated splits preserve overlapping fades, smooth motion, title animations and audio automation throughout the rendered timeline',
  )
  const movie = await s.media('red.mp4')
  const cuts = blank('Rapid cuts', 320, 180, 30)
  cuts.clips = Array.from({ length: 30 }, (_, n) => ({
    id: 'v' + n,
    mediaId: movie.id,
    start: n / 10,
    in: n / 10,
    out: (n + 1) / 10,
    volume: 1,
    fadeIn: 0,
    fadeOut: 0,
  }))
  const test = await s.call<Project>('projects', 'POST', cuts, 201)
  type Monitor = typeof window & { meters: AnalyserNode[]; decoders: number; starts: number }
  await page.addInitScript(() => {
    const g = window as Monitor
    g.meters = []
    g.starts = 0
    g.decoders = 0
    window.AudioContext = class extends AudioContext {
      createAnalyser() {
        const m = super.createAnalyser()
        g.meters.push(m)
        return m
      }
      createMediaElementSource(el: HTMLMediaElement) {
        g.decoders++
        el.addEventListener('play', () => g.starts++)
        return super.createMediaElementSource(el)
      }
    }
  })
  await page.goto(s.base + '/?project=' + test.id)
  await page.getByRole('button', { name: 'Play', exact: true }).waitFor()
  await page.waitForTimeout(400)
  await page.keyboard.press('Space')
  const result = await page.evaluate(async () => {
    const g = window as Monitor
    const data = new Float32Array(256)
    const readings: number[] = []
    for (let n = 0; n < 900; n++) {
      await new Promise(requestAnimationFrame)
      const meter = g.meters.find(m => m.fftSize === 256)
      if (!meter) continue
      meter.getFloatTimeDomainData(data)
      if (document.querySelector('.play-btn')?.getAttribute('aria-label') === 'Play') break
      readings.push(Math.max(...data))
    }
    const samples = readings.slice(8, -4)
    return {
      starts: g.starts,
      decoders: g.decoders,
      quiet: samples.filter(v => v < 0.001).length,
      total: samples.length,
    }
  })
  console.log('Thirty contiguous pieces', result)
  assert.equal(result.starts, 1)
  assert.equal(result.decoders, 1)
  assert.ok(result.total > 20 && result.quiet < result.total * 0.03)
  assert.deepEqual(errors, [])
} finally {
  await browser.close()
  await s.close()
}
