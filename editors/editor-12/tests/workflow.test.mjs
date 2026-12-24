import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { chromium } from 'playwright-core'

test(
  'source marks, overlay, drag import, captions, voice-over and competing editors',
  { timeout: 90000 },
  async (t) => {
    mkdirSync('.checks', { recursive: true })
    const dir = mkdtempSync(join(process.cwd(), '.checks', 'workflow-'))
    const server = spawn('./start.sh', [], {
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
    const [log] = await once(server.stdout, 'data')
    const url = log.toString().match(/http:\/\/localhost:\d+/)[0]
    browser = await chromium.launch({ channel: 'chrome', headless: true })
    const page = await browser.newPage({ viewport: { width: 1366, height: 830 } })
    const errors = []
    page.on('pageerror', (e) => errors.push(e.message))
    page.setDefaultTimeout(15000)
    await page.addInitScript(() => {
      // Inject a synthetic input device only. Recorder, encoding and upload are real.
      navigator.mediaDevices.getUserMedia = async () => {
        const ctx = new AudioContext()
        await ctx.resume()
        const osc = ctx.createOscillator(),
          dest = ctx.createMediaStreamDestination()
        osc.frequency.value = 322
        osc.connect(dest)
        osc.start()
        return dest.stream
      }
    })
    const button = (name) => page.getByRole('button', { name, exact: true })
    const saved = async () => {
      await page.locator('.save-status').click()
      await page.locator('.save-status', { hasText: 'Saved' }).waitFor()
      return (await fetch(url + '/api/projects/' + new URL(page.url()).searchParams.get('project'))).json()
    }
    try {
      await page.goto(url)
      await page.locator('.media-card', { hasText: 'Blue hour.mp4' }).click()
      const player = page.locator('.source-player video')
      await player.waitFor()
      await page.waitForFunction(() => document.querySelector('.source-player video').readyState >= 2)
      await player.evaluate((el) => {
        el.currentTime = 1
      })
      await page.keyboard.press('i')
      await player.evaluate((el) => {
        el.currentTime = 2.5
      })
      await page.keyboard.press('o')
      await button('Overlay').click()
      const edited = await saved()
      const overlay = edited.overlays[0]
      assert.equal(overlay.in, 1)
      assert.equal(overlay.out, 2.5)
      const handle = page.locator('.text-bounds b').last()
      const r = await handle.boundingBox()
      await page.mouse.move(r.x + 3, r.y + 3)
      await page.mouse.down()
      await page.mouse.move(r.x - 33, r.y - 12, { steps: 4 })
      await page.mouse.up()
      assert.ok((await saved()).overlays[0].scale < overlay.scale)
      await page.locator('.tl-clips .tl-lane').evaluate(async (el) => {
        const dt = new DataTransfer()
        const canvas = document.createElement('canvas')
        canvas.width = 85
        canvas.height = 40
        const g = canvas.getContext('2d')
        g.fillStyle = '#12ab45'
        g.fillRect(0, 0, 85, 40)
        const blob = await new Promise((r) => canvas.toBlob(r))
        dt.items.add(new File([blob], 'take-01.png', { type: 'image/png' }))
        dt.items.add(new File([blob], 'take-02.png', { type: 'image/png' }))
        const bound = el.getBoundingClientRect()
        for (const event of ['dragover', 'drop'])
          el.dispatchEvent(
            new DragEvent(event, {
              dataTransfer: dt,
              clientX: bound.x + 14,
              clientY: bound.y + 15,
              bubbles: true,
              cancelable: true
            })
          )
      })
      await page.locator('.tl-clips .tl-piece', { hasText: 'take-01.png' }).waitFor()
      const withImages = await saved()
      assert.equal(withImages.clips.length, 7)
      assert.equal(withImages.clips[0].start, 0)
      assert.equal(withImages.clips[1].start, 5)
      await page.keyboard.press('Control+z')
      assert.equal((await saved()).clips.length, 5)
      await page.locator('nav').getByText('Captions').click()
      await page
        .locator('input[aria-label="Import captions"]')
        .setInputFiles({
          name: 'track.srt',
          mimeType: 'text/plain',
          buffer: Buffer.from('1\n00:00:01,000 --> 00:00:02,000\nTesting the edit\n')
        })
      await page.getByLabel('Title text').waitFor()
      assert.equal((await saved()).titles.at(-1).text, 'Testing the edit')
      await page.locator('nav').getByText('Audio').click()
      await button('Record voice-over').click()
      await button('Start recording').click()
      await button('Stop').waitFor()
      await page.waitForTimeout(800)
      await button('Stop').click()
      await button('Add to timeline').click()
      await page.locator('.tl-piece', { hasText: 'Voiceover' }).waitFor()
      const recorded = await saved()
      assert.equal(recorded.audio.length, 2)
      assert.ok(recorded.audio[1].out > 0.3)
      assert.equal(recorded.audio[1].start, 1)

      // A competing client has changed the remote revision. Our draft must
      // survive reload without modifying that client's work.
      const update = await fetch(url + '/api/projects/' + recorded.id, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...recorded, name: 'Concurrent revision' })
      })
      assert.equal(update.status, 200)
      await page.keyboard.press('m')
      await button('Save copy').waitFor()
      await page.reload()
      await button('Save copy').click()
      await page.waitForURL((next) => next.searchParams.get('project') !== recorded.id)
      await page.locator('.project-name', { hasText: 'copy' }).waitFor()
      assert.equal((await saved()).markers.length, 1)
      const original = await fetch(url + '/api/projects/' + recorded.id).then((r) => r.json())
      assert.equal(original.name, 'Concurrent revision')
      assert.equal(original.markers, undefined)
      assert.deepEqual(errors, [])
    } catch (e) {
      console.log(errors)
      await page.screenshot({ path: '.checks/workflow-error.png' })
      throw e
    }
  }
)
