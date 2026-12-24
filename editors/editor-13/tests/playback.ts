// Exercise uninterrupted real-time playback in the installed browser. Observe the
// public canvas drawing operations and audio output without changing the player.
import assert from 'node:assert/strict'
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { chromium } from 'playwright-core'
import { type Project } from '../src/shared/model'
import { TestServer, work } from './fixture'

type Sample = {
  wall: number
  src: string
  audio: number
  video: number
  level: number
  frames: number
}
type Monitor = typeof window & { samples: Sample[]; active: boolean }
const output = join(work, 'playback')
mkdirSync(output, { recursive: true })
process.env.TMPDIR = output
const s = await new TestServer().start()
const browser = await chromium.launch({
  channel: 'chrome',
  args: ['--disable-background-timer-throttling'],
})
try {
  const p = await s.call<Project>('starter', 'POST', undefined, 201)
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
  const errors: string[] = []
  page.on('pageerror', e => errors.push(String(e)))
  await page.addInitScript((music: string) => {
    const monitor = window as Monitor
    monitor.samples = []
    monitor.active = false
    const meters: AnalyserNode[] = []
    let track: HTMLMediaElement | undefined
    window.AudioContext = class extends AudioContext {
      createAnalyser() {
        const a = super.createAnalyser()
        meters.push(a)
        return a
      }
      createMediaElementSource(el: HTMLMediaElement) {
        if (el.src.includes(music)) track = el
        return super.createMediaElementSource(el)
      }
    }
    const buf = new Float32Array(256)
    const orig = CanvasRenderingContext2D.prototype.drawImage
    CanvasRenderingContext2D.prototype.drawImage = function (source: CanvasImageSource, ...args: number[]) {
      if (
        monitor.active &&
        this.canvas.matches('.picture canvas') &&
        (source instanceof HTMLVideoElement || source instanceof HTMLImageElement)
      ) {
        const meter = meters.find(e => e.fftSize === 256)
        meter?.getFloatTimeDomainData(buf)
        const vid = source instanceof HTMLVideoElement ? source : null
        monitor.samples.push({
          wall: performance.now(),
          src: source.src.split('/').at(-2)!,
          audio: track?.currentTime || 0,
          video: vid?.currentTime ?? -1,
          level: Math.max(Math.max(...buf), -Math.min(...buf)),
          frames: vid?.getVideoPlaybackQuality().totalVideoFrames || 0,
        })
      }
      Reflect.apply(orig, this, [source, ...args])
    }
  }, p.audio[0].mediaId)
  await page.goto(s.base + '/?project=' + p.id)
  await page.getByRole('button', { name: 'Play', exact: true }).waitFor()
  await page.keyboard.press('Home')
  await page.waitForFunction(
    () => document.querySelector<HTMLInputElement>('[aria-label="Go to time"]')?.value === '00:00:00:00',
  )
  await page.waitForTimeout(300)
  await page.evaluate(() => {
    ;(window as Monitor).active = true
  })
  await page.keyboard.press('Space')
  await page.getByRole('button', { name: 'Pause', exact: true }).waitFor()
  await page.getByRole('button', { name: 'Play', exact: true }).waitFor({ timeout: 47000 })
  const samples = await page.evaluate(() => (window as Monitor).samples)
  assert.deepEqual(errors, [])
  assert.ok(samples.length)
  const elapsed = (samples.at(-1)!.wall - samples[0].wall) / 1000
  const lags: number[] = []
  const frames = new Set<string>()
  for (const [j, clip] of p.clips.entries()) {
    const readings = samples.filter(v => v.src === clip.mediaId)
    assert.ok(readings.length > 10, 'Shot ' + (j + 1) + ' did not play')
    for (const v of readings) {
      if (v.video < 0) continue
      frames.add(v.src + '-' + v.frames)
      if (v.audio > clip.start + 0.55 && v.audio < clip.start + clip.out - 0.55)
        lags.push(Math.abs(v.video + clip.start - v.audio))
    }
  }
  const mid = samples.filter(v => v.audio > 0.8 && v.audio < 29)
  const quiet = mid.filter(v => v.level < 0.00005).length
  const p95 = lags.sort((a, b) => a - b)[Math.floor(lags.length * 0.95)]
  const gaps = samples
    .slice(1)
    .map((v, j) => v.wall - samples[j].wall)
    .sort((a, b) => a - b)
  const p95gap = gaps[Math.floor(gaps.length * 0.95)]
  console.log(
    'Seconds',
    elapsed.toFixed(2),
    'draws',
    samples.length,
    'decoded frames seen',
    frames.size,
    '95th percentile draw interval',
    p95gap.toFixed(2),
    'ms, A/V clock difference',
    Math.round(p95 * 1000),
    'ms, silent blocks',
    quiet,
    '/',
    mid.length,
  )
  assert.ok(elapsed >= 29.8 && elapsed < 33)
  assert.ok(mid.length > 300 && quiet / mid.length < 0.04)
  assert.ok(frames.size > 320 && p95 < 0.18 && p95gap < 120)
  console.log('✓ Continuous soundtrack and six shots across hard cuts and dissolves')
} finally {
  await browser.close()
  await s.close()
}
