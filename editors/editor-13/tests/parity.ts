// Compare the actual Chromium preview canvas with decoded H.264 output.
import { createCanvas, loadImage } from '@napi-rs/canvas'
import assert from 'node:assert/strict'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { chromium } from 'playwright-core'
import { type Clip, type Media, type Project, type Title, blank } from '../src/shared/model'
import { ffmpeg, fixtures, TestServer, work } from './fixture'

const folder = join(work, 'parity')
mkdirSync(folder, { recursive: true })
process.env.TMPDIR = folder
fixtures()
const s = await new TestServer().start()
const browser = await chromium.launch({
  channel: 'chrome',
  headless: true,
  args: ['--disable-background-timer-throttling'],
})
const page = await browser.newPage({ viewport: { width: 1600, height: 960 } })
page.on('pageerror', console.error)
function clip(m: Media, start: number, out: number, values: Partial<Clip> = {}): Clip {
  return {
    id: crypto.randomUUID(),
    mediaId: m.id,
    start,
    in: 0,
    out,
    volume: 1,
    fadeIn: 0,
    fadeOut: 0,
    ...values,
  }
}
function title(text: string, start: number, end: number, values: Partial<Title> = {}): Title {
  return {
    id: crypto.randomUUID(),
    text,
    start,
    end,
    x: 0.5,
    y: 0.5,
    color: '#ffffff',
    size: 0.137,
    ...values,
  }
}
const results: { name: string; n: number; mae: number; large: number }[] = []
async function compare(p: Project, frames: number[]) {
  const doc = await s.call<Project>('projects', 'POST', p, 201)
  const job = await s.render(doc.id)
  await page.goto(s.base + '/?project=' + doc.id)
  const surface = page.locator('.picture canvas')
  await surface.waitFor()
  await page.waitForTimeout(800)
  const { width: w, height: h } = p
  const snapshots: Buffer[] = []
  const timeline = page.getByLabel('Go to time', { exact: true })
  for (const n of frames) {
    await timeline.fill(String(n / p.fps))
    await timeline.press('Enter')
    await page.waitForTimeout(370)
    const capture = async () =>
      await surface.evaluate((el: HTMLCanvasElement) => el.toDataURL().split(',')[1])
    let prev = await capture()
    for (let i = 0; i < 10; i++) {
      await page.waitForTimeout(100)
      const data = await capture()
      if (prev === data && !(await page.locator('.viewer .spin').count())) break
      prev = data
    }
    const image = Buffer.from(prev, 'base64')
    writeFileSync(join(folder, p.name + '-' + n + '-preview.png'), image)
    const canvas = createCanvas(w, h)
    const ctx = canvas.getContext('2d')
    ctx.drawImage(await loadImage(image), 0, 0, w, h)
    snapshots.push(Buffer.from(ctx.getImageData(0, 0, w, h).data))
  }
  await s.wait(job.id)
  const filtered = frames.map(n => 'eq(n,' + n + ')').join('+')
  const movie = ffmpeg([
    '-i',
    s.output(job.id),
    '-an',
    '-vf',
    "select='" + filtered + "'",
    '-fps_mode',
    'passthrough',
    '-threads',
    '1',
    '-pix_fmt',
    'rgba',
    '-f',
    'rawvideo',
    'pipe:1',
  ])
  const stride = w * h * 4
  assert.equal(movie.length, frames.length * stride)
  for (let i = 0; i < frames.length; i++) {
    const screen = snapshots[i],
      file = movie.subarray(i * stride, (i + 1) * stride)
    const canvas = createCanvas(w, h),
      ctx = canvas.getContext('2d')
    const image = ctx.createImageData(w, h)
    image.data.set(file)
    ctx.putImageData(image, 0, 0)
    writeFileSync(join(folder, p.name + '-' + frames[i] + '-export.png'), canvas.toBuffer('image/png'))
    let err = 0,
      large = 0
    for (let k = 0; k < stride; k += 4) {
      const d =
        (Math.abs(screen[k] - file[k]) +
          Math.abs(screen[k + 1] - file[k + 1]) +
          Math.abs(screen[k + 2] - file[k + 2])) /
        3
      err += d
      if (d > 48) large++
    }
    const result = {
      name: p.name,
      n: frames[i],
      mae: +(err / (w * h)).toFixed(3),
      large: +((large * 100) / (w * h)).toFixed(2),
    }
    console.log(result)
    results.push(result)
  }
}
try {
  const [test, vfr, cut, jpeg, red, blue, green] = await Promise.all(
    ['chart.mp4', 'vfr-hevc.mov', 'colorcuts.mp4', 'rotated.jpg', 'red.mp4', 'blue.mp4', 'green.png'].map(
      n => s.media(n),
    ),
  )
  const simple = blank('straight', 640, 360, 30)
  simple.clips = [clip(test, 0, 2.25, { in: 0.25 }), clip(jpeg, 2, 1.4), clip(vfr, 3.4, 1.7)]
  simple.titles = [
    title('Golden hours', 0.1, 1.25, {
      font: 'playfair-display',
      italic: true,
      tracking: 0.05,
      shadow: 0.55,
    }),
    title('THE STORY', 2.65, 3.65, { bold: true, tracking: 0.3, background: '#261c88', bgOpacity: 0.85 }),
  ]
  await compare(simple, [0, 14, 52, 65, 86, 115, 138])
  const layers = blank('layers', 640, 360, 30)
  layers.clips = [
    clip(test, 0, 2.4, {
      in: 0.1,
      speed: 1.25,
      saturation: 0.5,
      contrast: 1.18,
      brightness: 0.9,
      sepia: 0.2,
      vignette: 0.55,
      blur: 0.004,
    }),
    clip(cut, 1.84, 2.8, { transition: { type: 'wipe', duration: 0.8 }, hue: 38, fadeOut: 0.5 }),
  ]
  layers.overlays = [
    clip(jpeg, 0.2, 3.25, {
      x: 0.25,
      y: 0.5,
      radius: 0.2,
      opacity: 0.8,
      rotation: -27,
      crop: { top: 0.1, bottom: 0.15, left: 0.18, right: 0.1 },
      scale: 0.72,
    }),
    clip(green, 0.45, 2, {
      motion: [
        { at: 0, x: 0.8, y: 0.16, rotation: 0, scale: 0.25, opacity: 0.28 },
        { at: 1.65, x: 0.82, y: 0.68, rotation: 45, scale: 0.51, opacity: 1 },
      ],
      mix: 'screen',
    }),
  ]
  layers.titles = [
    title('TRAVEL', 0.3, 2.7, {
      font: 'anton',
      tracking: 0.11,
      stroke: 0.06,
      strokeColor: '#af12e4',
      animation: 'pop',
      color: '#fdf605',
      bold: true,
    }),
    title('star', 1.6, 4.6, {
      shape: 'star',
      x: 0.25,
      y: 0.5,
      size: 0.23,
      width: 0.22,
      color: '#4298ca',
      animation: 'slide',
      rotation: 7,
    }),
    title('Next stop.\nHere we go!', 2.7, 4.1, {
      x: 0.55,
      y: 0.8,
      size: 0.055,
      background: '#021310',
      bold: true,
      caption: true,
    }),
  ]
  await compare(layers, [0, 10, 28, 42, 54, 60, 70, 93, 108, 133])
  const wipe = blank('blends', 640, 360, 24)
  wipe.clips = [
    clip(red, 0, 1.4, { fadeIn: 0.6 }),
    clip(blue, 1.4, 1.2, { fit: 'cover', transition: { type: 'dissolve', duration: 1 } }),
    clip(green, 2.6, 1, { transition: { type: 'flash', duration: 0.6 } }),
  ]
  await compare(wipe, [3, 16, 31, 35, 39, 55, 62, 64, 77])
  const keyed = await s.media('greenscreen.mp4')
  const effect = blank('matte', 640, 360, 30)
  effect.clips = [
    clip(blue, 0, 1, { fit: 'cover' }),
    clip(jpeg, 1, 1.5, { backdrop: 0.038 }),
    clip(test, 2.5, 1, { mask: 'ellipse' }),
  ]
  effect.overlays = [
    clip(keyed, 0, 1, { chroma: { color: '#00ff00', tolerance: 0.25, softness: 0.12, spill: 0.3 } }),
    clip(test, 1.2, 1.15, { x: 0.77, y: 0.72, mask: 'circle', scale: 0.44 }),
    clip(green, 2.5, 1, { mask: 'diamond', scale: 0.5 }),
  ]
  await compare(effect, [10, 35, 52, 92])
  const composited = await loadImage(join(folder, 'matte-10-export.png'))
  const canvas = createCanvas(640, 360),
    ctx = canvas.getContext('2d')
  ctx.drawImage(composited, 0, 0)
  const sample = (x: number, y: number) => ctx.getImageData(x, y, 1, 1).data
  assert.ok(sample(20, 20)[2] > 225, 'Original green must key out to reveal blue')
  assert.ok(sample(320, 180)[0] > 225, 'Foreground red must stay visible')
  const [alpha, webm, wide, portrait] = await Promise.all(
    ['prores-alpha.mov', 'alpha-vp9.webm', 'anamorphic.mp4', 'anamorphic-portrait.mov'].map(n =>
      s.media(n),
    ),
  )
  const transparent = blank('transparent', 640, 360, 30)
  transparent.background = '#0000ff'
  transparent.clips = [clip(alpha, 0, 1), clip(webm, 1, 1), clip(wide, 2, 1), clip(portrait, 3, 1)]
  await compare(transparent, [8, 36, 70, 99])
  const multi = blank('global', 960, 540, 30)
  const lines = [
    'Camión · À bientôt, São Paulo!',
    'Україна Ελλάδα · Привет, мир!',
    'مرحبا بالعالم · שלום עולם',
    '日本語の字幕 · 世界你好 · 안녕하세요',
    'नमस्ते दुनिया · กำลังเดินทาง',
    '🌎 ⛰️ 💡 ✨ 🟡 👩🏽‍💻 🙌',
  ]
  multi.titles = lines.map((t, i) => title(t, 0, 1, { y: 0.085 + i * 0.161, size: 0.053 }))
  await compare(multi, [6])
  for (const r of results) assert.ok(r.mae < 8 && r.large < 5, 'Frame deviation: ' + JSON.stringify(r))
  console.log('✓ Chromium and decoded MP4 match on ' + results.length + ' sampled frames')
} finally {
  await browser.close()
  await s.close()
}
