import { chromium } from 'playwright-core'
import { spawn, execFileSync } from 'node:child_process'
import { once } from 'node:events'
import { mkdirSync, rmSync, mkdtempSync, statSync } from 'node:fs'
import { join, resolve } from 'node:path'
import assert from 'node:assert/strict'
mkdirSync('.test', { recursive: true })
const dir = mkdtempSync(resolve('.test/ui-'))
const server = spawn('./start.sh', {
  env: { ...process.env, PORT: '0', DATA_DIR: dir },
  stdio: ['ignore', 'pipe', 'inherit'],
})
const [start] = await once(server.stdout, 'data')
const base = 'http://localhost:' + start.toString().trim().split(' ').at(-1)
const browser = await chromium.launch({
  channel: 'chrome',
  headless: true,
  args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'],
})
const page = await browser.newPage({ viewport: { width: 1366, height: 820 } })
const errors = []
page.on('pageerror', (e) => {
  console.error(e)
  errors.push(e)
})
page.on('console', (m) => {
  if (m.type() === 'error') console.warn(m.text())
})
const loc = (x) => page.locator(x)
const button = (name) => page.getByRole('button', { name, exact: true }).first()
const click = async (name) => button(name).click()
const key = (k) => page.keyboard.press(k)
const delay = (n) => page.waitForTimeout(n)
const log = (msg) => console.log('✓ ' + msg)
const drag = async (x, y, u, v) => {
  await page.mouse.move(x, y)
  await page.mouse.down()
  await page.mouse.move(u, v, { steps: 9 })
  await page.mouse.up()
}
const saved = async () => {
  await page.waitForFunction(() => document.querySelector('.saved')?.innerText === 'Saved')
  return fetch(base + '/api/projects/' + new URL(page.url()).searchParams.get('project')).then((r) =>
    r.json(),
  )
}
const pixel = () =>
  page
    .locator('.screen canvas')
    .evaluate((c) => [...c.getContext('2d').getImageData(c.width / 2, c.height / 2, 1, 1).data])
page.setDefaultTimeout(15000)
try {
  await page.goto(base)
  await page.waitForSelector('.clip.titles')
  await page.waitForFunction(() => !document.querySelector('.loading'))
  await delay(400)
  assert((await pixel()).slice(0, 3).some((v) => v > 30))
  await key('Space')
  await delay(900)
  await key('Space')
  assert((await loc('.time').textContent()).startsWith('00:00:03'))
  log('Sample project and transport')
  await click('Projects')
  await click('New project')
  await page.getByLabel('Project name').fill('Browser test')
  await page.getByLabel('Width', { exact: true }).fill('640')
  await page.getByLabel('Height', { exact: true }).fill('360')
  await click('Create project')
  await page.waitForSelector('.screenEmpty')
  const gen = (args, name) =>
    execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-f', 'lavfi', ...args, join(dir, name)])
  gen(
    [
      '-i',
      'color=c=red:size=320x180:duration=4:rate=30',
      '-f',
      'lavfi',
      '-i',
      'sine=f=440:d=4',
      '-c:v',
      'libx264',
      '-c:a',
      'aac',
    ],
    'a.mp4',
  )
  gen(['-i', 'color=c=blue:size=320x180', '-frames:v', '1'], 'b.png')
  gen(['-i', 'sine=f=880:d=5'], 'c.wav')
  await loc('input[type=file]').setInputFiles(['a.mp4', 'b.png', 'c.wav'].map((n) => join(dir, n)))
  await page.waitForFunction(() => document.querySelectorAll('.asset').length === 10)
  await delay(600)
  assert((await pixel())[0] > 220)
  await key('Space')
  await delay(700)
  await key('Space')
  assert(!(await loc('.time').textContent()).startsWith('00:00:00:00'))
  await loc('.asset').filter({ hasText: 'b.png' }).locator('.thumb').click()
  await click('Add to timeline')
  await delay(450)
  assert((await pixel())[2] > 220)
  await key('Home')
  await loc('.asset')
    .filter({ hasText: 'c.wav' })
    .dragTo(loc('[data-track="audio"]'), { targetPosition: { x: 3, y: 15 } })
  await page.waitForSelector('.clip.audio')
  log('Generated video with sound, image, WAV import and drag to track')
  const movie = loc('.clip.clips').first()
  let box = await movie.boundingBox()
  await page.mouse.click(box.x + box.width * 0.5, box.y + 20)
  await key('s')
  assert.equal(await loc('.clip.clips').count(), 3)
  await key('Meta+z')
  assert.equal(await loc('.clip.clips').count(), 2)
  await key('Meta+Shift+z')
  assert.equal(await loc('.clip.clips').count(), 3)
  await key('Backspace')
  assert.equal(await loc('.clip.clips').count(), 2)
  await key('Meta+z')
  let item = loc('.clip.clips').nth(1)
  box = await item.boundingBox()
  await drag(box.x + box.width - 4, box.y + 20, box.x + box.width - 58, box.y + 20)
  const trimmed = await saved()
  assert(trimmed.clips[1].out < 3.9)
  await drag(box.x + 10, box.y + 15, box.x + 480, box.y + 15)
  assert.equal((await saved()).clips[2].id, trimmed.clips[1].id)
  log('Split, undo, redo, delete, trim and reorder')
  await key('Home')
  await click('Text')
  await click('Add text')
  const area = page.getByLabel('Title text')
  await area.fill('Browser test!')
  await loc('.logo').focus()
  await delay(400)
  const screen = await loc('.screen canvas').boundingBox()
  await drag(
    screen.x + screen.width * 0.5,
    screen.y + screen.height * 0.5,
    screen.x + screen.width * 0.61,
    screen.y + screen.height * 0.72,
  )
  const title = (await saved()).titles[0]
  assert.equal(title.text, 'Browser test!')
  assert(Math.abs(title.y - 0.72) < 0.025)
  await page.mouse.dblclick(screen.x + screen.width * 0.61, screen.y + screen.height * 0.72)
  await loc('.inlineText').fill('Immediate reload')
  await key('Enter')
  await page.reload()
  await page.waitForSelector('.clip.titles')
  assert.equal((await saved()).titles[0].text, 'Immediate reload')
  log('On-canvas title drag and autosave through an immediate reload')
  await loc('.clip.audio').click()
  await loc('.control input[aria-label="Volume"][type=text]').fill('38')
  await key('Enter')
  assert.equal((await saved()).audio[0].volume, 0.38)
  await click('Export')
  await click('Export MP4')
  const download = page.waitForEvent('download', { timeout: 30000 })
  await page.getByRole('link', { name: 'Download' }).first().click({ timeout: 30000 })
  const file = await download
  assert(statSync(await file.path()).size > 1000)
  log('Volume, export and download')
  await click('Close')
  await key('Home')
  await loc('nav button[title="Audio"]').click()
  await page.evaluate(() => {
    navigator.mediaDevices.getUserMedia = async () => {
      const ctx = new AudioContext()
      const node = ctx.createOscillator(),
        out = ctx.createMediaStreamDestination()
      node.connect(out)
      node.start()
      return out.stream
    }
  })
  await click('Record voiceover')
  await page.waitForSelector('.voiceStatus:has-text("Recording ·")')
  await delay(1400)
  await click('Stop and add recording')
  await page.waitForFunction(() => document.querySelectorAll('.clip.audio').length === 2)
  const voice = (await saved()).audio[1]
  assert(voice.out > 1 && voice.lane === 1)
  log('Microphone capture and separate overlapping narration lane')
  await loc('.clip.clips').nth(1).click()
  await loc('nav button[title="Transitions"]').click()
  await page.getByText('Cross dissolve', { exact: true }).click()
  await page.waitForSelector('.clip.overlays')
  assert.equal((await saved()).overlays.length, 1)
  log('Cross dissolve')
  await key('Meta+z')
  await saved()
  assert.deepEqual(errors, [])
} catch (e) {
  await page.screenshot({ path: '.test/browser-failure.png' })
  throw e
} finally {
  await browser.close()
  server.kill('SIGTERM')
  await once(server, 'exit')
  rmSync(dir, { recursive: true, force: true })
}
