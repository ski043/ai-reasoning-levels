import assert from 'node:assert/strict'
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { chromium } from 'playwright-core'
import { blank, duration, type Project } from '../src/shared/model'
import { TestServer, ffmpeg, fixtures, work } from './fixture'

fixtures()
const dir = join(work, 'ranges')
mkdirSync(dir, { recursive: true })
process.env.TMPDIR = dir
const server = await new TestServer().start()
const browser = await chromium.launch({ channel: 'chrome', headless: true })
const page = await browser.newPage({ viewport: { width: 1366, height: 816 } })
page.setDefaultTimeout(45000)
const errors: string[] = []
page.on('pageerror', e => errors.push(e.message))
const button = (name: string) => page.getByRole('button', { name, exact: true })
const key = (s: string) => page.keyboard.press(s)
const snap = (name: string) => page.screenshot({ path: join(dir, name + '.png'), animations: 'disabled' })
const save = async () => {
  await page.locator('.save-status').click()
  await key('Control+s')
  await page.waitForFunction(() => document.querySelector('.save-status')?.textContent === 'Saved')
  return server.call<Project>('projects/' + new URL(page.url()).searchParams.get('project'))
}
const go = async (time: number) => {
  const field = page.getByLabel('Go to time', { exact: true })
  await field.fill(String(time))
  await field.press('Enter')
  await page.locator('.save-status').click()
}
async function output(p: Project, colors: string, levels: string) {
  const job = await server.render(p.id)
  await server.wait(job.id)
  const path = server.output(job.id)
  const rgb = ffmpeg([
    '-i',
    path,
    '-an',
    '-vf',
    'crop=36:36:10:10,scale=2:2',
    '-pix_fmt',
    'rgb24',
    '-threads',
    '1',
    '-f',
    'rawvideo',
    'pipe:1',
  ])
  assert.equal(rgb.length, colors.length * 15 * 12)
  const channel: Record<string, number> = { r: 0, g: 1, b: 2 }
  for (let n = 0; n < rgb.length / 12; n++) {
    const k = channel[colors[Math.floor(n / 15)]]
    const pixel = rgb.subarray(12 * n, 12 * n + 3)
    for (let a = 0; a < 3; a++)
      assert.ok(a === k ? pixel[a] > 210 : pixel[a] < 35, 'frame ' + n + ' ' + pixel.toString('hex'))
  }
  const pcm = ffmpeg(['-i', path, '-vn', '-ac', '1', '-ar', '48000', '-f', 'f32le', 'pipe:1'])
  const samples = new Float32Array(pcm.buffer, pcm.byteOffset, pcm.length / 4)
  for (let i = 0; i < levels.length; i++) {
    const mid = samples.slice(i * 24000 + 3000, i * 24000 + 21000)
    const peak = mid.reduce((n, v) => Math.max(Math.abs(v), n), 0)
    assert.ok(levels[i] === '1' ? peak > 0.05 : peak < 0.004, 'half second ' + i + ' peak ' + peak)
  }
}
try {
  const [media, tone] = await Promise.all([server.media('colorcuts.mp4'), server.media('tone.wav')])
  const p = blank('Cut a take', 640, 360, 30)
  const common = { volume: 1, fadeIn: 0, fadeOut: 0, in: 0 }
  p.clips = [{ ...common, id: 'movie', groupId: 'take', mediaId: media.id, start: 0, out: 3 }]
  p.audio = [
    {
      ...common,
      id: 'speech',
      groupId: 'take',
      mediaId: tone.id,
      start: 0,
      out: 3,
      levels: [
        { at: 0, value: 1 },
        { at: 0.99, value: 1 },
        { at: 1, value: 0 },
        { at: 2, value: 0 },
        { at: 2.01, value: 1 },
        { at: 3, value: 1 },
      ],
    },
  ]
  p.titles = ['Start here', 'First mistake', 'The interview', 'Second mistake', 'Next section'].map(
    (text, i) => ({
      id: 'line-' + i,
      start: i * 0.5,
      end: i === 4 ? 3 : (i + 1) * 0.5,
      text,
      caption: true,
      x: 0.5,
      y: 0.8,
      size: 0.08,
      color: '#ffffff',
    }),
  )
  p.markers = [
    { id: 'keep', name: 'Chapter two', time: 2, chapter: true },
    { id: 'lose', name: 'Bad take', time: 1.85 },
  ]
  const doc = await server.call<Project>('projects', 'POST', p, 201)
  await page.goto(server.base + '/?project=' + doc.id)
  await button('Captions').click()
  await button('Cut video').click()
  await page.getByLabel('Find passages').fill('mistake')
  await button('Play passage').first().click()
  await button('Pause passage').waitFor()
  await page.waitForFunction(() => !document.querySelector('.passage .active'))
  await button('Select matches').click()
  assert.equal(await page.getByRole('checkbox', { checked: true }).count(), 2)
  await snap('transcript')
  await button('Cut 1 s').click()
  await button('Cancel').click()
  assert.equal((await save()).clips.length, 1)
  await button('Cut 1 s').click()
  await button('Cut from timeline').click()
  const done = await save()
  assert.equal(duration(done), 2)
  assert.deepEqual(
    done.titles.map(t => [t.text, t.start, t.end]),
    [
      ['Start here', 0, 0.5],
      ['The interview', 0.5, 1],
      ['Next section', 1, 2],
    ],
  )
  assert.deepEqual(
    done.clips.map(c => [c.start, c.in, c.out]),
    [
      [0, 0, 0.5],
      [0.5, 1, 1.5],
      [1, 2, 3],
    ],
  )
  assert.deepEqual(done.markers, [{ ...p.markers[0], time: 1 }])
  assert.equal(new Set(done.clips.map(c => c.groupId)).size, 3)
  assert.deepEqual(
    done.audio.map(c => c.groupId),
    done.clips.map(c => c.groupId),
  )
  await output(done, 'brgg', '1011')
  await key('Control+z')
  const undone = await save()
  assert.deepEqual(undone.titles, p.titles)
  assert.deepEqual(undone.clips, p.clips)
  assert.deepEqual(undone.audio, p.audio)
  await key('Control+Shift+z')
  assert.deepEqual((await save()).clips, done.clips)
  await key('Control+z')
  await go(1)
  await key('i')
  await go(2)
  await key('o')
  await button('More timeline tools').click()
  await page.getByRole('menuitem', { name: 'Lift marked range' }).click()
  const lifted = await save()
  assert.equal(duration(lifted), 3)
  assert.deepEqual(
    lifted.clips.map(c => [c.start, c.in, c.out]),
    [
      [0, 0, 1],
      [2, 2, 3],
    ],
  )
  await output(lifted, 'bb--gg', '110011')
  await key('Control+z')
  await go(1)
  await key('i')
  await go(2)
  await key('o')
  await key('Shift+x')
  const extracted = await save()
  assert.equal(duration(extracted), 2)
  assert.deepEqual(
    extracted.clips.map(c => [c.start, c.in, c.out]),
    [
      [0, 0, 1],
      [1, 2, 3],
    ],
  )
  await output(extracted, 'bbgg', '1111')
  await page.reload()
  await page.locator('.picture canvas').waitFor()
  assert.deepEqual((await save()).clips, extracted.clips)
  assert.deepEqual(errors, [])
  console.log(
    '✓ Passage playback, transcript search, cancel, multi-cut, linked tracks, markers, undo, redo, lift, extract, reload and exact picture and sound in three MP4s',
  )
} catch (e) {
  await snap('failure')
  throw e
} finally {
  await browser.close()
  await server.close()
}
