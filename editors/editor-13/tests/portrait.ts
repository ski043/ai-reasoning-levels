import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { chromium } from 'playwright-core'
import assert from 'node:assert/strict'
import { blank, type Project } from '../src/shared/model'
import { TestServer, ffmpeg, fixtures, toFile, probe, work } from './fixture'
const folder = join(work, 'short-form')
mkdirSync(folder, { recursive: true })
process.env.TMPDIR = folder
fixtures()
const src = join(folder, 'Phone footage.mov')
ffmpeg(
  [
    '-display_rotation',
    '90',
    '-i',
    toFile('vfr-hevc.mov'),
    '-i',
    toFile('tone.wav'),
    '-map',
    '0:v:0',
    '-map',
    '1:a:0',
    '-c:v',
    'copy',
    '-c:a',
    'aac',
    '-t',
    '2',
    '-movflags',
    '+faststart',
  ],
  { file: src },
)
const s = await new TestServer().start()
const browser = await chromium.launch({ channel: 'chrome', headless: true })
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } })
page.setDefaultTimeout(60000)
const errors: string[] = []
page.on('pageerror', e => errors.push(e.message))
const button = (name: string) => page.getByRole('button', { name, exact: true })
const field = (name: string) => page.getByLabel(name, { exact: true })
try {
  const p = await s.call<Project>('projects', 'POST', blank('Vertical project', 720, 1280, 30), 201)
  await page.goto(s.base + '/?project=' + p.id)
  await page.locator('#file-select').setInputFiles(src)
  await page.locator('.tile.clips').waitFor()
  await page.waitForFunction(async () => {
    const m = (await (await fetch('/api/media?details=1')).json()).media[0]
    return m.preview === 'ready' && !!m.waveform && !!m.thumbs
  })
  const [item] = (await s.call('media')).media
  assert.deepEqual([item.width, item.height, item.hasAudio], [270, 480, true])
  await field('Go to time').fill('1.55')
  await field('Go to time').press('Enter')
  // The API can mark a proxy ready one refresh before the browser switches
  // from the temporary poster to the video. Compare the actual video frame.
  await page.waitForFunction(() => !document.querySelector('.processing,.preview-wait'))
  await page.waitForTimeout(400)
  const rgb = await page.locator('.picture canvas').evaluate((v: HTMLCanvasElement) => {
    const c = document.createElement('canvas')
    c.width = 54
    c.height = 96
    const ctx = c.getContext('2d')!
    ctx.imageSmoothingQuality = 'high'
    ctx.drawImage(v, 0, 0, c.width, c.height)
    return [...ctx.getImageData(0, 0, 54, 96).data].filter((_, n) => n % 4 !== 3)
  })
  await page.screenshot({ path: join(folder, 'short.png') })
  await button('Export').click()
  await field('Export resolution').selectOption('1080')
  await field('Export frame rate').selectOption('59.94')
  await field('Export quality').selectOption('master')
  await button('Export MP4').click()
  const btn = page.getByRole('link', { name: 'Download' }).first()
  await btn.waitFor({ timeout: 120000 })
  const [dl] = await Promise.all([page.waitForEvent('download'), btn.click()])
  const out = join(folder, 'post.mp4')
  await dl.saveAs(out)
  const [{ width, height, codec_name, r_frame_rate, nb_frames }, a] = probe(out).streams
  assert.deepEqual([width, height, codec_name, a.codec_name], [1080, 1920, 'h264', 'aac'])
  const [n, d] = r_frame_rate.split('/').map(Number)
  assert.ok(Math.abs(n / d - 59.94) < 0.001)
  assert.ok(+nb_frames >= 118 && +nb_frames <= 121)
  ffmpeg(['-xerror', '-i', out, '-map', '0:v', '-map', '0:a', '-f', 'null', '-'])
  const encoded = ffmpeg([
    '-ss',
    String(94 / 59.94),
    '-i',
    out,
    '-frames:v',
    '1',
    '-vf',
    'scale=54:96:flags=area',
    '-threads',
    '1',
    '-pix_fmt',
    'rgb24',
    '-f',
    'rawvideo',
    'pipe:1',
  ])
  assert.equal(encoded.length, rgb.length)
  const delta = rgb.reduce((sum, v, n) => sum + Math.abs(v - encoded[n]), 0) / rgb.length
  console.log(
    'Portrait preview vs 59.94 fps MP4, average difference',
    delta.toFixed(3),
    'on the 0-255 scale',
  )
  assert.ok(delta < 12)
  await button('Back to editor').click()
  await page.keyboard.press('Control+z')
  await page.keyboard.press('Control+s')
  await page.waitForFunction(() => document.querySelector('.save-status')?.textContent === 'Saved')
  const result = await s.call('projects/' + p.id)
  assert.deepEqual([result.width, result.height, result.fps], [720, 1280, 30])
  assert.deepEqual(errors, [])
  console.log(
    '✓ VFR 10-bit HEVC phone input, rotation, audio, preview, 9:16 export at 1080 × 1920,',
    n / d,
    'fps,',
    nb_frames,
    'frames, browser download and undo of delivery settings',
  )
} finally {
  await browser.close()
  await s.close()
}
