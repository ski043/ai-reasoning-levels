import assert from 'node:assert/strict'
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { chromium } from 'playwright-core'
import { type Project, blank, duration, sourceGain } from '../src/shared/model'
import { TestServer, fixtures, work } from './fixture'

const folder = join(work, 'analysis')
mkdirSync(folder, { recursive: true })
process.env.TMPDIR = folder
fixtures()
const server = await new TestServer().start()
const browser = await chromium.launch({ channel: 'chrome', headless: true })
const page = await browser.newPage({ viewport: { width: 1420, height: 840 } })
page.setDefaultTimeout(60000)
const errors: string[] = []
page.on('pageerror', e => errors.push(e.message))
const button = (name: string) => page.getByRole('button', { name, exact: true })
const snap = async (name: string) =>
  page.screenshot({ path: join(folder, name + '.png'), animations: 'disabled' })
const save = async () => {
  await page.locator('.save-status').click()
  await page.waitForFunction(() => document.querySelector('.save-status')?.textContent === 'Saved')
  return server.call<Project>('projects/' + new URL(page.url()).searchParams.get('project'))
}
try {
  const [movie, tone] = await Promise.all(['colorcuts.mp4', 'tone.wav'].map(name => server.media(name)))
  const p = blank('Review cuts', 640, 360, 30)
  p.clips = [
    {
      id: 'm',
      mediaId: movie.id,
      start: 0.5,
      in: 0.25,
      out: 2.8,
      speed: 1.5,
      volume: 0.8,
      fadeIn: 0.1,
      fadeOut: 0.2,
    },
  ]
  p.audio = [
    { id: 't', mediaId: tone.id, start: 0, in: 0.1, out: 3, volume: 0.32, fadeIn: 0.4, fadeOut: 0.3 },
  ]
  const doc = await server.call<Project>('projects', 'POST', p, 201)
  await page.goto(server.base + '/?project=' + doc.id)
  await button('colorcuts.mp4 on timeline').click()
  await button('Detect scenes').click()
  await button('Apply cuts (2)').waitFor()
  await page.waitForFunction(
    () =>
      Array.from(document.querySelectorAll('.shot-pair video')).length === 2 &&
      Array.from(document.querySelectorAll('.shot-pair video')).every(
        e => (e as HTMLVideoElement).readyState >= 2 && !(e as HTMLVideoElement).seeking,
      ),
  )
  await snap('review')
  const colors = await page.locator('.shot-pair video').evaluateAll(elements => {
    const canvas = document.createElement('canvas')
    const ctx = canvas.getContext('2d')!
    return elements.map(e => {
      ctx.drawImage(e as HTMLVideoElement, 0, 0)
      return Array.from(ctx.getImageData(0, 0, 1, 1).data)
    })
  })
  assert.ok(colors[0][2] > 225 && colors[1][0] > 225, JSON.stringify(colors))
  await button('Next scene change').click()
  await page.getByRole('switch', { name: 'Include scene change' }).click()
  await page.getByLabel('Scene action').selectOption('markers')
  await button('Add markers (1)').click()
  assert.equal((await save()).markers?.[0]?.time, 1)
  await page.keyboard.press('Control+z')
  await button('Detect scenes').click()
  await button('Apply cuts (2)').click()
  const edit = await save()
  assert.equal(edit.clips.length, 3)
  assert.equal(duration({ ...edit, audio: [] }), duration({ ...p, audio: [] }))
  assert.deepEqual(
    edit.clips.map(i => i.start),
    [0.5, 1, 50 / 30],
  )
  assert.deepEqual(
    edit.clips.map(i => i.fadeIn),
    [0.1, 0, 0],
  )
  assert.deepEqual(
    edit.clips.map(i => i.fadeOut),
    [0, 0, 0.2],
  )
  for (let i = 0; i < 2; i++) assert.equal(edit.clips[i].out, edit.clips[i + 1].in)
  await page.keyboard.press('Control+z')
  assert.deepEqual((await save()).clips, p.clips)
  console.log('✓ Scene-change review frames, markers, excluded cuts, speed, trims and undo')
  await button('tone.wav on timeline').click()
  await button('Normalize audio').click()
  await page.locator('.result-preview').waitFor()
  await snap('loudness')
  await page.getByLabel('Normalization method').selectOption('peak')
  await button('Apply gain').click()
  const audio = (await save()).audio[0]
  assert.ok(audio.trimDb! > 16 && audio.trimDb! < 18)
  assert.equal(audio.volume, 1)
  assert.ok(sourceGain(audio) > 6.5)
  assert.equal(audio.fadeIn, 0.4)
  await page.keyboard.press('Control+z')
  assert.deepEqual((await save()).audio, p.audio)
  const chart = await server.media('chart.mp4')
  const bars = blank('Read the scopes', 640, 360, 30)
  bars.clips = [
    { id: 'bars', mediaId: chart.id, start: 0, in: 0, out: 2, volume: 1, fadeIn: 0, fadeOut: 0 },
  ]
  const grading = await server.call<Project>('projects', 'POST', bars, 201)
  await page.goto(server.base + '/?project=' + grading.id)
  await button('chart.mp4 on timeline').click()
  await page.getByRole('tab', { name: 'Adjust' }).click()
  await button('Video scopes').click()
  await page.waitForFunction(() => document.querySelector('.scope-key .mono')?.textContent?.includes('%'))
  const scans = new Set<string>()
  for (const mode of ['Luma waveform', 'RGB parade', 'RGB histogram', 'Vectorscope']) {
    await page.getByLabel('Scope type').selectOption(mode)
    await page.waitForTimeout(350)
    const data = await page.locator('canvas.color-scope').evaluate((c: HTMLCanvasElement) => c.toDataURL())
    assert.ok(data.length > 2200)
    scans.add(data)
    if (mode === 'RGB parade') await snap('parade')
  }
  assert.equal(scans.size, 4)
  const level = page.getByLabel('Brightness value')
  await level.fill('0')
  await level.press('Enter')
  await page.waitForFunction(() => document.querySelector('.scope-key .mono')?.textContent === '0 – 0%')
  assert.equal((await save()).clips[0].brightness, 0)
  console.log('✓ Four live scopes update after a grade')
  assert.deepEqual(errors, [])
  console.log('✓ Peak and integrated levels, gain application with retained fades and undo')
} catch (e) {
  await snap('failure')
  throw e
} finally {
  await browser.close()
  await server.close()
}
