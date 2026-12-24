import { chromium } from 'playwright-core'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { spawn, execFileSync } from 'node:child_process'
import { once } from 'node:events'
test('edit the example, import, trim, split, reorder, mix, reload, render and download', async (t) => {
  const dir = fs.mkdtempSync('.test-chrome-')
  const server = spawn('./start.sh', {
    env: { ...process.env, PORT: '0', DATA_DIR: dir },
    stdio: ['ignore', 'pipe', 'inherit'],
  })
  const base = (await once(server.stdout, 'data'))[0].toString().trim().split(' ').at(-1)
  const browser = await chromium.launch({ channel: 'chrome', headless: true })
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, acceptDownloads: true })
  t.after(async () => {
    if (!t.passed) await page.screenshot({ path: '.test-error.png' }).catch(() => {})
    await browser.close()
    server.kill('SIGTERM')
    await once(server, 'close')
    fs.rmSync(dir, { recursive: true, force: true })
  })
  const errors = []
  page.setDefaultTimeout(6500)
  page.on('pageerror', (e) => {
    errors.push(e.message)
    console.error(e)
  })
  page.on('console', (m) => {
    if (['error', 'warning'].includes(m.type())) console.log(m.text())
  })
  const button = (name) => page.getByRole('button', { name, exact: true })
  const click = (s) => button(s).click()
  const key = (k) => page.keyboard.press(k)
  const el = (s) => page.locator(s)
  const wait = (ms) => page.waitForTimeout(ms)
  const project = async () => {
    await wait(550)
    return (await fetch(base + '/api/projects/' + new URL(page.url()).searchParams.get('project'))).json()
  }
  async function move(sel, x, y) {
    const b = await el(sel).boundingBox(),
      cx = b.x + b.width / 2,
      cy = b.y + b.height / 2
    await page.mouse.move(cx, cy)
    await page.mouse.down()
    await page.mouse.move(cx + x, cy + y, { steps: 8 })
    await page.mouse.up()
  }
  await page.goto(base)
  await el('.text-hit').waitFor()
  assert.equal(await el('.timecode b').textContent(), '00:00:00:00')
  await click('Play')
  await wait(600)
  const playback = await page.evaluate(() =>
    [...document.querySelectorAll('.picture video,.picture audio')].map((v) => [v.currentTime, v.paused]),
  )
  console.log('playing', playback)
  assert.ok(playback.every(([t, p]) => t > 0.2 && !p))
  await key('Space')
  await move('.text-hit', 20, 40)
  await el('.text-hit').dblclick()
  await el('.direct').fill('TOKYO')
  await key('Enter')
  let p = await project()
  assert.equal(p.titles[0].text, 'TOKYO')
  assert.ok(p.titles[0].y > 0.5)
  await move('[data-id="scene0"]', 260, 0)
  p = await project()
  assert.equal(p.clips[0].id, 'scene1')
  await key('Control+z')
  await move('[data-id="scene0"] .right', -42, 0)
  p = await project()
  assert.ok(p.clips[0].out < 4.5)
  await el('[data-id="scene0"]').click()
  await key('s')
  assert.equal(await el('.clip.clips').count(), 6)
  await key('Backspace')
  assert.equal(await el('.clip.clips').count(), 5)
  await key('Control+z')
  await key('Control+Shift+z')
  assert.equal(await el('.clip.clips').count(), 5)
  await el('[data-id="scene2"]').click()
  await click('Add position keyframe')
  await key('Shift+ArrowRight')
  await move('.video-hit:visible', -24, 0)
  p = await project()
  assert.equal(p.clips.find((c) => c.id === 'scene2').motion.length, 2)
  await click('Transitions')
  await click('Cross dissolve at next cut')
  p = await project()
  assert.equal(p.overlays.length, 1)
  await click('New project')
  await page.getByLabel('Project name').fill('New cut')
  await page.getByLabel('Width', { exact: true }).fill('640')
  await page.getByLabel('Height', { exact: true }).fill('360')
  await click('Create project')
  await el('.dialog').waitFor({ state: 'hidden' })
  execFileSync('ffmpeg', [
    '-loglevel',
    'error',
    '-f',
    'lavfi',
    '-i',
    'testsrc2=s=320x180:r=25:d=2',
    '-f',
    'lavfi',
    '-i',
    'sine=frequency=450:duration=2',
    '-c:v',
    'libx264',
    '-c:a',
    'aac',
    dir + '/video.mp4',
  ])
  await el('.library input[type=file]').setInputFiles(dir + '/video.mp4')
  await el('.asset').first().hover()
  await page.getByText('video.mp4', { exact: true }).waitFor()
  await el('.asset').first().hover()
  await click('Add video.mp4 to timeline')
  await el('.tabs').getByText('Audio').click()
  await click('Detach audio')
  assert.equal(await el('.clip.audio').count(), 1)
  await el('input[aria-label="Volume value"]').fill('42')
  await key('Enter')
  await click('Text')
  await click('Add text')
  await el('.text-input').fill('Main title')
  await page.reload()
  await el('.clip.titles').waitFor()
  p = await project()
  assert.equal(p.audio[0].volume, 0.42)
  assert.equal(p.titles[0].text, 'Main title')
  assert.equal(p.width, 640)
  await click('Export')
  await click('Export MP4')
  await page.getByText('Download', { exact: true }).first().waitFor({ timeout: 20000 })
  const promise = page.waitForEvent('download')
  await page.getByText('Download', { exact: true }).first().click()
  const dl = await promise
  assert.equal(dl.suggestedFilename(), 'New cut.mp4')
  await dl.saveAs(dir + '/final.mp4')
  assert.ok(fs.statSync(dir + '/final.mp4').size > 10000)
  await el('.dialog footer').getByText('Close').click()
  await click('Captions')
  await el('.library input[type=file]').setInputFiles({
    name: 'test.srt',
    mimeType: 'text/plain',
    buffer: Buffer.from(
      '1\n00:00:00,100 --> 00:00:01,300\nCaption one\n\n2\n00:00:01,400 --> 00:00:01,990\nCaption two',
    ),
  })
  await el('.cue').first().waitFor()
  p = await project()
  assert.equal(p.titles.length, 3)
  await click('Media')
  await el('.asset')
    .first()
    .dragTo(el('.track.clips .lane'), { targetPosition: { x: 700, y: 25 } })
  p = await project()
  assert.equal(p.clips.length, 2)
  await el('nav').getByText('Audio').click()
  // Supply a synthetic microphone, never capture the host's real audio.
  await page.evaluate(() => {
    navigator.mediaDevices.getUserMedia = async () => {
      const context = new AudioContext(),
        osc = context.createOscillator()
      const destination = context.createMediaStreamDestination()
      osc.connect(destination)
      osc.start()
      return destination.stream
    }
  })
  await click('Record voiceover')
  await wait(1050)
  await page.getByText('Stop recording', { exact: false }).click()
  await el('.clip.audio').nth(1).waitFor()
  p = await project()
  assert.equal(p.audio.length, 2)
  const originalId = p.id
  const changed = await fetch(base + '/api/projects/' + originalId, {
    method: 'PUT',
    body: JSON.stringify({ ...p, name: 'From another tab' }),
  })
  assert.equal(changed.status, 200)
  await key('t')
  await page.waitForURL((url) => url.searchParams.get('project') !== originalId)
  const recovered = await project()
  assert.equal(recovered.titles.length, 4)
  assert.equal(
    (await (await fetch(base + '/api/projects/' + originalId)).json()).name,
    'From another tab',
  )
  assert.deepEqual(errors, [])
})
