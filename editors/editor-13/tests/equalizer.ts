import assert from 'node:assert/strict'
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { chromium } from 'playwright-core'
import { coefficients, flatEQ, presets, responseDb } from '../src/shared/equalizer'
import { type Project, blank } from '../src/shared/model'
import { TestServer, ffmpeg, fixtures, work } from './fixture'

const output = join(work, 'equalizer')
mkdirSync(output, { recursive: true })
process.env.TMPDIR = output
fixtures()
const s = await new TestServer().start()
const browser = await chromium.launch({ channel: 'chrome' })
const page = await browser.newPage({ viewport: { width: 1440, height: 940 } })
const button = (name: string) => page.getByRole('button', { name, exact: true })
const errors: string[] = []
page.on('pageerror', e => errors.push(String(e)))
type Probe = typeof window & { meters: AnalyserNode[] }
try {
  for (const hum of [50, 60] as const) {
    const filters = coefficients({ ...flatEQ, hum })
    for (const hz of [hum, 2 * hum]) assert.ok(responseDb(filters, hz) < -80)
    assert.ok(responseDb(filters, 220) > -0.1)
  }
  const m = await s.media('tone.wav')
  const p = blank('Audio checks', 320, 180, 24)
  p.audio = [{ id: 'source', mediaId: m.id, start: 0, in: 0, out: 4, volume: 1, fadeIn: 0.06, fadeOut: 0 }]
  await s.call(
    'projects',
    'POST',
    { ...p, audio: [{ ...p.audio[0], equalizer: { ...flatEQ, lowCut: -1 } }] },
    400,
  )
  const doc = await s.call<Project>('projects', 'POST', p, 201)
  const measure = async () => {
    await page.locator('.save-status').click()
    await page.keyboard.press('Home')
    await page.keyboard.press('Space')
    await button('Pause').waitFor()
    await page.waitForTimeout(450)
    const rms = await page.evaluate(async () => {
      const meter = (window as Probe).meters.find(v => v.fftSize === 256)!
      const a = new Float32Array(meter.fftSize)
      let sum = 0
      for (let j = 0; j < 22; j++) {
        await new Promise(requestAnimationFrame)
        meter.getFloatTimeDomainData(a)
        for (const level of a) sum += level * level
      }
      return Math.sqrt(sum / (22 * a.length))
    })
    await page.keyboard.press('Space')
    return rms
  }
  await page.addInitScript(() => {
    const probe = window as Probe
    probe.meters = []
    window.AudioContext = class extends AudioContext {
      createAnalyser() {
        const a = super.createAnalyser()
        probe.meters.push(a)
        return a
      }
    }
  })
  await page.goto(s.base + '/?project=' + doc.id)
  await button('tone.wav on timeline').click()
  await button('Equalizer').click()
  await page.getByLabel('Equalizer preset').selectOption('Telephone')
  await page.getByLabel('De-hum', { exact: true }).selectOption('50')
  await page.locator('.section').filter({ hasText: 'Equalizer' }).first().scrollIntoViewIfNeeded()
  await page.screenshot({ path: join(output, 'eq.png'), animations: 'disabled' })
  const colored = await measure()
  await page.waitForFunction(() => document.querySelector('.save-status')?.textContent === 'Saved')
  const saved = await s.call<Project>('projects/' + doc.id)
  const eq = saved.audio[0].equalizer!
  assert.equal(eq.hum, 50)
  assert.equal(eq.lowCut, presets.Telephone.lowCut)
  const job = await s.render(doc.id)
  const before = await s.call('media/' + m.id + '/loudness', 'POST', {})
  const after = await s.call('media/' + m.id + '/loudness', 'POST', { equalizer: eq })
  await s.call('media/' + m.id + '/loudness', 'POST', { equalizer: { ...flatEQ, mid: 'wrong' } }, 400)
  const bypass = page.getByRole('switch', { name: 'Enable equalizer' })
  await bypass.click()
  const flat = await measure()
  const delta = 20 * Math.log10(colored / flat)
  const expected = responseDb(coefficients(eq), 200)
  await s.wait(job.id)
  const bytes = ffmpeg([
    '-ss',
    '1',
    '-i',
    s.output(job.id),
    '-vn',
    '-t',
    '1',
    '-ac',
    '2',
    '-ar',
    '48000',
    '-f',
    'f32le',
    'pipe:1',
  ])
  const pcm = new Float32Array(bytes.buffer, bytes.byteOffset, bytes.length / 4)
  const rms = Math.sqrt(pcm.reduce((sum, x) => sum + x * x, 0) / pcm.length)
  const decoded = 20 * Math.log10(rms / flat)
  console.log('EQ gain at 200 Hz in dB', {
    expected,
    browser: delta,
    mp4: decoded,
    loudness: after.lufs - before.lufs,
  })
  assert.ok(flat > 0.079 && flat < 0.1)
  assert.ok(Math.abs(expected - delta) < 0.6)
  assert.ok(Math.abs(expected - decoded) < 0.6)
  assert.ok(Math.abs(after.lufs - before.lufs - expected) < 0.6)
  await page.keyboard.press('Control+z')
  await page.waitForFunction(
    () =>
      document.querySelector('[aria-label="Enable equalizer"]')?.getAttribute('aria-checked') === 'true',
  )
  await page.keyboard.press('Home')
  await page.keyboard.press('Space')
  for (const name of ['Flat', 'Voice clarity', 'Music under voice', 'Telephone', 'Bass boost'])
    await page.getByLabel('Equalizer preset').selectOption(name)
  await page.waitForTimeout(250)
  assert.deepEqual(errors, [])
  console.log('✓ EQ, hum rejection, live preset switching, bypass, undo, integrated loudness and AAC match')
} finally {
  await browser.close()
  await s.close()
}
