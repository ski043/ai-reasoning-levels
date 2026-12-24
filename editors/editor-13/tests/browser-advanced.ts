import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { chromium, type Locator, type Page } from 'playwright-core'
import { blank, endOf, type Clip, type Media, type Project } from '../src/shared/model'
import { ffmpeg, fixtures, TestServer, toFile, work } from './fixture'

const output = join(work, 'advanced')
mkdirSync(output, { recursive: true })
process.env.TMPDIR = output
fixtures()
function speechFile() {
  if (existsSync(toFile('narration.wav'))) return
  execFileSync('say', [
    '-o',
    toFile('line.aiff'),
    'Hello there. This is a new video about the beautiful mountains in the Alps. Thank you for watching our story.',
  ])
  ffmpeg(
    ['-i', toFile('line.aiff'), '-ar', '16000', '-ac', '1', '-af', 'adelay=750:all=1,apad=pad_dur=0.5'],
    { file: toFile('narration.wav') },
  )
}
speechFile()
const s = await new TestServer().start()
const browser = await chromium.launch({
  channel: 'chrome',
  headless: true,
  args: ['--disable-background-timer-throttling'],
})
const context = await browser.newContext({ viewport: { width: 1400, height: 860 }, acceptDownloads: true })
context.setDefaultTimeout(25000)
const errors: string[] = []
context.on('page', p => {
  p.on('pageerror', e => {
    errors.push(e.message)
    console.error(e)
  })
  p.on('response', r => {
    if (r.status() >= 400) console.log('Response', r.status(), r.url())
  })
})
const page = await context.newPage()
const snap = async (name: string) =>
  page.screenshot({ path: join(output, name + '.png'), animations: 'disabled' })
const button = (name: string, p = page) => p.getByRole('button', { name, exact: true })
const tile = (name: string, p = page) => button(name + ' on timeline', p)
const id = (p = page) => new URL(p.url()).searchParams.get('project')!
const open = async (p: Page, project: string) => {
  await p.goto(s.base + '/?project=' + project)
  await p.locator('.picture canvas').waitFor()
}
const save = async (p = page) => {
  await p.locator('.save-status').click()
  await p.waitForFunction(() => document.querySelector('.save-status')?.textContent === 'Saved')
}
const project = (p = page) => s.call<Project>('projects/' + id(p))
const clip = (m: Media, params: Partial<Clip> = {}): Clip => ({
  id: crypto.randomUUID(),
  start: 0,
  in: 0,
  out: m.duration ?? 4,
  mediaId: m.id,
  volume: 1,
  fadeIn: 0,
  fadeOut: 0,
  ...params,
})
const go = async (value: string) => {
  const time = page.getByLabel('Go to time', { exact: true })
  await time.fill(value)
  await time.press('Enter')
}
async function drag(locator: Locator, x: number, y: number) {
  const b = (await locator.boundingBox())!
  const start = b.x + b.width / 2,
    top = b.y + b.height / 2
  await page.mouse.move(start, top)
  await page.mouse.down()
  await page.mouse.move(start + x, top + y, { steps: 8 })
  await page.mouse.up()
}
async function rename(p: Page, name: string) {
  await p.locator('.project-name').click()
  const field = p.locator('header').getByLabel('Project name', { exact: true })
  await field.fill(name)
  await field.press('Enter')
}
try {
  const [pauses, narration, music, chart] = await Promise.all(
    ['pauses.wav', 'narration.wav', 'tone.wav', 'chart.mp4'].map(n => s.media(n)),
  )
  const p = blank('Audio tools', 640, 360, 30)
  p.audio = [
    clip(pauses),
    clip(music, { track: 'music' }),
    clip(narration, { track: 'voice', start: 1, in: 0.75, out: narration.duration! - 0.5, speed: 1.5 }),
  ]
  p.tracks = [
    { id: 'audio', name: 'Phrases', group: 'audio' },
    { id: 'music', name: 'Music', group: 'audio' },
    { id: 'voice', name: 'Narrator', group: 'audio' },
  ]
  const a = await s.call<Project>('projects', 'POST', p, 201)
  await open(page, a.id)
  await tile('pauses.wav').click()
  await button('Remove silence').click()
  await button('Apply cuts').waitFor()
  await snap('silence')
  await button('Apply cuts').click()
  await save()
  const trimmed = (await project()).audio.filter(c => c.mediaId === pauses.id)
  assert.equal(trimmed.length, 2)
  assert.ok(endOf(trimmed[1]) < 3.65 && endOf(trimmed[1]) > 3.1)
  assert.equal(trimmed[1].start, endOf(trimmed[0]))
  await page.keyboard.press('Control+z')
  await save()
  assert.equal((await project()).audio.length, 3)

  await tile('tone.wav').click()
  await button('Duck under another track').click()
  await page.getByLabel('Listen to track').selectOption('audio')
  await button('Apply ducking').click()
  await page.locator('.level-dot').first().waitFor()
  await save()
  const ducked = (await project()).audio[1]
  assert.ok(ducked.levels!.length >= 5)
  assert.ok(ducked.levels!.some(k => k.value === 0.23))
  await snap('ducking')
  await drag(button('Volume point 2'), 16, -10)
  await save()
  const edited = (await project()).audio[1]
  assert.ok(edited.levels![1].value > 0.23)
  const handle = tile('tone.wav').getByLabel('Drag fade in')
  await tile('tone.wav').hover()
  await drag(handle, 65, 0)
  await save()
  assert.ok((await project()).audio[1].fadeIn > 0.15)
  console.log('✓ Silence edits, single-step undo, ducking, timeline level points and fade handles')

  await tile('narration.wav').click()
  await button('Captions').click()
  await button('Auto captions').click()
  await page.getByLabel('Language').selectOption('en')
  await button('Generate captions').click()
  await page.getByLabel('Caption', { exact: true }).first().waitFor({ timeout: 120000 })
  await save()
  const sub = (await project()).titles
  assert.ok(sub.length >= 2)
  const line = sub
    .map(t => t.text)
    .join(' ')
    .replace(/\n/g, ' ')
  assert.match(line, /video/i)
  assert.match(line, /mountains/i)
  assert.ok(sub[0].start >= 1 && sub[0].start < 1.5)
  assert.ok(sub.at(-1)!.end <= endOf(p.audio[2]) + 0.001)
  await snap('captions')
  const time = page.getByLabel('Caption end', { exact: true }).first()
  await time.fill('00:02:03')
  await time.press('Enter')
  await save()
  assert.ok(Math.abs((await project()).titles[0].end - 2.1) < 0.0001)
  const job = await s.render(id())
  await s.wait(job.id)
  const frame = ffmpeg([
    '-ss',
    '1.8',
    '-i',
    s.output(job.id),
    '-frames:v',
    '1',
    '-pix_fmt',
    'gray',
    '-f',
    'rawvideo',
    '-threads',
    '1',
    'pipe:1',
  ])
  assert.ok(frame.some(v => v > 192))
  console.log('✓ Offline speech from a trimmed 1.5× clip, caption timing, editing and export', line)

  const other = await context.newPage()
  // Hold the first save in flight. A second tab should read the server version.
  let resume!: () => void
  const gate = new Promise<void>(r => (resume = r))
  await page.route('**/api/projects/' + a.id, async route => {
    if (route.request().method() === 'PUT') await gate
    await route.continue()
  })
  await rename(page, 'First tab')
  await open(other, a.id)
  assert.equal(await other.locator('.project-name').innerText(), 'Audio tools')
  await rename(other, 'Second tab')
  await save(other)
  assert.equal((await project(other)).name, 'Second tab')
  resume()
  await page.waitForFunction(original => !location.href.includes(original), a.id)
  await save()
  assert.equal((await project()).name, 'First tab (recovered)')
  const copyId = id()
  await page.keyboard.press('Control+z')
  await save()
  assert.equal(id(), copyId)
  assert.equal((await project(other)).name, 'Second tab')
  await other.close()
  console.log('✓ Independent tab journals, version conflict recovery and undo on the recovered copy')

  const cuts = blank('Fast seek', 640, 360, 30)
  cuts.clips = [clip(chart)]
  const test = await s.call<Project>('projects', 'POST', cuts, 201)
  await open(page, test.id)
  for (const n of [2.7, 0.85, 3.4, 1.2, 2.1, 1.4]) await go(String(n))
  await page.waitForTimeout(500)
  await snap('rapid-seek')
  const frame1 = await page.locator('.picture canvas').evaluate((el: HTMLCanvasElement) => el.toDataURL())
  await go('2.4')
  await page.waitForTimeout(400)
  await go('1.4')
  await page.waitForTimeout(450)
  const frame2 = await page.locator('.picture canvas').evaluate((el: HTMLCanvasElement) => el.toDataURL())
  assert.equal(
    frame1 === frame2,
    true,
    'Returning to a frame after rapid scrubbing must show the same picture',
  )
  assert.equal(errors.length, 0)
  console.log('✓ Repeated rapid seeks resolve to a stable frame')
} catch (e) {
  await snap('failure')
  console.error(s.logs.slice(-700))
  throw e
} finally {
  await browser.close()
  await s.close()
}
