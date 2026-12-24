import assert from 'node:assert/strict'
import { mkdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { chromium, type Locator } from 'playwright-core'
import { duration, type Project } from '../src/shared/model'
import { fixtures, probe, TestServer, toFile, work } from './fixture'

const output = join(work, 'browser')
mkdirSync(output, { recursive: true })
process.env.TMPDIR = output
fixtures()
const server = await new TestServer().start()
const browser = await chromium.launch({
  channel: 'chrome',
  headless: true,
  args: [
    '--use-fake-ui-for-media-stream',
    '--use-fake-device-for-media-stream',
    '--disable-background-timer-throttling',
  ],
})
const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, acceptDownloads: true })
page.setDefaultTimeout(25000)
const errors: string[] = []
page.on('pageerror', e => {
  errors.push(String(e))
  console.log('Page error:', e)
})
page.on('console', e => {
  if (e.type() === 'error' || e.type() === 'warning') console.log(e.type(), e.text().slice(0, 300))
})
page.on('response', r => {
  if (r.status() >= 400) console.log('Response', r.status(), r.url())
})
await page.addInitScript(() => {
  const Original = window.AudioContext
  window.AudioContext = class extends Original {
    createAnalyser() {
      const node = super.createAnalyser()
      ;(window as any).meter = node
      return node
    }
  }
})
const button = (name: string) => page.getByRole('button', { name, exact: true })
const field = (name: string) => page.getByLabel(name, { exact: true })
const key = (name: string) => page.keyboard.press(name)
const tile = (name: string) => button(name + ' on timeline')
const snap = async (name: string) => {
  await page.screenshot({ path: join(output, name + '.png'), animations: 'disabled' })
}
const save = async () => {
  await page.locator('.app-header').click({ position: { x: 600, y: 25 } })
  await key('Control+s')
  await page.waitForFunction(() => document.querySelector('.save-status')?.textContent === 'Saved')
}
function projectId() {
  return new URL(page.url()).searchParams.get('project')!
}
const project = (): Promise<Project> => server.call('projects/' + projectId())
const number = async (label: string, v: number | string) => {
  const el = page.locator('.inspector, .modal').getByLabel(label, { exact: true }).last()
  await el.fill(String(v))
  await el.press('Enter')
}
const drag = async (locator: Locator, x: number, y = 0) => {
  const b = (await locator.boundingBox())!
  const fromX = b.x + b.width / 2,
    fromY = b.y + b.height / 2
  await page.mouse.move(fromX, fromY)
  await page.mouse.down()
  await page.mouse.move(fromX + x, fromY + y, { steps: 12 })
  await page.mouse.up()
}
const go = async (value: string) => {
  await field('Go to time').fill(value)
  await field('Go to time').press('Enter')
  await page.waitForTimeout(220)
}
async function pixel(x = 0.5, y = 0.5) {
  return await page
    .locator('.picture canvas')
    .evaluate(
      (c: HTMLCanvasElement, rx: number[]) => [
        ...c.getContext('2d')!.getImageData(c.width * rx[0], c.height * rx[1], 1, 1).data,
      ],
      [x, y],
    )
}
async function checkAudio() {
  await page.waitForFunction(
    () => {
      const meter = (window as any).meter as AnalyserNode
      if (!meter) return false
      const a = new Float32Array(meter.fftSize)
      meter.getFloatTimeDomainData(a)
      return a.some(v => Math.abs(v) > 0.005)
    },
    null,
    { timeout: 4000 },
  )
}
async function count(selector: string, n: number) {
  await page.waitForFunction(
    ([sel, n]) => document.querySelectorAll(sel as string).length === Number(n),
    [selector, n],
  )
}
try {
  await page.goto(server.base)
  await page.locator('.picture canvas').waitFor()
  await page.waitForTimeout(700)
  await snap('01-start')
  const demo = await project()
  assert.equal(demo.name, 'Alpine Escape')
  assert.equal(await page.locator('.timeline .tile.clips').count(), 6)
  await button('Auto').click()
  await page.getByRole('menuitem', { name: 'Quarter resolution' }).click()
  await page.waitForFunction(
    () => document.querySelector<HTMLCanvasElement>('.picture canvas')?.width === 480,
  )
  const [still] = await Promise.all([
    page.waitForEvent('download', { timeout: 120000 }),
    button('Save full-resolution frame').click(),
  ])
  const cover = join(output, 'cover.png')
  await still.saveAs(cover)
  const image = probe(cover).streams[0]
  assert.deepEqual([image.width, image.height, image.codec_name], [1920, 1080, 'png'])
  await button('Quarter').click()
  await page.getByRole('menuitem', { name: 'Auto resolution' }).click()
  console.log('✓ Full 1080p still from quarter-size preview')
  await button('Play').click()
  await checkAudio()
  await page.waitForTimeout(490)
  await button('Pause').click()
  assert.notEqual(await field('Go to time').inputValue(), '00:00:02:15')
  await key('Home')
  await key('ArrowRight')
  assert.equal(await field('Go to time').inputValue(), '00:00:00:01')
  await go('2.5')
  const box = (await page.locator('.picture canvas').boundingBox())!
  const cx = box.x + box.width / 2,
    cy = box.y + box.height * 0.475
  await page.mouse.dblclick(cx, cy)
  await field('Edit text on canvas').fill('NORTH')
  await key('Enter')
  await page.mouse.move(cx, cy)
  await page.mouse.down()
  await page.mouse.move(cx + 35, cy + 50, { steps: 10 })
  await page.mouse.up()
  await save()
  const title = (await project()).titles[0]
  assert.equal(title.text, 'NORTH')
  assert.ok(title.x > 0.53 && title.y > 0.55)
  await key('Control+z')
  await save()
  assert.equal((await project()).titles[0].x, 0.5)
  await key('Control+Shift+z')
  await save()
  assert.equal((await project()).titles[0].x, title.x)
  console.log('✓ Playback, real Web Audio signal, frame stepping, on-canvas titles, undo and redo')
  await button('New project').click()
  await page.getByRole('dialog').getByLabel('Project name').fill('Browser movie')
  await number('Width', 640)
  await number('Height', 360)
  await snap('02-new')
  await button('Create project').click()
  await page.locator('.canvas-empty').waitFor()
  const firstId = projectId()
  await page
    .locator('#file-select')
    .setInputFiles(['red.mp4', 'blue.mp4', 'green.png', 'tone.wav'].map(toFile))
  await count('.tile.clips', 3)
  await count('.tile.audio', 1)
  await page.waitForTimeout(500)
  await save()
  const imported = await project()
  assert.equal(imported.name, 'Browser movie')
  assert.deepEqual(
    [imported.width, imported.height, imported.audio.length, imported.clips.length],
    [640, 360, 1, 3],
  )
  assert.deepEqual(
    imported.clips.map(i => i.start),
    [0, 3, 5],
  )
  assert.ok((await pixel())[0] > 210, 'Red preview frame at 0')
  await go('3.5')
  assert.ok((await pixel())[2] > 210, 'Blue preview at 3.5')
  await go('6')
  assert.ok((await pixel())[1] > 210, 'Image preview at 6')
  await snap('03-import')
  await go('1.25')
  await tile('red.mp4').click()
  await key('s')
  assert.equal(await page.locator('.tile.clips').count(), 4)
  await key('Control+z')
  await count('.tile.clips', 3)
  await drag(tile('red.mp4').locator('.trim-r'), -85)
  await save()
  const trimmed = (await project()).clips[0]
  assert.ok(trimmed.out < 2.9 && trimmed.out > 2, 'Trimmed right handle')
  await key('Control+z')
  await drag(tile('blue.mp4'), -270)
  await save()
  assert.equal((await project()).clips[0].mediaId, imported.clips[1].mediaId, 'Swapped clips')
  await key('Control+z')
  await save()
  assert.deepEqual((await project()).clips, imported.clips)
  await tile('tone.wav').click()
  await number('Volume value', 38)
  await number('Fade out value', 0.5)
  await save()
  assert.equal((await project()).audio[0].volume, 0.38)
  assert.equal((await project()).audio[0].fadeOut, 0.5)
  console.log('✓ Multi-file import, color preview, split, trim, reorder and audio controls')
  await go('1')
  await button('Text').click()
  await button('Add text').click()
  await field('Edit text on canvas').fill('Quick save')
  await page.reload()
  await page.locator('.picture canvas').waitFor()
  await page.waitForTimeout(750)
  assert.equal(projectId(), firstId)
  assert.equal((await project()).titles[0].text, 'Quick save')
  await snap('04-reload')
  await tile('Quick save').click()
  await key('Backspace')
  await save()
  assert.equal((await project()).titles.length, 0)
  await key('Control+z')
  await button('Captions').click()
  const srt =
    '1\n00:00:00,500 --> 00:00:02,100\nHello there\n\n2\n00:00:02,400 --> 00:00:04,100\nPart two\n'
  await page
    .locator('input[accept=".srt,.vtt"]')
    .setInputFiles({ name: 'sample.srt', mimeType: 'text/plain', buffer: Buffer.from(srt) })
  await count('.caption-row', 2)
  await page.locator('.caption-row textarea').first().fill('Edited line')
  await save()
  assert.equal((await project()).titles[1].text, 'Edited line')
  const [srtDownload] = await Promise.all([page.waitForEvent('download'), button('Download SRT').click()])
  assert.match(readFileSync(await srtDownload.path(), 'utf8'), /Edited line/)
  await snap('05-captions')
  console.log('✓ Immediate reload recovery, delete, SRT import, edit and download')
  await tile('red.mp4').click()
  await button('Effects').click()
  await button('Noir').click()
  await snap('06-effects')
  await button('Transitions').click()
  await button('Dissolve').click()
  await save()
  const styled = await project()
  assert.equal(styled.clips[0].saturation, 0)
  assert.equal(styled.clips[1].transition?.type, 'dissolve')
  await page.getByRole('tab', { name: 'Speed' }).click()
  await page.locator('.speed-values').getByText('2×', { exact: true }).click()
  await save()
  assert.equal((await project()).clips[1].speed, 2)
  await button('Elements').click()
  await button('Star').click()
  await save()
  assert.equal((await project()).titles.at(-1)?.shape, 'star')
  await button('Media').click()
  await go('2')
  await button('More options for green.png').click({ force: true })
  await page.getByRole('menuitem', { name: 'Add as overlay' }).click()
  await save()
  assert.equal((await project()).overlays?.length, 1)
  await button('Add keyframe').click()
  await go('3')
  await number('Scale value', 75)
  await save()
  assert.equal((await project()).overlays?.[0].motion?.length, 2)
  await snap('07-overlay')
  console.log('✓ Color, transition, clip speed, graphics, overlays and transform keyframes')
  await button('Export').click()
  await snap('08-export')
  await button('Export MP4').click()
  const link = page.getByRole('link', { name: 'Download' }).first()
  await link.waitFor({ timeout: 150000 })
  const [download] = await Promise.all([page.waitForEvent('download'), link.click()])
  await download.saveAs(join(output, 'browser.mp4'))
  const meta = probe(join(output, 'browser.mp4'))
  assert.equal(meta.streams[0].codec_name, 'h264')
  assert.equal(meta.streams[1].codec_name, 'aac')
  assert.equal(meta.streams[0].width, 640)
  assert.ok(Math.abs(Number(meta.format.duration) - duration(await project())) < 0.034)
  await snap('09-finished')
  await button('Back to editor').click()
  console.log('✓ Server export, progress, download and output metadata')
  await button('New project').click()
  await button('Create project').click()
  await page.locator('.canvas-empty').waitFor()
  // Only substitute the microphone. Exercise the browser's real MediaRecorder,
  // container handling, upload, waveform generator and timeline playback.
  await page.evaluate(() => {
    navigator.mediaDevices.getUserMedia = async () => {
      const audio = new AudioContext()
      const destination = audio.createMediaStreamDestination()
      const osc = audio.createOscillator()
      osc.frequency.value = 440
      osc.connect(destination)
      osc.start()
      await audio.resume()
      ;(window as any).voiceTest = { audio, osc, destination }
      return destination.stream
    }
  })
  await button('Record voiceover').click()
  await button('Start recording').click()
  await button('Stop and add to timeline').waitFor()
  await page.waitForTimeout(1250)
  await button('Stop and add to timeline').click()
  await count('.tile.audio', 1)
  await save()
  assert.ok((await project()).audio[0].out > 1)
  await button('Play').click()
  await checkAudio()
  await page.waitForTimeout(100)
  await key('Space')
  console.log('✓ Voiceover with synthesized microphone input and Chrome MediaRecorder')
  assert.deepEqual(errors, [])
} catch (e) {
  console.log('Server log:', server.logs.slice(-1600))
  console.log('Page:', (await page.locator('body').innerText()).slice(0, 1200))
  await snap('failure')
  throw e
} finally {
  await browser.close()
  await server.close()
}
