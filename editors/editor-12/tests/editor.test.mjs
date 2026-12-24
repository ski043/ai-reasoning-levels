// End-to-end Chromium test. All source media is generated locally.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawn, execFileSync } from 'node:child_process'
import { once } from 'node:events'
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { chromium } from 'playwright-core'

test(
  'edit imported sources, preview, save, reload and download a matching movie',
  { timeout: 120000 },
  async (t) => {
    mkdirSync('.checks', { recursive: true })
    const dir = mkdtempSync(join(process.cwd(), '.checks', 'editor-'))
    const file = (f) => join(dir, f)
    const server = spawn('./start.sh', [], {
      env: { ...process.env, PORT: '0', DATA_DIR: dir },
      stdio: ['ignore', 'pipe', 'inherit']
    })
    let browser
    t.after(async () => {
      await browser?.close()
      if (server.exitCode === null && server.signalCode === null) {
        const finished = once(server, 'exit')
        server.kill('SIGTERM')
        await finished
      }
      rmSync(dir, { recursive: true, force: true })
    })
    const [log] = await once(server.stdout, 'data')
    const url = log.toString().match(/http:\/\/localhost:\d+/)[0]
    const ff = (...args) => execFileSync('ffmpeg', ['-loglevel', 'error', ...args])
    ff(
      '-f',
      'lavfi',
      '-i',
      'color=red:s=320x180:r=25:d=2',
      '-f',
      'lavfi',
      '-i',
      'sine=440:d=2',
      '-pix_fmt',
      'yuv420p',
      '-c:v',
      'libx264',
      '-c:a',
      'aac',
      file('take.mp4')
    )
    ff('-f', 'lavfi', '-i', 'color=blue:s=320x180', '-frames:v', '1', file('sky.png'))
    ff('-f', 'lavfi', '-i', 'sine=860:d=3', file('melody.wav'))
    browser = await chromium.launch({
      channel: 'chrome',
      headless: true,
      args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream']
    })
    const page = await browser.newPage({ viewport: { width: 1440, height: 930 } })
    page.setDefaultTimeout(10000)
    const errors = []
    page.on('pageerror', (e) => errors.push(e.message))
    await page.addInitScript(() => {
      // Measure actual samples reaching the mixer's destination during playback.
      const connect = AudioNode.prototype.connect
      window.peak = 0
      AudioNode.prototype.connect = function (...args) {
        if (args[0] instanceof AudioDestinationNode) {
          const meter = this.context.createAnalyser()
          const buffer = new Float32Array(2048)
          connect.call(this, meter)
          setInterval(() => {
            meter.getFloatTimeDomainData(buffer)
            window.peak = Math.max(window.peak, ...buffer)
          }, 50)
        }
        return connect.apply(this, args)
      }
    })
    const button = (name) => page.getByRole('button', { name, exact: true })
    const label = (name) => page.getByLabel(name, { exact: true })
    const set = async (name, value) => {
      await label(name).fill(value)
      await label(name).press('Enter')
    }
    const save = async () => {
      await page.locator('.save-status').click()
      await page.locator('.save-status', { hasText: 'Saved' }).waitFor()
      return (await fetch(url + '/api/projects/' + new URL(page.url()).searchParams.get('project'))).json()
    }
    const pixel = () =>
      page
        .locator('.picture canvas')
        .evaluate((el) => [...el.getContext('2d').getImageData(50, 50, 1, 1).data])
    try {
      await page.goto(url)
      await page.locator('.project-name').click()
      await button('New project').click()
      await label('Project name').fill('Integration')
      await label('Width').fill('320')
      await label('Height').fill('180')
      await button('Create project').click()
      await page.locator('.project-name', { hasText: 'Integration' }).waitFor()
      await label('Import files').setInputFiles(['take.mp4', 'sky.png', 'melody.wav'].map(file))
      const asset = (name) => page.locator('.media-card', { hasText: name })
      for (const name of ['take.mp4', 'sky.png', 'melody.wav']) await asset(name).waitFor()
      await asset('take.mp4').dblclick()
      await page.waitForFunction(
        () =>
          document.querySelector('.picture canvas').getContext('2d').getImageData(50, 50, 1, 1).data[0] > 200
      )
      await page.locator('.tabs').getByText('Audio').click()
      await set('Volume', '65')
      await set('Fade in', '0.2')
      await page.locator('.play').click()
      await page.waitForFunction(() => window.peak > 0.005)
      await page.keyboard.press('Space')
      await asset('sky.png').dblclick()
      await page.waitForFunction(
        () =>
          document.querySelector('.picture canvas').getContext('2d').getImageData(50, 50, 1, 1).data[2] > 200
      )
      await page.locator('.section-title', { hasText: 'Source' }).click()
      await set('Image duration', '1.5')
      await button('Transitions').click()
      await button('Dissolve').click()
      await page.waitForTimeout(400)
      const blend = await pixel()
      assert.ok(blend[0] > 95 && blend[2] > 95, 'Canvas dissolve ' + blend)
      await button('Media').click()
      await page.keyboard.press('Home')
      await asset('melody.wav').dblclick()
      await set('Volume', '30')
      await page.keyboard.press('t')
      await label('Title text').fill('On camera')
      await page.locator('.picture canvas').dblclick()
      await page.locator('.inline-title').fill('First cut')
      await page.locator('.inline-title').press('Enter')
      const box = await page.locator('.picture canvas').boundingBox()
      await page.mouse.move(box.x + box.width * 0.5, box.y + box.height * 0.5)
      await page.mouse.down()
      await page.mouse.move(box.x + box.width * 0.5, box.y + box.height * 0.7, { steps: 5 })
      await page.mouse.up()
      await page.keyboard.press('Control+z')
      await page.keyboard.press('Control+Shift+z')
      const doc = await save()
      assert.equal(doc.clips.length, 2)
      assert.equal(doc.clips[0].volume, 0.65)
      assert.equal(doc.clips[0].fadeIn, 0.2)
      assert.equal(doc.clips[1].transition.type, 'dissolve')
      assert.equal(doc.clips[1].out, 1.5)
      assert.equal(doc.audio[0].volume, 0.3)
      assert.equal(doc.titles[0].text, 'First cut')
      assert.ok(Math.abs(doc.titles[0].y - 0.7) < 0.02)
      await page.reload()
      await page.locator('.tl-titles .tl-piece', { hasText: 'First cut' }).waitFor()
      await button('Export').click()
      await button('Export MP4').click()
      const download = page.waitForEvent('download', { timeout: 35000 })
      await page.locator('.job a', { hasText: 'Download' }).first().click({ timeout: 30000 })
      await (await download).saveAs(file('result.mp4'))
      const probe = JSON.parse(
        execFileSync('ffprobe', ['-v', 'error', '-show_streams', '-of', 'json', file('result.mp4')])
      )
      assert.equal(probe.streams[0].codec_name, 'h264')
      assert.equal(probe.streams[1].codec_name, 'aac')
      assert.equal(probe.streams[0].width, 320)
      const sample = ff(
        '-ss',
        '1.65',
        '-i',
        file('result.mp4'),
        '-frames:v',
        '1',
        '-f',
        'rawvideo',
        '-pix_fmt',
        'rgb24',
        'pipe:1'
      )
      for (const n of [0, 1, 2])
        assert.ok(Math.abs(sample[n] - blend[n]) < 20, 'Dissolve should match preview')
      await page.keyboard.press('Escape')
      // Reload inside the debounce window. The last operation must survive.
      await page.keyboard.press('m')
      await page.reload()
      await page.locator('.tl-marker').first().waitFor()
      assert.equal((await save()).markers.length, 1)
      assert.deepEqual(errors, [])
    } catch (e) {
      await page.screenshot({ path: '.checks/editor-error.png' })
      console.log(errors)
      throw e
    }
  }
)
