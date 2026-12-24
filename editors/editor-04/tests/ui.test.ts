// The editor in a real browser: what a person does with the mouse and the keyboard.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { after, before, describe, test } from 'node:test'
import type { Browser } from 'playwright-core'
import { launch, open } from './browser.ts'
import { makeFiles, sample, Server, sleep } from './helper.ts'
import { box, clean, clip, key, near, pps, pull, seek, state, tools } from './page.ts'

const s = new Server()
let b: Browser
before(async () => { makeFiles(); await Promise.all([s.start(), launch().then((x) => { b = x })]) })
after(async () => { await b?.close(); await s.end() })

const { load, file, saved, shot } = tools(s, () => b)

describe('editor', { concurrency: 4 }, () => {
  test('a project from somewhere else, with ids used twice and fields that make no sense', async () => {
    const [v, i] = await Promise.all([file('red.mp4'), file('picture.png')])
    const { page, id } = await load({
      clips: [clip('1', v, 0, 0, 2, { speed: 'fast', look: 5, keys: [1], fx: 'x', name: 7 }), clip('2', i, 2, 0, 2, { crop: { l: 'a' }, blend: 'nope', transition: 'fade' })],
      audio: [clip('1', v, 1, 0, 2, { keys: 'x', role: 'nope' })], titles: [{ id: '1', text: 'Hi', start: 0, end: 3, x: 0.5, y: 0.5, size: 0.1, color: '#ffffff', font: 5, animIn: 'x' }],
      shapes: 'x', effects: [null], captions: { items: [1], style: 3 }, tracks: [2], markers: 8, bin: 'x', background: 3, note: { keep: true },
    })
    assert.equal(await page.locator('.it').count(), 4)
    for (const k of ['Colour', 'Motion', 'Sound', 'Speed']) { await page.click('.it.k-clip >> nth=0'); await page.click(`.insp button:has-text("${k}")`) }
    await page.click('.it.k-title'); await page.click('.it.k-audio')
    await key(page, 'Delete')
    const p = await saved(page, id)
    assert.equal(p.audio.length, 0); assert.equal(p.clips.length, 2); assert.equal(p.titles.length, 1); assert.deepEqual(p.note, { keep: true })
    await page.click('button:has-text("Projects")'); await page.waitForSelector('.pcard')
    await clean(page)
  })
  test('a new video: import, put on the timeline, saved without asking', async () => {
    const page = await open(b, `${s.base}/`)
    await page.waitForSelector('.empty')
    const [fc] = await Promise.all([page.waitForEvent('filechooser'), page.click('#import')])
    await fc.setFiles([sample('red.mp4'), sample('green-silent.mp4'), sample('garbage.mp4'), sample('tone.mp3'), sample('picture.png')])
    await page.waitForFunction(() => document.querySelectorAll('.card').length === 4 && document.querySelectorAll('.upl.bad').length === 1)
    for (const n of ['red.mp4', 'green-silent.mp4', 'picture.png']) await page.dblclick(`.card:has-text("${n}")`)
    // A sound dragged onto the timeline below the main track.
    const main = await box(page, '.lane.main')
    await page.locator('.card:has-text("tone.mp3") .card-p').dragTo(page.locator('.tl-body'), { targetPosition: { x: 300, y: main.y - (await box(page, '.tl-body')).y + main.height + 30 } })
    const p = await saved(page)
    assert.match(page.url(), new RegExp(`\\?project=${p.id}$`))
    assert.equal(p.clips.length, 3); assert.equal(p.audio.length, 1); assert.equal(p.bin.length, 4)
    near(p.clips[1].start, 4, 0.05, 'second clip'); near(p.clips[2].start, 8, 0.05, 'third clip')
    await shot(page, 'import')
    await page.reload(); await page.waitForSelector('.it')
    assert.equal((await state(page)).clips.length, 3)
    page.errors = page.errors.filter((e) => !e.includes('400'))      // the broken file
    await clean(page)
  })

  test('files dropped on the timeline land there', async () => {
    const { page, id } = await load({ clips: [clip('a', await file('red.mp4'), 0, 0, 4)] })
    const data = fs.readFileSync(sample('test1080.mp4')).toString('base64'), r = await box(page, '.lane.main')
    const dt = await page.evaluateHandle((d) => { const t = new DataTransfer(); t.items.add(new File([Uint8Array.from(atob(d), (c) => c.charCodeAt(0))], 'dropped.mp4', { type: 'video/mp4' })); return t }, data)
    const at = { clientX: r.x + r.width - 30, clientY: r.y + 20, dataTransfer: dt }
    for (const n of ['dragenter', 'dragover', 'drop']) await page.dispatchEvent('.tl', n, at)
    await page.waitForFunction(() => (window as any).kerf.state().project.clips.length === 2, null, { timeout: 15000 })
    const p = await saved(page, id)
    near(p.clips[1].start, 4, 0.05, 'dropped clip')
    assert.equal(await page.locator('.dropall').count(), 0)
    await clean(page)
  })

  test('trim, split, reorder, delete, undo and redo', async () => {
    const { page, id } = await load({ clips: [clip('a', await file('red.mp4'), 0, 0, 4), clip('b', await file('green-silent.mp4'), 4, 0, 4), clip('c', await file('test1080.mp4'), 8, 0, 6)], titles: [{ id: 't', text: 'Hello', start: 8.5, end: 10, x: 0.5, y: 0.5, size: 0.1, color: '#ffffff' }] })
    const k = await pps(page, 'a')
    // The right edge of the first clip, two seconds to the left. What follows moves up, the title too.
    let r = await box(page, '.it[data-id="a"]')
    await pull(page, r.x + r.width - 2, r.y + 30, -2 * k, 0)
    let p = await saved(page, id)
    near(p.clips[0].out, 2, 0.12, 'trimmed end'); near(p.clips[1].start, p.clips[0].out, 0.002, 'no gap'); near(p.titles[0].start, 8.5 - (4 - p.clips[0].out), 0.05, 'title moves along')
    // Split the second clip.
    await seek(page, p.clips[1].start + 1.5); await key(page, 's')
    p = await saved(page, id); assert.equal(p.clips.length, 4); near(p.clips[1].out, 1.5, 0.04, 'split')
    // Drag the first clip behind the second one.
    r = await box(page, '.it[data-id="a"]')
    const q = await box(page, `.it[data-id="${p.clips[1].id}"]`)
    await pull(page, r.x + r.width / 2, r.y + 30, q.x + q.width - r.x - r.width / 2 + 20, 0, { hold: () => shot(page, 'reorder') })
    p = await saved(page, id); assert.deepEqual(p.clips.map((c: any) => c.id).slice(0, 2), ['b', 'a'])
    p.clips.reduce((t: number, c: any) => { near(c.start, t, 0.002, 'packed'); return t + c.out - c.in }, 0)
    // Delete it, then take everything back.
    await key(page, 'Backspace')
    assert.equal((await saved(page, id)).clips.length, 3)
    for (let i = 0; i < 4; i++) await key(page, 'ControlOrMeta+z')
    p = await saved(page, id); assert.deepEqual(p.clips.map((c: any) => [c.id, c.start, c.in, c.out]), [['a', 0, 0, 4], ['b', 4, 0, 4], ['c', 8, 0, 6]]); assert.equal(p.titles[0].start, 8.5)
    for (let i = 0; i < 4; i++) await key(page, 'Shift+ControlOrMeta+z')
    assert.equal((await saved(page, id)).clips.length, 3)
    await clean(page)
  })

  test('lift a clip onto its own layer and back', async () => {
    const { page, id } = await load({ clips: [clip('a', await file('red.mp4'), 0, 0, 4), clip('b', await file('test1080.mp4'), 4, 0, 6)] })
    let r = await box(page, '.it[data-id="b"]')
    await pull(page, r.x + 40, r.y + 30, -80, -60, { hold: () => shot(page, 'lift') })
    let p = await saved(page, id); assert.equal(p.clips.length, 1); assert.equal(p.overlays.length, 1); assert.equal(p.overlays[0].track, 1)
    r = await box(page, '.it[data-id="b"]'); const m = await box(page, '.lane.main')
    await pull(page, r.x + 40, r.y + 15, 200, m.y + 40 - r.y - 15)
    p = await saved(page, id); assert.equal(p.clips.length, 2); assert.equal(p.overlays.length, 0); near(p.clips[1].start, 4, 0.002, 'back on the main track')
    await clean(page)
  })

  test('a title is written, moved and sized on the picture', async () => {
    const { page, id } = await load({ width: 1280, height: 720, clips: [clip('a', await file('green-silent.mp4'), 0, 0, 4)] })
    await page.click('nav.rail button:has-text("Text")'); await page.click('.p-head .btn.main')
    await page.waitForSelector('.textedit'); await page.keyboard.type('Two lines'); await key(page, 'Shift+Enter'); await page.keyboard.type('of text'); await shot(page, 'typing'); await key(page, 'Escape')
    let p = await saved(page, id); assert.equal(p.titles[0].text, 'Two lines\nof text')
    const pic = await box(page, '.pic'), h = await box(page, '.hbox')
    near(h.x + h.width / 2, pic.x + pic.width / 2, 2, 'centred box')
    await pull(page, h.x + h.width / 2, h.y + h.height / 2, -pic.width * 0.2, pic.height * 0.25)
    p = await saved(page, id); near(p.titles[0].x, 0.3, 0.02, 'x'); near(p.titles[0].y, 0.75, 0.02, 'y')
    const size = p.titles[0].size, c = await box(page, '.hbox .hd')
    await pull(page, c.x + 5, c.y + 5, -40, -20)
    p = await saved(page, id); assert.ok(p.titles[0].size > size * 1.1)
    // Again by double-click.
    const n = await box(page, '.hbox'); await page.mouse.dblclick(n.x + n.width / 2, n.y + n.height / 3); await page.waitForSelector('.textedit'); await page.keyboard.type('New'); await page.mouse.click(pic.x + 5, pic.y + 5)
    p = await saved(page, id); assert.equal(p.titles[0].text, 'New')
    await key(page, 'ControlOrMeta+z'); p = await saved(page, id); assert.equal(p.titles[0].text, 'Two lines\nof text')
    await clean(page)
  })

  test('fades and volume with the mouse on the timeline, sliders on the right', async () => {
    const { page, id } = await load({ clips: [clip('a', await file('red.mp4'), 0, 0, 4)], audio: [{ ...clip('m', await file('tone.wav'), 0, 0, 4), track: 0 }] })
    const r = await box(page, '.it[data-id="m"]'), k = r.width / 4
    await page.mouse.click(r.x + 60, r.y + r.height - 5)
    await pull(page, r.x + 6, r.y + 6, k, 0)
    let p = await saved(page, id); near(p.audio[0].fadeIn, 1, 0.12, 'fade in')
    await pull(page, r.x + r.width / 2, r.y + r.height / 2, 0, r.height / 4)
    p = await saved(page, id); near(p.audio[0].volume, 0.5, 0.12, 'volume')
    const sl = await box(page, '.insp .slider:has-text("Fade out") .slider-t')
    await page.mouse.click(sl.x + sl.width / 2, sl.y + 10)
    p = await saved(page, id); near(p.audio[0].fadeOut, 2, 0.15, 'fade out')
    await shot(page, 'sound')
    await clean(page)
  })

  test('plays smoothly with sound, and jumps quickly', async () => {
    const m = await file('test1080.mp4')
    const { page } = await load({ width: 1920, height: 1080, clips: [clip('a', m, 0, 0, 3), clip('b', m, 3, 3, 6, { transition: { type: 'dissolve', duration: 0.5 } })], titles: [{ id: 't', text: 'Title', start: 1, end: 5, x: 0.5, y: 0.5, size: 0.1, color: '#ffffff', animIn: { type: 'pop', duration: 0.4 } }] })
    await page.waitForFunction(() => Object.values((window as any).kerf.state().media).every((x: any) => !x.prep || x.prep.preview >= 1), null, { timeout: 20000 })
    await page.click('.play'); await sleep(700)
    const a = await page.evaluate(() => ({ t: (window as any).kerf.player.time, n: performance.now(), l: (window as any).kerf.player.levels() }))
    await sleep(2500)
    const e = await page.evaluate(() => ({ t: (window as any).kerf.player.time, n: performance.now(), s: (window as any).kerf.player.stats }))
    near((e.t - a.t) / ((e.n - a.n) / 1000), 1, 0.03, 'speed of playback'); assert.ok(a.l.l > 0.01, 'sound is playing')
    assert.ok(e.s.dropped <= 8, `${e.s.dropped} frames were dropped`)
    await key(page, 'Space')
    const times: number[] = []
    for (const t of [5.5, 0.4, 3.2, 1.9, 4.8, 2.5]) times.push(await page.evaluate(async (x) => { const p = (window as any).kerf.player, n = performance.now(); p.seek(x); while (!p.settled) await new Promise(requestAnimationFrame); return performance.now() - n }, t))
    assert.ok(Math.max(...times) < 400, `jumps took ${times.map((x) => Math.round(x)).join(', ')} ms`)
    await clean(page)
  })

  test('nothing is lost by a reload right after a change', async () => {
    const { page, id } = await load({ clips: [clip('a', await file('red.mp4'), 0, 0, 4)] })
    await seek(page, 1); await key(page, 's')
    await page.reload(); await page.waitForSelector('.it')
    assert.equal((await state(page)).clips.length, 2)
    assert.equal((await saved(page, id)).clips.length, 2)
    await clean(page)
  })

  test('two windows: the second one is asked which version to keep', async () => {
    const { page, id } = await load({ clips: [clip('a', await file('red.mp4'), 0, 0, 4)] })
    const other = (await s.call('GET', `/api/projects/${id}`)).body
    assert.equal((await s.call('PUT', `/api/projects/${id}`, { ...other, name: 'Changed elsewhere' })).status, 200)
    await seek(page, 1); await key(page, 's')
    await page.waitForSelector('.modal:has-text("another window")'); await shot(page, 'clash')
    await page.click('.modal .btn.main')
    const p = await saved(page, id); assert.equal(p.clips.length, 2); assert.equal(p.name, 'Test'); assert.equal(p.version, 3)
    page.errors = page.errors.filter((e) => !e.includes('409'))
    await clean(page)
  })

  test('export with progress and download', async () => {
    const { page } = await load({ name: 'My film', clips: [clip('a', await file('red.mp4'), 0, 0, 4), clip('b', await file('phone-rotated.mp4'), 4, 0, 2.9)] })
    await page.click('#export'); await page.waitForSelector('.modal'); await page.click('#export-go')
    await page.waitForSelector('.xrow.done', { timeout: 40000 }); await shot(page, 'export')
    const [d] = await Promise.all([page.waitForEvent('download'), page.click('.xrow.done .btn.main')])
    assert.equal(d.suggestedFilename(), 'My film.mp4')
    const f = path.join(s.dir, 'download.mp4'); await d.saveAs(f)
    const i = JSON.parse(execFileSync('ffprobe', ['-v', 'error', '-show_streams', '-of', 'json', f]).toString()).streams
    assert.deepEqual(i.map((x: any) => x.codec_name).sort(), ['aac', 'h264']); assert.equal(i.find((x: any) => x.codec_name === 'h264').nb_frames, '207')
    await clean(page)
  })
})

test('the server goes away for a moment while somebody edits', async () => {
  const { page, id } = await load({ clips: [clip('a', await file('red.mp4'), 0, 0, 4)] })
  await s.stop('SIGKILL')
  await seek(page, 1); await key(page, 's'); await seek(page, 2); await key(page, 's')
  await page.waitForFunction(() => (window as any).kerf.state().save === 'offline')
  await s.start()
  const p = await saved(page, id); assert.equal(p.clips.length, 3)
  await page.close()
})
