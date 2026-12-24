// A one-hour edit with many short cuts, caption cues, and beds. This measures
// actual browser work, without exposing a back door into the editor state.
import assert from 'node:assert/strict'
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { chromium } from 'playwright-core'
import { type Clip, type Media, type Project, blank, duration } from '../src/shared/model'
import { fixtures, TestServer, work } from './fixture'

const folder = join(work, 'long')
mkdirSync(folder, { recursive: true })
process.env.TMPDIR = folder
fixtures()
const s = await new TestServer().start()
const browser = await chromium.launch({
  channel: 'chrome',
  headless: true,
  args: ['--disable-background-timer-throttling'],
})
const page = await browser.newPage({ viewport: { width: 1480, height: 900 } })
page.setDefaultTimeout(120000)
const errors: string[] = []
page.on('pageerror', e => {
  errors.push(e.message)
  console.log('error', e.message)
})
const clip = (m: Media, start: number, out: number): Clip => ({
  id: crypto.randomUUID(),
  start,
  in: 0,
  out,
  mediaId: m.id,
  volume: 1,
  fadeIn: 0,
  fadeOut: 0,
})
const button = (name: string) => page.getByRole('button', { name, exact: true })
const shot = async (name: string) =>
  page.screenshot({ path: join(folder, name + '.png'), animations: 'disabled' })
const count = () => page.locator('*').count()
const n = 1200
try {
  const [movie, music] = await Promise.all([s.media('chart.mp4'), s.media('tone.wav')])
  const p = blank('One hour', 640, 360, 30)
  p.clips = Array.from({ length: n }, (_, i) => clip(movie, 3 * i, 3))
  p.audio = Array.from({ length: (n * 3) / 4 }, (_, i) => clip(music, 4 * i, 4))
  p.titles = Array.from({ length: n }, (_, i) => ({
    id: crypto.randomUUID(),
    x: 0.5,
    y: 0.8,
    start: i * 3,
    end: i * 3 + 2,
    text: 'Chapter ' + i,
    size: 0.05,
    caption: true,
    color: '#ffffff',
  }))
  const doc = await s.call<Project>('projects', 'POST', p, 201)
  const start = performance.now()
  await page.goto(s.base + '/?project=' + doc.id)
  await page.locator('.tl-scroll').waitFor()
  await page.evaluate(
    () => new Promise<void>(done => requestAnimationFrame(() => requestAnimationFrame(() => done()))),
  )
  console.log(
    'One-hour project loaded in',
    Math.round(performance.now() - start),
    'ms with',
    await count(),
    'DOM nodes',
  )
  assert.ok((await count()) < 2500, 'Overview should batch compressed cuts')
  const time = page.getByLabel('Go to time', { exact: true })
  await time.fill('1801')
  await time.press('Enter')
  await page.getByLabel('Timeline zoom').evaluate((el: HTMLInputElement) => {
    const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!
    set.call(el, '7')
    el.dispatchEvent(new Event('input', { bubbles: true }))
  })
  await page.waitForTimeout(450)
  await shot('zoom')
  console.log('Visible tiles at zoom', await page.locator('.tile').count(), 'DOM', await count())
  assert.ok((await page.locator('.tile').count()) < 80, 'Virtualized timeline')
  const mark = performance.now()
  await button('Play').click()
  await page.waitForTimeout(2100)
  await button('Pause').click()
  const t = await time.inputValue()
  assert.match(t, /^00:30:/)
  console.log('Transport after', Math.round(performance.now() - mark), 'ms', t)
  await time.fill('1801')
  await time.press('Enter')
  await page.keyboard.press('Shift+s')
  await page.keyboard.press('Control+s')
  await page.waitForFunction(() => document.querySelector('.save-status')?.textContent === 'Saved')
  const changed = await s.call<Project>('projects/' + doc.id)
  assert.equal(changed.clips.length, n + 1)
  await page.keyboard.press('Control+z')
  await page.keyboard.press('Control+s')
  await page.waitForFunction(() => document.querySelector('.save-status')?.textContent === 'Saved')
  assert.equal((await s.call<Project>('projects/' + doc.id)).clips.length, n)
  await page.reload()
  await page.locator('.tl-scroll').waitFor()
  await page.waitForTimeout(450)
  assert.match(await time.inputValue(), /^00:30:/)
  await shot('reopened')
  const now = await page.locator('.tl-scroll').evaluate(el => el.scrollLeft)
  assert.ok(now > 10000, 'Open the timeline near the saved playhead')
  await button('Captions').click()
  await page.locator('.caption-row.playing').waitFor()
  const playing = page.locator('.caption-row.playing textarea')
  assert.equal(await playing.inputValue(), 'Chapter 600')
  assert.ok((await page.locator('.caption-row').count()) < 18)
  await shot('captions')
  const query = page.getByLabel('Search captions', { exact: true })
  await query.fill('chapter 118')
  await query.press('Enter')
  assert.equal(await playing.inputValue(), 'Chapter 118')
  await button('Next caption').click()
  assert.equal(await playing.inputValue(), 'Chapter 1180')
  await button('Find and replace').click()
  await page.getByLabel('Replacement text').fill('Scene 118')
  await button('Replace all').click()
  await page.keyboard.press('Control+s')
  await page.waitForFunction(() => document.querySelector('.save-status')?.textContent === 'Saved')
  const latest = async () => s.call<Project>('projects/' + doc.id)
  assert.equal((await latest()).titles.filter(t => t.text.startsWith('Scene')).length, 11)
  await shot('replace')
  await page.keyboard.press('Control+z')
  await button('Clear search').click()
  await button('Find and replace').click()
  await playing.waitFor()
  assert.equal(await playing.inputValue(), 'Chapter 1180')
  await playing.focus()
  await playing.evaluate((el: HTMLTextAreaElement) => el.setSelectionRange(7, 7))
  await playing.press('Control+Enter')
  await page.keyboard.press('Control+s')
  await page.waitForFunction(() => document.querySelector('.save-status')?.textContent === 'Saved')
  const afterSplit = await latest()
  assert.equal(afterSplit.titles.length, n + 1)
  assert.equal(afterSplit.titles[1180].text, 'Chapter')
  assert.equal(afterSplit.titles[1181].text, '1180')
  assert.equal(afterSplit.titles[1180].end, afterSplit.titles[1181].start)
  await page
    .locator('.caption-row.playing')
    .evaluate(el =>
      (
        el.previousElementSibling!.querySelector(
          'button[aria-label="Merge with next caption"]',
        ) as HTMLButtonElement
      ).click(),
    )
  await page.keyboard.press('Control+s')
  await page.waitForFunction(() => document.querySelector('.save-status')?.textContent === 'Saved')
  assert.equal((await latest()).titles.length, n)
  assert.equal((await latest()).titles[1180].text, 'Chapter 1180')
  assert.equal((await latest()).titles[1180].end, p.titles[1180].end)
  console.log('✓ Follow, search, batch replace, undo, split and join at an hour of caption cues')
  await button('Cut video').click()
  await button('Select all').click()
  await button('Cut 2400 s').waitFor()
  assert.ok((await page.locator('.passage').count()) < 18)
  assert.equal(await page.locator('.cut-preview').count(), 3)
  await shot('transcript')
  await button('Cut 2400 s').click()
  await button('Cut from timeline').click()
  await page.keyboard.press('Control+s')
  await page.waitForFunction(() => document.querySelector('.save-status')?.textContent === 'Saved')
  const cut = await latest()
  assert.equal(duration(cut), 1200)
  assert.equal(cut.titles.length, 0)
  assert.equal(cut.clips.length, 1200)
  assert.ok(cut.clips.every((c, i) => c.start === i && c.in === 2 && c.out === 3))
  await page.keyboard.press('Control+z')
  await page.keyboard.press('Control+s')
  await page.waitForFunction(() => document.querySelector('.save-status')?.textContent === 'Saved')
  assert.equal(duration(await latest()), 3600)
  assert.equal((await latest()).titles.length, n)
  console.log('✓ Previewed and extracted 1,200 separate passages, then restored the hour in one undo')
  assert.equal(errors.length, 0)
  console.log(
    '✓ One hour, 3,300 items, jump, zoom, playback, split, save and undo after navigating the edit',
  )
} finally {
  await browser.close()
  await s.close()
}
