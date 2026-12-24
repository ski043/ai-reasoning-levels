// Test the browser MediaRecorder and all three independent streams. Only
// device acquisition is replaced, so no real display, camera or mic is read.
import assert from 'node:assert/strict'
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { chromium } from 'playwright-core'
import { type Asset, type Project, blank } from '../src/shared/model'
import { TestServer, ffmpeg, work } from './fixture'

const interrupt = process.argv.includes('--interrupt')
const output = join(work, interrupt ? 'interrupted' : 'capture')
mkdirSync(output, { recursive: true })
process.env.TMPDIR = output
const server = await new TestServer().start()
const browser = await chromium.launch({ channel: 'chrome', headless: true })
const context = await browser.newContext({
  viewport: interrupt ? { width: 1280, height: 720 } : { width: 1450, height: 920 },
})
let page = await context.newPage()
const errors: string[] = []
page.on('pageerror', e => errors.push(String(e)))
context.setDefaultTimeout(30000)
const button = (name: string) => page.getByRole('button', { name, exact: true })
const snap = async (name: string) =>
  page.screenshot({ path: join(output, name + '.png'), animations: 'disabled' })
type TestWindow = typeof window & { denied?: boolean; streams: MediaStream[] }
try {
  const installSources = () => {
    const w = window as TestWindow
    w.streams = []
    function generated(screen: boolean, video: boolean, audio: boolean) {
      const canvas = document.createElement('canvas')
      canvas.width = screen ? 640 : 320
      canvas.height = screen ? 360 : 180
      const ctx = canvas.getContext('2d')!
      const stream = video ? canvas.captureStream(30) : new MediaStream()
      if (video) {
        const draw = () => {
          ctx.fillStyle = screen ? '#183eea' : '#fa3030'
          ctx.fillRect(0, 0, canvas.width, canvas.height)
          ctx.fillStyle = 'white'
          ctx.fillRect((performance.now() / 6) % canvas.width, 10, 25, 25)
          if (stream.active) requestAnimationFrame(draw)
        }
        draw()
      }
      if (audio) {
        const ac = new AudioContext(),
          dest = ac.createMediaStreamDestination(),
          tone = ac.createOscillator(),
          gain = ac.createGain()
        tone.frequency.value = screen ? 540 : 900
        gain.gain.value = 0.2
        tone.connect(gain).connect(dest)
        tone.start()
        void ac.resume()
        stream.addTrack(dest.stream.getAudioTracks()[0])
      }
      w.streams.push(stream)
      return stream
    }
    navigator.mediaDevices.getDisplayMedia = async opts => generated(true, true, !!opts?.audio)
    navigator.mediaDevices.getUserMedia = async opts => {
      if (w.denied) throw new DOMException('Access denied', 'NotAllowedError')
      return generated(false, !!opts?.video, !!opts?.audio)
    }
  }
  await context.addInitScript({
    content: 'globalThis.__name = v => v; (' + installSources.toString() + ')()',
  })
  const p = await server.call<Project>('projects', 'POST', blank('Capture test', 640, 360, 30), 201)
  const doc = () => server.call<Project>('projects/' + p.id)
  const stopped = () =>
    page.evaluate(() =>
      (window as TestWindow).streams.every(s => s.getTracks().every(t => t.readyState === 'ended')),
    )
  await page.goto(server.base + '/?project=' + p.id)
  assert.ok(await page.evaluate(() => !!(window as TestWindow).streams))
  await button('Record video').click()
  await button('Screen + camera').click()
  await page.getByRole('switch', { name: 'Record microphone' }).click()
  await page.getByRole('switch', { name: 'Record shared audio' }).click()
  await page.evaluate(() => {
    ;(window as TestWindow).denied = true
  })
  await button('Connect sources').click()
  await page.getByRole('alert').waitFor()
  assert.ok(await stopped())
  await page.evaluate(() => {
    ;(window as TestWindow).denied = false
  })
  await button('Connect sources').click()
  await button('Start recording').waitFor()
  await page.waitForFunction(
    () =>
      [...document.querySelectorAll('video')].filter(v => v.srcObject && v.readyState >= 2).length === 2,
  )
  await snap('sources')
  await button('Start recording').click()
  if (interrupt) {
    // Crash the tab with three recorders running, without delivering stop.
    // Only the complete chunks that reached IndexedDB will be available.
    await page.waitForTimeout(3950)
    await page.close({ runBeforeUnload: false })
    page = await context.newPage()
    page.on('pageerror', e => errors.push(String(e)))
    await page.goto(server.base + '/?project=' + p.id)
  } else {
    await page.waitForTimeout(1300)
    await page.getByRole('dialog').getByRole('button', { name: 'Pause', exact: true }).click()
    await page.waitForTimeout(400)
    await button('Resume').click()
    await page.waitForTimeout(1250)
    await button('Stop recording').click()
    await button('Add to timeline').waitFor()
    assert.ok(await stopped())
    await snap('review')
    const download = page.waitForEvent('download')
    await button('Download camera recording').click()
    assert.match((await download).suggestedFilename(), /^Camera .*webm$/)
    await page.reload()
  }
  assert.ok(await page.evaluate(() => !!(window as TestWindow).streams))
  await button('Record video').click()
  await page.getByRole('button', { name: /Recover recording/ }).click()
  await button('Add to timeline').click()
  await page.getByRole('dialog').waitFor({ state: 'hidden', timeout: 70000 })
  const saved = await doc()
  assert.equal(saved.clips.length, 1)
  assert.equal(saved.overlays?.length, 1)
  assert.equal(saved.audio.length, 1)
  const all = [...saved.clips, ...saved.overlays!, ...saved.audio]
  assert.ok(
    all.every(c => c.start === 0 && c.groupId && c.groupId === all[0].groupId && c.out > 1.5 && c.out < 5),
  )
  console.log(
    'Source lengths',
    all.map(c => c.out),
  )
  const job = await server.render(p.id)
  await page.waitForFunction(
    async () => {
      const r = await (await fetch('/api/media?details=1')).json()
      return r.media.length === 3 && r.media.every((m: Asset) => m.preview === 'ready')
    },
    null,
    { timeout: 60000 },
  )
  const media = (await server.call('media?details=1')).media as Asset[]
  assert.deepEqual(
    media.map(m => [m.type, m.hasAudio]),
    [
      ['video', true],
      ['video', false],
      ['audio', true],
    ],
  )
  await page.keyboard.press('Control+z')
  await page.waitForFunction(() => document.querySelectorAll('[data-item-id]').length === 0)
  await page.locator('.save-status').click()
  await page.waitForFunction(() => document.querySelector('.save-status')?.textContent === 'Saved')
  assert.equal((await doc()).clips.length, 0)
  await page.keyboard.press('Control+Shift+z')
  await page.getByLabel('Go to time').fill('1.1')
  await page.getByLabel('Go to time').press('Enter')
  await page.waitForFunction(() => {
    const c = document.querySelector<HTMLCanvasElement>('.picture canvas')
    if (!c) return false
    const ctx = c.getContext('2d')!
    return (
      ctx.getImageData(c.width * 0.5, c.height * 0.5, 1, 1).data[2] > 185 &&
      ctx.getImageData(c.width * 0.81, c.height * 0.79, 1, 1).data[0] > 200
    )
  })
  await snap('timeline')
  await server.wait(job.id)
  const path = server.output(job.id)
  const pixels = ffmpeg([
    '-ss',
    '1',
    '-i',
    path,
    '-frames:v',
    '1',
    '-pix_fmt',
    'rgb24',
    '-f',
    'rawvideo',
    'pipe:1',
  ])
  assert.ok(pixels[(180 * 640 + 320) * 3 + 2] > 185)
  assert.ok(pixels[(285 * 640 + 520) * 3] > 200)
  const bytes = ffmpeg([
    '-ss',
    '0.3',
    '-i',
    path,
    '-vn',
    '-ar',
    '24000',
    '-ac',
    '1',
    '-t',
    '0.65',
    '-f',
    'f32le',
    'pipe:1',
  ])
  const pcm = new Float32Array(bytes.buffer, bytes.byteOffset, bytes.length / 4)
  function power(f: number) {
    let x = 0,
      y = 0
    for (const [n, v] of pcm.entries()) {
      const w = (n / 24000) * Math.PI * 2 * f
      x += Math.cos(w) * v
      y += Math.sin(w) * v
    }
    return Math.hypot(x, y) / pcm.length
  }
  assert.ok(power(540) > 0.03 && power(900) > 0.03)
  assert.ok(await page.evaluate(() => !!(window as TestWindow).streams))
  await button('Record video').click()
  await page.waitForTimeout(200)
  assert.equal(await page.getByRole('button', { name: /Recover recording/ }).count(), 0)
  assert.deepEqual(errors, [])
  console.log(
    interrupt
      ? '✓ Recovery in a new tab after interruption during capture, grouped edits, both pictures and audio streams in MP4'
      : '✓ Device release on permission failure, recording, pause and resume, recovery after reload, grouped undo and redo, picture-in-picture and both audio streams in MP4',
  )
} catch (e) {
  await snap('failure')
  console.error(
    await page
      .locator('.modal')
      .innerText({ timeout: 500 })
      .catch(() => ''),
    errors,
    server.logs.slice(-700),
  )
  throw e
} finally {
  await browser.close()
  await server.close()
}
