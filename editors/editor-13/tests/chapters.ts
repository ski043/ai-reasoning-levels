import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { chromium } from 'playwright-core'
import { type Project, type Job, blank } from '../src/shared/model'
import { TestServer, fixtures, work } from './fixture'
const output = join(work, 'chapters')
mkdirSync(output, { recursive: true })
process.env.TMPDIR = output
fixtures()
const s = await new TestServer().start()
const browser = await chromium.launch({ channel: 'chrome' })
const page = await browser.newPage({ viewport: { width: 1440, height: 880 }, acceptDownloads: true })
const errors: string[] = []
page.on('pageerror', err => errors.push(String(err)))
const button = (name: string) => page.getByRole('button', { name, exact: true })
type Meta = {
  chapters: { start_time: string; end_time: string; tags: { title: string } }[]
  streams: { codec_name: string; nb_frames: string }[]
}
const inspect = (j: Job): Meta =>
  JSON.parse(
    execFileSync('ffprobe', [
      '-v',
      'error',
      '-show_chapters',
      '-show_streams',
      '-of',
      'json',
      s.output(j.id),
    ]).toString(),
  )
try {
  const photo = await s.media('green.png')
  const p = blank('Chapter test', 320, 180, 24)
  p.clips = [{ id: 'a', mediaId: photo.id, in: 0, out: 32, start: 0, volume: 1, fadeIn: 0, fadeOut: 0 }]
  p.markers = [
    { id: 'next', time: 20.25, name: 'Café #2 = 50%; 東京' },
    { id: 'note', time: 6, name: 'Cut here' },
    { id: 'first', time: 10.5, name: 'Chapter 1' },
  ]
  const saved = await s.call<Project>('projects', 'POST', p, 201)
  await page.goto(s.base + '/?project=' + saved.id)
  await button('More timeline tools').click()
  await page.getByText('Manage chapters', { exact: true }).click()
  await button('Use all markers').click()
  await page.getByRole('switch', { name: 'Include marker 1' }).click()
  await page.getByLabel('Marker 2 name').fill('The climb')
  await page.getByLabel('Marker 2 time').fill('10')
  await page.getByLabel('Marker 2 time').press('Enter')
  const expected = '00:00 Introduction\n00:10 The climb\n00:20 Café #2 = 50%; 東京'
  assert.equal(await page.getByLabel('Chapter timestamps').inputValue(), expected)
  await page.screenshot({ path: join(output, 'markers.png'), animations: 'disabled' })
  const download = page.waitForEvent('download')
  await button('Save text').click()
  assert.equal(readFileSync(await (await download).path(), 'utf8').trim(), expected)
  await button('Done').click()
  await page.keyboard.press('Control+s')
  await page.waitForFunction(() => document.querySelector('.save-status')?.textContent === 'Saved')
  const full = await s.render(saved.id)
  const sub = await s.call<Job>('projects/' + saved.id + '/exports?from=13&to=27', 'POST', undefined, 202)
  await Promise.all([s.wait(full.id), s.wait(sub.id)])
  const a = inspect(full),
    b = inspect(sub)
  console.log(
    'Chapters from FFprobe',
    a.chapters.map(c => [c.start_time, c.end_time, c.tags.title]),
  )
  assert.deepEqual(
    a.chapters.map(c => c.tags.title),
    ['Introduction', 'The climb', 'Café #2 = 50%; 東京'],
  )
  assert.deepEqual(
    a.chapters.map(c => Number(c.start_time)),
    [0, 10, 20.25],
  )
  assert.deepEqual(
    b.chapters.map(c => c.tags.title),
    ['The climb', 'Café #2 = 50%; 東京'],
  )
  assert.deepEqual(
    b.chapters.map(c => Number(c.start_time)),
    [0, 7.25],
  )
  assert.equal(Number(b.chapters.at(-1)?.end_time), 14)
  for (const [m, frames] of [
    [a, 768],
    [b, 336],
  ] as const) {
    assert.equal(m.streams[0].codec_name, 'h264')
    assert.equal(Number(m.streams[0].nb_frames), frames)
    assert.equal(m.streams[1].codec_name, 'aac')
  }
  await page.keyboard.press('Shift+c')
  await page.getByRole('button', { name: /At 00:/ }).click()
  await page.getByLabel('Marker 1 name').fill('Start')
  assert.ok((await page.getByLabel('Chapter timestamps').inputValue()).startsWith('00:00 Start'))
  await button('Done').click()
  assert.deepEqual(errors, [])
  assert.ok(!s.logs.includes('Rendering with the compositor instead'), s.logs)
  console.log(
    '✓ Chapter editor, timestamp text download, UTF-8 chapter names, native and composited range exports',
  )
} finally {
  await browser.close()
  await s.close()
}
