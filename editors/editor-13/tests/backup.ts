import assert from 'node:assert/strict'
import { mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { chromium } from 'playwright-core'
import { type Media, type Project, blank } from '../src/shared/model'
import { TestServer, fixtures, probe, toFile, work } from './fixture'

const folder = join(work, 'backup')
mkdirSync(folder, { recursive: true })
process.env.TMPDIR = folder
fixtures()
const a = await new TestServer().start()
const b = await new TestServer().start()
const browser = await chromium.launch({ channel: 'chrome', headless: true })
const page = await browser.newPage({ viewport: { width: 1350, height: 860 }, acceptDownloads: true })
page.setDefaultTimeout(40000)
const errors: string[] = []
page.on('pageerror', e => {
  errors.push(e.message)
  console.log(e.message)
})
const button = (name: string) => page.getByRole('button', { name, exact: true })
const menu = (name: string) => page.getByRole('menuitem', { name, exact: true })
const open = async (s: TestServer, id: string) => {
  await page.goto(s.base + '/?project=' + id)
  await page.locator('.picture canvas').waitFor()
}
try {
  const [movie, sound, spare] = await Promise.all([
    a.media('red.mp4'),
    a.media('tone.wav'),
    a.media('green.png'),
  ])
  const p = blank('Portable edit', 320, 180, 30)
  const cut = {
    id: 'a',
    mediaId: movie.id,
    in: 0.4,
    out: 1.4,
    start: 0,
    volume: 0.8,
    fadeIn: 0.2,
    fadeOut: 0,
    contrast: 1.2,
  }
  p.clips = [cut, { ...cut, id: 'b', start: 1, in: 2, out: 3 }]
  p.audio = [{ ...cut, id: 'c', mediaId: sound.id, start: 0, out: 2 }]
  p.favorites = [movie.id]
  p.markers = [{ id: 'marker', time: 0.5, name: 'A note' }]
  p.titles = [
    {
      id: 'title',
      start: 0.15,
      end: 1.6,
      text: 'Export & restore',
      size: 0.07,
      x: 0.5,
      y: 0.5,
      color: '#e1cf44',
      bold: true,
    },
  ]
  const source = await a.call<Project>('projects', 'POST', p, 201)
  await open(a, source.id)
  await button('green.png').click()
  await button('Add selected to bin').click()
  await page.getByLabel('Bin name').fill('Cutaways')
  await button('Create bin').click()
  await button('Exit bin').waitFor()
  assert.equal(await page.locator('.asset').count(), 1)
  await page.locator('.save-status').click()
  await page.waitForFunction(() => document.querySelector('.save-status')?.textContent === 'Saved')
  await a.call('media/' + spare.id, 'DELETE', undefined, 409)
  await button('Exit bin').click()
  await button('Filter media').click()
  await menu('Name A–Z').click()
  assert.equal(await page.locator('.asset').first().getAttribute('aria-label'), 'green.png')
  await button('Project menu').click()
  const pending = page.waitForEvent('download')
  await menu('Back up project').click()
  const download = await pending
  const path = join(folder, 'movie.cutroom')
  assert.equal(download.suggestedFilename(), 'Portable edit.cutroom')
  await download.saveAs(path)
  const size =
    statSync(toFile('tone.wav')).size +
    statSync(toFile('red.mp4')).size +
    statSync(toFile('green.png')).size
  assert.ok(statSync(path).size > size && statSync(path).size < size + 5000)
  await a.stop()
  const blankProject = await b.call<Project>('projects', 'POST', blank('Keep me'), 201)
  await open(b, blankProject.id)
  await button('Project menu').click()
  await menu('Restore project').click()
  const broken = join(folder, 'broken.cutroom')
  writeFileSync(broken, readFileSync(path).subarray(0, -10))
  await page.getByLabel('Cutroom backup').setInputFiles(broken)
  await page.getByRole('alert').waitFor()
  assert.equal(await button('Restore copy').isDisabled(), true)
  await page.getByLabel('Cutroom backup').setInputFiles(path)
  await button('Restore copy').click()
  await page.waitForFunction(() => document.title.startsWith('Portable edit (restored)'))
  const id = new URL(page.url()).searchParams.get('project')!
  const restored = await b.call<Project>('projects/' + id)
  const files = (await b.call<{ media: Media[] }>('media')).media
  assert.equal(files.length, 3)
  assert.equal(restored.bins?.[0].name, 'Cutaways')
  const green = files.find(m => m.name === 'green.png')!
  assert.deepEqual(restored.bins?.[0].items, [green.id])
  await b.call('media/' + green.id, 'DELETE', undefined, 409)
  await button('Media bins').click()
  await page.getByRole('menuitem', { name: /Cutaways/ }).click()
  await button('Exit bin').waitFor()
  await button('Media bins').click()
  await menu('Rename bin').click()
  await page.getByLabel('Bin name').fill('Spare pictures')
  await button('Save name').click()
  await page.getByText('Spare pictures', { exact: true }).waitFor()
  await page.keyboard.press('Control+z')
  await page.getByText('Cutaways', { exact: true }).waitFor()
  assert.equal(restored.clips[0].mediaId, restored.clips[1].mediaId)
  assert.notEqual(restored.clips[0].mediaId, movie.id)
  assert.equal(restored.favorites![0], restored.clips[0].mediaId)
  assert.deepEqual(restored.markers, p.markers)
  assert.deepEqual(restored.titles, p.titles)
  for (const m of files)
    assert.deepEqual(readFileSync(b.dir + '/media/' + m.id + '.source'), readFileSync(toFile(m.name)))
  const job = await b.render(restored.id)
  await b.wait(job.id)
  assert.equal(Number(probe(b.output(job.id)).streams[0].nb_frames), 60)
  assert.ok((await b.call('projects')).projects.some((doc: Project) => doc.id === blankProject.id))
  assert.equal(errors.length, 0)
  console.log(
    '✓ Download, reject incomplete backup, restore to an empty media library, validate bytes, relink and export without the original server',
  )
} catch (e) {
  await page.screenshot({ path: join(folder, 'failure.png') })
  throw e
} finally {
  await browser.close()
  await a.close()
  await b.close()
}
