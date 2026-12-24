import assert from 'node:assert/strict'
import { mkdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { chromium, type Locator } from 'playwright-core'
import { blank, duration, endOf, type Clip, type Media, type Project } from '../src/shared/model'
import { fixtures, probe, TestServer, toFile, work } from './fixture'

const output = join(work, 'timeline')
mkdirSync(output, { recursive: true })
process.env.TMPDIR = output
fixtures()
const s = await new TestServer().start()
const browser = await chromium.launch({
  channel: 'chrome',
  headless: true,
  args: ['--disable-background-timer-throttling'],
})
const page = await browser.newPage({ viewport: { width: 1366, height: 768 }, acceptDownloads: true })
page.setDefaultTimeout(25000)
const errors: string[] = []
page.on('pageerror', e => {
  errors.push(e.message)
  console.error(e)
})
page.on('response', r => {
  if (r.status() >= 400) console.log('Response', r.status(), r.url())
})
const button = (name: string) => page.getByRole('button', { name, exact: true })
const tile = (name: string) => button(name + ' on timeline')
const snap = async (name: string) =>
  page.screenshot({ path: join(output, name + '.png'), animations: 'disabled' })
const key = (k: string) => page.keyboard.press(k)
const save = async () => {
  await page.locator('.save-status').click()
  await page.waitForFunction(() => document.querySelector('.save-status')?.textContent === 'Saved')
  return s.call<Project>('projects/' + new URL(page.url()).searchParams.get('project'))
}
const clip = (m: Media, start: number, from: number, to: number): Clip => ({
  id: crypto.randomUUID(),
  start,
  in: from,
  out: to,
  mediaId: m.id,
  volume: 1,
  fadeIn: 0,
  fadeOut: 0,
})
const go = async (value: string) => {
  const time = page.getByLabel('Go to time', { exact: true })
  await time.fill(value)
  await time.press('Enter')
}
async function drag(locator: Locator, x: number, y = 0) {
  const b = (await locator.boundingBox())!
  const start = b.x + b.width / 2,
    top = b.y + b.height / 2
  await page.mouse.move(start, top)
  await page.mouse.down()
  await page.mouse.move(start + x, top + y, { steps: 10 })
  await page.mouse.up()
}
async function externalDrop(target: Locator, name: string, x: number) {
  const bytes = readFileSync(toFile('green.png')).toString('base64')
  const data = await page.evaluateHandle(
    ([file, content]) => {
      const dt = new DataTransfer()
      const raw = Uint8Array.from(atob(content), c => c.charCodeAt(0))
      dt.items.add(new File([raw], file, { type: 'image/png' }))
      return dt
    },
    [name, bytes],
  )
  const b = (await target.boundingBox())!
  for (const type of ['dragover', 'drop'])
    await target.dispatchEvent(type, { clientX: b.x + x, clientY: b.y + b.height / 2, dataTransfer: data })
  await data.dispose()
}
try {
  const [chart, red, still, audio] = await Promise.all(
    ['chart.mp4', 'red.mp4', 'rainbow.jpg', 'tone.wav'].map(n => s.media(n)),
  )
  const p = blank('Fine cuts', 640, 360, 30)
  p.clips = [clip(chart, 0, 0.25, 2.25), clip(red, 2, 0.5, 2.5), clip(still, 4, 0, 2)]
  p.clips[0].contrast = 1.2
  p.clips[0].scale = 0.89
  p.audio = [clip(audio, 2, 0, 3)]
  const original = await s.call<Project>('projects', 'POST', p, 201)
  await page.goto(s.base + '/?project=' + original.id)
  const first = tile('chart.mp4'),
    second = tile('red.mp4')
  await first.waitFor()
  await button('Audio mixer').click()
  await button('Solo Video').click()
  await button('Mute preview').click()
  await button('Play').click()
  await page.waitForFunction(
    () => document.querySelector('.main-mix .stereo small')?.textContent !== '−∞',
    null,
    { timeout: 12000 },
  )
  await snap('mixer')
  await button('Pause').click()
  assert.equal((await save()).tracks?.find(t => t.id === 'clips')?.solo, true)
  await button('Unmute preview').click()
  await button('Clear solos').click()
  await button('Close mixer').click()
  assert.ok(!(await save()).tracks?.some(t => t.solo))
  await key('Home')
  console.log('✓ Stereo meters, solo and monitor mute')
  await key('y')
  await drag(first, -67)
  const slip = await save()
  assert.ok(slip.clips[0].in > 0.5 && slip.clips[0].out > 2.5)
  assert.equal(endOf(slip.clips[0]), 2)
  await key('u')
  await drag(first.locator('.trim-r'), 64)
  const roll = await save()
  assert.equal(duration(roll), duration(original))
  assert.ok(roll.clips[1].start > 2.25)
  assert.ok(roll.clips[1].in > 0.75)
  assert.ok(Math.abs(endOf(roll.clips[0]) - roll.clips[1].start) < 0.00001)
  assert.equal(endOf(roll.clips[1]), 4)
  await key('Control+z')
  assert.deepEqual((await save()).clips, slip.clips)
  await key('v')
  await key('r')
  await drag(second.locator('.trim-l'), 58)
  const ripple = await save()
  assert.ok(ripple.clips[1].in > 0.7)
  assert.equal(ripple.clips[1].start, 2)
  assert.equal(ripple.clips[2].start, endOf(ripple.clips[1]))
  assert.ok(duration(ripple) < 5.8)
  await key('r')
  await key('Control+z')
  await key('Control+z')
  assert.deepEqual((await save()).clips, original.clips)
  console.log('✓ Slip, roll, ripple trim, contiguous boundaries and undo')
  await button('Lock Video').click()
  await drag(first, 250)
  await key('Backspace')
  assert.deepEqual((await save()).clips, original.clips)
  await button('Unlock Video').click()
  await key('Escape')
  const a = (await page.locator('[data-track=titles] .lane').boundingBox())!
  const b = (await second.boundingBox())!
  await page.keyboard.down('Shift')
  await page.mouse.move(a.x + 10, a.y + 14)
  await page.mouse.down()
  await page.mouse.move(b.x + 20, b.y + b.height / 2, { steps: 8 })
  await page.mouse.up()
  await page.keyboard.up('Shift')
  assert.equal(await page.locator('.tile.selected').count(), 2)
  await key('Escape')
  await go('1')
  await key('i')
  await go('2.5')
  await key('o')
  await key('m')
  assert.equal((await save()).markers?.length, 1)
  await key('Control+e')
  await page.getByLabel('Export range').selectOption('marked')
  await snap('export-range')
  await button('Export MP4').click()
  const link = page.getByRole('link', { name: 'Download', exact: true })
  await link.waitFor({ timeout: 120000 })
  const href = await link.getAttribute('href')
  const path = s.output(href!.split('/').at(-2)!)
  assert.equal(probe(path).streams[0].nb_frames, '45')
  await button('Play export').click()
  await page.waitForFunction(
    () => (document.querySelector('.job-video') as HTMLVideoElement)?.currentTime > 0.1,
  )
  await button('Back to editor').click()
  console.log('✓ Locked track, marquee selection, marker, in/out export and export playback')
  await externalDrop(page.locator('.media-scroll'), 'from desktop.png', 52)
  await button('from desktop.png').waitFor()
  assert.equal((await save()).clips.length, 3)
  await externalDrop(page.locator('[data-track=clips] .lane'), 'on timeline.png', 1100)
  await tile('on timeline.png').waitFor()
  assert.equal((await save()).clips.length, 4)
  await snap('desktop-drop')
  console.log('✓ External file drops into library and timeline')
  await first.click()
  await key('Control+c')
  await second.click()
  await key('Control+Shift+v')
  const attributes = (await save()).clips[1]
  assert.equal(attributes.mediaId, red.id)
  assert.equal(attributes.contrast, 1.2)
  assert.equal(attributes.scale, 0.89)
  assert.equal(attributes.in, 0.5)
  await key('Control+z')
  await first.click()
  await button('red.mp4').hover()
  await button('More options for red.mp4').click()
  await page.getByRole('menuitem', { name: 'Replace selected clip' }).click()
  const replace = (await save()).clips[0]
  assert.equal(replace.mediaId, red.id)
  assert.equal(replace.in, 0)
  assert.equal(replace.out, 2)
  assert.equal(replace.scale, 0.89)
  await key('Control+z')
  assert.equal((await save()).clips[0].mediaId, chart.id)
  console.log('✓ Pasted clip attributes, source replacement, timing and edit recovery')
  const [keyed, blue] = await Promise.all([s.media('greenscreen.mp4'), s.media('blue.mp4')])
  const q = blank('Compositing', 640, 360, 30)
  q.clips = [{ ...clip(blue, 0, 0, 2), fit: 'cover' }]
  q.overlays = [clip(keyed, 0, 0, 2)]
  const test = await s.call<Project>('projects', 'POST', q, 201)
  await page.goto(s.base + '/?project=' + test.id)
  await tile('greenscreen.mp4').click()
  const canvas = page.locator('.picture canvas')
  const pixel = async (x: number) =>
    canvas.evaluate(
      (el: HTMLCanvasElement, x) => Array.from(el.getContext('2d')!.getImageData(x, 179, 1, 1).data),
      x,
    )
  await page.waitForTimeout(500)
  assert.ok((await pixel(60))[1] > 230)
  await page.getByRole('switch', { name: 'Chroma key' }).click()
  await page.waitForTimeout(250)
  assert.ok((await pixel(60))[2] > 230)
  await button('Sample from picture').click()
  await page.waitForTimeout(200)
  await page.locator('.picture').click({ position: { x: 100, y: 150 } })
  const chroma = (await save()).overlays![0].chroma!
  assert.ok(parseInt(chroma.color.slice(3, 5), 16) > 200)
  await page.getByLabel('Mask shape').selectOption('circle')
  await snap('keyer')
  assert.equal((await save()).overlays![0].mask, 'circle')
  await tile('blue.mp4').click()
  await page.getByRole('switch', { name: 'Blur background' }).click()
  assert.ok((await save()).clips[0].backdrop! > 0)
  console.log('✓ Chroma key toggling, sampling, masks and blur controls')
  const groupProject = blank('Groups', 640, 360, 30)
  groupProject.clips = [clip(chart, 1, 0, 2), clip(red, 3.5, 0, 1)]
  groupProject.audio = [clip(audio, 1.2, 0, 2)]
  groupProject.titles = [
    {
      id: crypto.randomUUID(),
      text: 'Linked',
      start: 1.5,
      end: 3,
      x: 0.5,
      y: 0.8,
      color: '#ffffff',
      size: 0.08,
    },
  ]
  const groups = await s.call<Project>('projects', 'POST', groupProject, 201)
  await page.goto(s.base + '/?project=' + groups.id)
  await tile('Linked').waitFor()
  await key('Control+a')
  await key('Control+g')
  const linked = await save()
  const groupId = linked.clips[0].groupId
  assert.ok(groupId && groupId === linked.audio[0].groupId && groupId === linked.titles[0].groupId)
  await page.reload()
  await tile('Linked').waitFor()
  await key('Escape')
  await tile('Linked').click()
  assert.equal(await page.locator('.tile.selected').count(), 4)
  await snap('grouped')
  await key('Alt+ArrowRight')
  const moved = await save()
  assert.ok(Math.abs(moved.audio[0].start - 1.2 - 1 / 30) < 0.0001)
  assert.ok(Math.abs(moved.titles[0].end - 3 - 1 / 30) < 0.0001)
  await key('Control+z')
  await button('Lock Audio').click()
  await key('Backspace')
  assert.equal((await save()).clips.length, 2)
  await button('Unlock Audio').click()
  await tile('Linked').click({ modifiers: ['Alt'] })
  assert.equal(await page.locator('.tile.selected').count(), 1)
  await tile('Linked').click()
  await key('Control+d')
  const doubled = await save()
  assert.equal(doubled.clips.length, 4)
  assert.ok(
    doubled.clips[2].groupId &&
      doubled.clips[2].groupId !== groupId &&
      doubled.clips[2].groupId === doubled.audio[1].groupId,
  )
  assert.equal(doubled.clips[3].start - doubled.clips[2].start, 2.5)
  assert.ok(Math.abs(doubled.audio[1].start - doubled.clips[2].start - 0.2) < 0.0001)
  await key('Control+z')
  await tile('Linked').click()
  await go('2')
  await key('s')
  const halves = await save()
  assert.equal(halves.audio.length, 2)
  assert.equal(halves.titles.length, 2)
  assert.equal(halves.clips[1].groupId, halves.titles[1].groupId)
  assert.equal(halves.clips[1].groupId, halves.clips[2].groupId)
  assert.notEqual(halves.clips[1].groupId, halves.clips[0].groupId)
  await button('Ungroup').click()
  const apart = await save()
  assert.equal(apart.titles[1].groupId, undefined)
  assert.equal(apart.titles[0].groupId, groupId)
  console.log(
    '✓ Group persistence, nudge, locks, isolated editing, duplication with gaps, splitting and ungrouping',
  )
  assert.equal(errors.length, 0)
} catch (e) {
  await snap('failure')
  throw e
} finally {
  await browser.close()
  await s.close()
}
