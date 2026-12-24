// Run after ./setup.sh. Uses the installed browser, a free port and a disposable
// data directory. Check the saved project after each gesture, including undo.
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'
import { chromium } from 'playwright-core'

test('timeline gestures, markers, snapping and persisted edits', { timeout: 90000 }, async (t) => {
  mkdirSync('.checks', { recursive: true })
  const dir = mkdtempSync(join(process.cwd(), '.checks', 'timeline-test-'))
  const server = spawn(process.execPath, ['server/index.mjs'], {
    env: { ...process.env, PORT: '0', DATA_DIR: dir },
    stdio: ['ignore', 'pipe', 'inherit']
  })
  let browser
  t.after(async () => {
    await browser?.close()
    if (server.exitCode === null && server.signalCode === null) {
      const exit = once(server, 'exit')
      server.kill('SIGTERM')
      await exit
    }
    rmSync(dir, { recursive: true, force: true })
  })
  const [log] = await Promise.race([
    once(server.stdout, 'data'),
    once(server, 'exit').then(() => {
      throw Error('Server did not start')
    })
  ])
  const url = log.toString().match(/http:\/\/localhost:\d+/)[0]
  browser = await chromium.launch({ channel: 'chrome', headless: true })
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.goto(url)
  await page.waitForFunction(() =>
    ['clips', 'audio'].every((track) => {
      const canvas = document.querySelector('.tl-' + track + ' canvas')
      return (
        canvas &&
        canvas
          .getContext('2d')
          .getImageData(0, 0, canvas.width, canvas.height)
          .data.some((n) => n > 0)
      )
    })
  )
  const projectUrl = url + '/api/projects/' + new URL(page.url()).searchParams.get('project')
  const saved = async () => {
    await page.keyboard.press('Control+s')
    await page.locator('.save-status', { hasText: 'Saved' }).waitFor()
    return (await fetch(projectUrl)).json()
  }
  const box = (selector) => page.locator(selector).first().boundingBox()
  const first = '.tl-clips .tl-piece'
  const before = await saved()
  const sample = before.clips[0]
  const px = ((await box(first)).width + 1) / (sample.out - sample.in)
  const drag = async (selector, seconds, shift = false) => {
    const { x, y, width, height } = await box(selector)
    if (shift) await page.keyboard.down('Shift')
    await page.mouse.move(x + width / 2, y + height / 2)
    await page.mouse.down()
    await page.mouse.move(x + width / 2 + px * seconds, y + height / 2, { steps: 10 })
    await page.mouse.up()
    if (shift) await page.keyboard.up('Shift')
    return saved()
  }
  const close = (a, b) => assert.ok(Math.abs(a - b) < 0.06, `${a} should be within two frames of ${b}`)

  const moved = await drag(first, before.clips[1].start)
  assert.equal(moved.clips[1].id, sample.id)
  assert.equal(moved.clips[0].id, before.clips[1].id)
  await page.keyboard.press('Control+z')
  assert.deepEqual((await saved()).clips, before.clips)

  const slipped = await drag(first, -0.5, true)
  close(slipped.clips[0].in, 0.5)
  close(slipped.clips[0].out, sample.out + 0.5)
  const trimmed = await drag('.tl-clips .tl-right', -1, true)
  close(trimmed.clips[1].start, before.clips[1].start - 1)
  close(trimmed.clips.at(-1).start, before.clips.at(-1).start - 1)
  const fade = await drag('.tl-clips .tl-fade-knob', 1)
  close(fade.clips[0].fadeIn, 1)

  await page.keyboard.press('b')
  await page.locator(first).first().click()
  assert.equal((await saved()).clips.length, before.clips.length + 1)
  await page.keyboard.press('v')
  await page.keyboard.press('m')
  const marked = await saved()
  const mark = marked.markers.at(-1)
  const snapped = await drag('.tl-marker', trimmed.clips[1].start - mark.time + 0.05)
  assert.equal(snapped.markers.at(-1).time, trimmed.clips[1].start)
  await page.locator('.tl-marker').last().click({ button: 'right' })
  await page.locator('.tl-menu input').fill('Cut selected')
  await page.getByText('Save label', { exact: true }).click()
  await saved()
  await page.reload()
  await page.locator('.tl-marker[title^="Cut selected"]').waitFor()
  assert.equal(await page.locator(first).count(), before.clips.length + 1)
  assert.deepEqual(errors, [])
})
