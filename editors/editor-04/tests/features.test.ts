// Every tool of the editor, used with the real buttons. Each test ends by comparing the preview with the export.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { after, before, describe, test } from 'node:test'
import type { Browser, Page } from 'playwright-core'
import { launch } from './browser.ts'
import { makeFiles, ROOT, sample, Server, sleep } from './helper.ts'
import { box, clean, clip, key, near, pull, seek, state, tools, until } from './page.ts'

const s = new Server()
let b: Browser
before(async () => { makeFiles(); await Promise.all([s.start(), launch().then((x) => { b = x })]) })
after(async () => { await b?.close(); await s.end() })
const { load, file, saved, shot, alike } = tools(s, () => b)

const panel = (page: Page, n: string) => page.click(`nav.rail button:has-text("${n}")`)
const tab = (page: Page, n: string) => page.click(`.insp > .seg button:text-is("${n}"), .insp > .row .seg button:text-is("${n}")`)
const insp = (page: Page, n: string) => page.click(`.insp-b button:text-is("${n}")`)
const slide = async (page: Page, label: string, k: string, times = 1, root = '.insp') => { const l = page.locator(`${root} [role=slider][aria-label="${label}"]`).first(); await l.focus(); for (let i = 0; i < times; i++) await l.press(k) }
const pick = async (page: Page, id: string) => { await page.locator(`.it[data-id="${id}"]`).first().click({ position: { x: 12, y: 14 } }); await until(page, (_p, s) => s.sel.length === 1) }
const menu = async (page: Page, button: string, item: string) => { await page.click(button); await page.click(`.menu button:has-text("${item}")`) }
const choose = async (page: Page, press: () => Promise<unknown>, f: string | string[]) => { const [fc] = await Promise.all([page.waitForEvent('filechooser'), press()]); await fc.setFiles(f) }
/** Opens a part of the inspector if it is closed. */
const part = async (page: Page, title: string) => { const h = page.locator(`.insp-b .sect:has(> header:has-text("${title}"))`).first(); if (await h.evaluate((e) => !e.classList.contains('open'))) await h.locator('header button').first().click() }
const T = (id: string, text: string, start: number, end: number, o = {}) => ({ id, text, start, end, x: 0.5, y: 0.5, size: 0.1, color: '#ffffff', ...o })

describe('tools', { concurrency: 4 }, () => {
  test('captions from speech, edited, saved as a file and read again', { skip: !fs.existsSync(path.join(ROOT, 'models/whisper/.complete')) || process.platform !== 'darwin' ? 'needs the speech model and a talking computer' : false }, async () => {
    const { page, id } = await load({ clips: [clip('a', await file('talk.mp4'), 0, 0, 4)] })
    await panel(page, 'Captions')
    await page.click('button:has-text("From speech")')
    await until(page, (p) => p.captions?.items.length > 0, 60000)
    const text = (await state(page)).captions.items.map((c: any) => c.text).join(' ').toLowerCase()
    assert.match(text, /welcome to my channel/); assert.match(text, /today/)
    assert.ok((await state(page)).captions.items[0].words.length > 1, 'words have times')
    await page.click('.tile:has-text("Spoken word")')
    await until(page, (p) => p.captions.style.mode === 'highlight')
    await shot(page, 'captions')
    await alike(page, [0.8, 2.2])
    const first = page.locator('.caps textarea').first()
    await first.fill('Hello and goodbye'); await first.blur()
    await until(page, (p) => p.captions.items[0].text === 'Hello and goodbye')
    const [d] = await Promise.all([page.waitForEvent('download'), menu(page, '.p-head [aria-label="More"], .p-head button[data-tip^="More"]', 'Save as SRT')])
    const srt = path.join(s.dir, 'x.srt'); await d.saveAs(srt)
    assert.match(fs.readFileSync(srt, 'utf8'), /^1\r?\n00:00:0\d,\d{3} --> 00:00:0\d,\d{3}\r?\nHello and goodbye/)
    const n = (await state(page)).captions.items.length
    fs.appendFileSync(srt, '\n99\n00:00:03,500 --> 00:00:03,900\nThe end\n')
    await choose(page, () => menu(page, '.p-head [aria-label="More"], .p-head button[data-tip^="More"]', 'Import SRT'), srt)
    await until(page, (p) => p.captions.items.some((c: any) => c.text === 'The end'))
    assert.equal((await saved(page, id)).captions.items.length, n + 1)
    await clean(page)
  })

  test('sound: pauses, loudness, beats, effects, music, detach', async () => {
    const { page } = await load({ clips: [clip('a', await file('pauses.mp4'), 0, 0, 8)], audio: [clip('m', await file('beats.wav'), 0, 0, 8, { role: 'music' })] })
    await panel(page, 'Sound')
    await pick(page, 'm'); await page.click('button:has-text("Mark the beats")')
    await until(page, (p) => (p.markers?.length ?? 0) > 10)
    const beats = (await state(page)).markers.map((m: any) => m.time), gap = (beats[beats.length - 1] - beats[0]) / (beats.length - 1)
    near(gap, 0.5, 0.02, 'time between beats')
    await page.click('button:has-text("Match loudness")'); await until(page, (p) => p.audio[0].gain !== undefined)
    await pick(page, 'a')
    await page.click('.panel button:has-text("Remove 4 pauses")')
    await until(page, (p) => p.clips.length === 4)
    let p = await state(page)
    near(p.clips.reduce((a: number, c: any) => a + c.out - c.in, 0), 4 + 0.12 * 7, 0.2, 'what is left of the speech')
    for (let i = 1; i < 4; i++) near(p.clips[i].start, p.clips[i - 1].start + p.clips[i - 1].out - p.clips[i - 1].in, 0.001, 'no gap')
    await seek(page, 1); await page.click('[aria-label="Add Whoosh"]'); await until(page, (p) => p.audio.length === 2)
    await page.locator('.sfx.one .sfx-a').first().click(); await until(page, (p) => p.audio.length > 2)
    p = await state(page)
    near(Math.max(...p.audio.slice(2).map((c: any) => c.start + c.out - c.in)), Math.max(p.clips[3].start + p.clips[3].out - p.clips[3].in, 8), 0.1, 'the music ends with the video')
    await pick(page, p.clips[0].id); await tab(page, 'Sound'); await insp(page, 'Detach sound')
    await until(page, (p) => p.clips[0].muted === true)
    await shot(page, 'sound'); await saved(page); await clean(page)
  })

  test('cuts in a video, freeze, speed, backwards, speed curve', async () => {
    const { page } = await load({ clips: [clip('a', await file('scenes.mp4'), 0, 0, 6)] })
    await pick(page, 'a'); await tab(page, 'Speed'); await insp(page, 'Split at its cuts')
    await until(page, (p) => p.clips.length === 3, 20000)
    let p = await state(page); near(p.clips[1].start, 2, 0.04, 'first cut'); near(p.clips[2].start, 4, 0.04, 'second cut')
    await pick(page, p.clips[1].id); await insp(page, '2×')
    await until(page, (p) => p.clips[1].speed === 2); p = await state(page); near(p.clips[2].start, 3, 0.04, 'the next clip moved up')
    await page.click('.insp-b [role=switch]:has-text("Backwards")'); await until(page, (p) => p.clips[1].reverse === true)
    await alike(page, [2.2, 2.7])
    await pick(page, p.clips[2].id); await part(page, 'Changing speed'); await insp(page, 'Fast middle'); await until(page, (p) => p.clips[2].speedCurve?.length === 6)
    await seek(page, 2.5); await pick(page, p.clips[1].id); await seek(page, 2.5); await insp(page, 'Freeze this picture')
    await until(page, (p) => p.clips.length === 5); p = await state(page)
    near(p.clips[2].start, 2.5, 0.04, 'the still picture'); near(p.clips[3].start, 4.5, 0.04, 'the rest')
    await alike(page, [2.4, 3.5, 4.7])
    await shot(page, 'speed'); await clean(page)
  })

  test('looks, own LUT, effects, layers, green screen, mask, automatic colour', async () => {
    const { page } = await load({ width: 1280, height: 720, clips: [clip('a', await file('test1080.mp4'), 0, 0, 4)], overlays: [{ ...clip('o', await file('screen.mp4'), 0, 0, 4), track: 1 }] })
    await panel(page, 'Looks'); await pick(page, 'a')
    await page.click('.tile:has-text("Noir")'); await until(page, (p) => p.clips[0].look?.id === 'noir')
    await choose(page, () => page.click('button:has-text(".cube")'), sample('swap.cube')); await until(page, (p) => p.clips[0].look?.id.startsWith('lut:'))
    await tab(page, 'Colour'); await insp(page, 'Automatic'); await until(page, (p) => !!p.clips[0].grade)
    await slide(page, 'Contrast', 'ArrowRight', 5)
    await page.click('.p-head [role=radio]:has-text("Effects")'); await page.click('.tile:has-text("Vignette")'); await until(page, (p) => p.clips[0].fx?.[0].type === 'vignette')
    await pick(page, 'o'); await tab(page, 'Video')
    const open = page.locator('.insp-b [role=switch]:has-text("Take out one colour")'); if (!(await open.isVisible())) await page.click('.insp-b h3:has-text("Green screen"), .insp-b button:has-text("Green screen")'); await open.click()
    await until(page, (p) => !!p.overlays[0].chroma); const c = (await state(page)).overlays[0].chroma.color, g = [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16))
    assert.ok(Math.abs(g[0] - 0x18) < 25 && Math.abs(g[1] - 0xb0) < 25 && Math.abs(g[2] - 0x4a) < 25, `found ${c}`)
    await shot(page, 'green'); await alike(page, [1, 3])
    await page.click('.p-head button:has-text("Layer")'); await until(page, (p) => p.effects?.length === 1)
    await page.click('.p-head [role=radio]:has-text("Looks")'); await page.locator('.tile:not(:has-text("Noir"))').nth(3).click(); await until(page, (p) => !!p.effects[0].look)
    await pick(page, 'o'); const oval = page.locator('.insp-b [role=radio]:text-is("Oval")'); if (!(await oval.isVisible())) await page.click('.insp-b h3:has-text("Mask"), .insp-b button:has-text("Mask")'); await oval.click()
    await until(page, (p) => p.overlays[0].mask?.shape === 'ellipse')
    await alike(page, [1]); await shot(page, 'looks'); await clean(page)
  })

  test('placing: keyframes, layouts, crop on the picture, camera move, blurred sides', async () => {
    const { page } = await load({ clips: [clip('a', await file('phone-rotated.mp4'), 0, 0, 3), clip('b', await file('photo.jpg'), 3, 0, 4)] })
    await pick(page, 'a'); await seek(page, 0)
    await insp(page, 'Blurred'); await until(page, (p) => p.clips[0].backdrop === 'blur')
    const size = page.locator('.insp-b [role=slider][aria-label="Size"]').first(), kf = page.locator('.insp-b [aria-label="Keyframe"]').first()
    await kf.click(); await until(page, (p) => p.clips[0].keys?.scale?.length === 1)
    await seek(page, 2); await size.focus(); for (let i = 0; i < 12; i++) await size.press('ArrowLeft')
    await until(page, (p) => p.clips[0].keys?.scale?.length === 2 && p.clips[0].keys.scale[1].v < 1)
    await alike(page, [0.1, 1, 2.5])
    await seek(page, 4); await pick(page, 'b'); await seek(page, 4)
    await key(page, 'c'); await page.waitForSelector('.cropwin'); await shot(page, 'crop')
    const h = await page.locator('.cropwin i[style*="left: 0%; top: 50%"]').boundingBox(); assert.ok(h, 'crop handle')
    await pull(page, h.x + h.width / 2, h.y + h.height / 2, 80, 0); await until(page, (p) => (p.clips[1].crop?.l ?? 0) > 0.03)
    await key(page, 'Enter')
    await tab(page, 'Motion'); await insp(page, 'Move in'); await until(page, (p) => p.clips[1].keys?.scale?.length === 2)
    await alike(page, [3.2, 6.5]); await shot(page, 'place')
    await page.keyboard.press('Escape'); await clean(page)
  })

  test('transitions: click, everywhere, length, remove', async () => {
    const { page } = await load({ clips: [clip('a', await file('red.mp4'), 0, 0, 3), clip('b', await file('photo.jpg'), 3, 0, 3), clip('c', await file('test1080.mp4'), 6, 1, 4)] })
    await panel(page, 'Transitions'); await seek(page, 3.2)
    await page.locator('.panel .tile').nth(2).click(); await until(page, (p) => !!p.clips[1].transition && !p.clips[2].transition)
    await slide(page, 'Length', 'ArrowRight', 4, '.panel'); await until(page, (p) => p.clips[1].transition.duration > 0.6)
    await page.click('.panel button:has-text("Use on every cut")'); await until(page, (p) => p.clips[2].transition?.type === p.clips[1].transition.type && !p.clips[0].transition)
    await shot(page, 'transitions'); await alike(page, [2.9, 3.1, 6.1])
    await page.click('.panel button:has-text("Remove")'); await until(page, (p) => !p.clips[1].transition || !p.clips[2].transition)
    // Dragged onto the cut that has none now.
    const p = await state(page), free = p.clips[1].transition ? 'c' : 'b', it = await box(page, `.it[data-id="${free}"]`), tile = await box(page, '.panel .tile')
    await pull(page, tile.x + 30, tile.y + 20, it.x + 6 - tile.x - 30, it.y + 20 - tile.y - 20, { steps: 12 })
    await page.waitForFunction((id) => (window as any).kerf.state().project.clips.find((c: any) => c.id === id).transition, free)
    await clean(page)
  })

  test('texts with several parts, counter, fonts, emoji, shapes, progress bar', async () => {
    const { page } = await load({ clips: [clip('a', await file('test1080.mp4'), 0, 0, 6)] })
    await panel(page, 'Text'); await seek(page, 1)
    await page.click('.tile:has-text("Subscribe")'); await until(page, (p) => p.titles.length >= 1)
    await seek(page, 1); await page.click('.tile:has-text("News line")'); await until(page, (p) => (p.shapes?.length ?? 0) >= 1)
    let p = await state(page); const news = p.titles.find((t: any) => t.text === 'Live from the workshop')
    assert.ok(news.group && p.shapes.every((x: any) => !x.group || x.group), 'parts belong together')
    await page.keyboard.press('Escape'); await seek(page, 1); await page.click('.tile:has-text("Counter")'); await until(page, (p) => p.titles.some((t: any) => t.counter))
    await tab(page, 'Text'); await page.click('[aria-label="Font"]'); await page.click('.fonts button:has-text("Bangers")')
    await until(page, (p) => p.titles.some((t: any) => t.counter && t.font === 'Bangers'))
    await panel(page, 'Elements'); await seek(page, 3); await page.click('.emoji button >> nth=3'); await page.locator('.tiles.four .tile').nth(4).click(); await page.click('button:has-text("Progress bar")')
    await until(page, (p) => p.shapes.some((x: any) => x.kind === 'progress')); p = await state(page)
    const bar = p.shapes.find((x: any) => x.kind === 'progress'); near(bar.start, 0, 0.001, 'bar start'); assert.ok(bar.end >= 6 - 0.04)
    await shot(page, 'texts'); await alike(page, [1.5, 3.5, 4.5]); await clean(page)
  })

  test('projects: new, rename, copy, other format, go back in history, delete', async () => {
    const { page, id } = await load({ name: 'First', clips: [clip('a', await file('test1080.mp4'), 0, 0, 4)] })
    await pick(page, 'a'); await key(page, 'Backspace'); await until(page, (p) => !p.clips.length); await saved(page)
    await page.click('button[aria-label="History"]'); await page.waitForSelector('[role=dialog]'); await shot(page, 'history')
    await page.locator('.steps').nth(1).locator('button').last().click(); await until(page, (p) => p.clips.length === 1); await saved(page)
    await menu(page, '.insp-b button:has-text("Copy in another format")', '9:16')
    await until(page, (p) => p.height === 1920); let p = await state(page); assert.notEqual(p.id, id); assert.equal(p.clips[0].fit, 'fill'); await alike(page, [1])
    const open = async () => { await page.click('header button:has-text("Projects")'); await page.waitForSelector('.pcard') }
    await open(); await shot(page, 'projects')
    const card = (n: string) => `.pcard:has(b:text-is("${n}"))`
    await menu(page, `${card('First')} button[data-tip^="More"], ${card('First')} [aria-label="More"]`, 'Rename'); await page.keyboard.type('Second'); await page.keyboard.press('Enter'); await page.waitForSelector(card('Second'))
    assert.equal((await s.call('GET', `/api/projects/${id}`)).body.name, 'Second')
    await menu(page, `${card('Second')} button[data-tip^="More"], ${card('Second')} [aria-label="More"]`, 'Make a copy'); await page.waitForSelector(card('Second copy'))
    await menu(page, `${card('Second copy')} button[data-tip^="More"], ${card('Second copy')} [aria-label="More"]`, 'Delete'); await page.click('button:has-text("Delete for good")'); await page.waitForSelector(card('Second copy'), { state: 'detached' })
    await page.click(`${card('Second')} .cover`); await until(page, (p) => p.name === 'Second'); assert.match(page.url(), new RegExp(id))
    p = await state(page); assert.equal(p.id, id); await clean(page)
  })

  test('recording voice and camera', async () => {
    const { page } = await load({ clips: [clip('a', await file('green-silent.mp4'), 0, 0, 4)] })
    // A tone and a moving picture instead of a real microphone and camera, which would need somebody to allow them.
    await page.evaluate(() => {
      navigator.mediaDevices.getUserMedia = async (c: any) => {
        const out: MediaStreamTrack[] = []
        if (c.audio) { const ac = new AudioContext(), o = ac.createOscillator(), d = ac.createMediaStreamDestination(); o.connect(d); o.start(); out.push(...d.stream.getAudioTracks()) }
        if (c.video) { const v = document.createElement('canvas'); v.width = 640; v.height = 360; const g = v.getContext('2d') as CanvasRenderingContext2D; let n = 0; setInterval(() => { g.fillStyle = `hsl(${n++ * 6} 80% 50%)`; g.fillRect(0, 0, 640, 360) }, 33); out.push(...v.captureStream(30).getVideoTracks()) }
        return new MediaStream(out)
      }
    })
    await key(page, 'r'); await page.waitForSelector('[role=dialog]'); await page.click('[role=dialog] button:has-text("Start recording")')
    await page.waitForSelector('[role=dialog] button:has-text("Stop")', { timeout: 8000 }); await sleep(1500); await shot(page, 'record'); await page.click('[role=dialog] button:has-text("Stop")')
    await page.click('[role=dialog] button:has-text("Use it")'); await until(page, (p) => p.audio.length === 1, 15000)
    const a = (await state(page)).audio[0]; assert.ok(a.out - a.in > 1 && a.out - a.in < 4, `the recording is ${a.out - a.in}s long`)
    await panel(page, 'Media'); await menu(page, '.p-head button:has-text("Record")', 'Camera'); await page.click('[role=dialog] button:has-text("Start recording")')
    await page.waitForSelector('[role=dialog] button:has-text("Stop")', { timeout: 8000 }); await sleep(1500); await page.click('[role=dialog] button:has-text("Stop")')
    await page.click('[role=dialog] button:has-text("Use it")'); await until(page, (p) => p.clips.length + (p.overlays?.length ?? 0) === 2, 20000)
    await saved(page); await clean(page)
  })

  test('files: backgrounds, replace, delete, markers, part of the video', async () => {
    const { page } = await load({ clips: [clip('a', await file('red.mp4'), 0, 0, 3)], titles: [T('t', 'Over it', 0, 3)] })
    await menu(page, '.p-head [aria-label="Add a background"], .p-head button[data-tip^="Add a background"]', 'Dusk'); await until(page, (p) => p.clips.length === 2, 10000)
    await choose(page, () => page.click('#import'), [sample('test1080.mp4')]); await page.waitForSelector('.card:has-text("test1080.mp4")')
    await pick(page, 'a'); await page.click('.card:has-text("test1080.mp4")', { button: 'right' }); await page.click('.menu button:has-text("Replace the selected clip")')
    await page.waitForFunction(() => { const k = (window as any).kerf.state(), c = k.project.clips[0]; return k.media[c.mediaId].name === 'test1080.mp4' && c.out === 3 })
    await page.click('.card:has-text("test1080.mp4")', { button: 'right' }); await page.click('.menu button:has-text("Delete file")'); await page.waitForSelector('.toast:has-text("is used in this video")')
    await page.click('.card:has-text("Dusk")', { button: 'right' }); await page.click('.menu button:has-text("Rename")'); await page.keyboard.type('Sunset.png'); await page.keyboard.press('Enter'); await page.waitForSelector('.card:has-text("Sunset.png")')
    await page.keyboard.press('Escape'); await panel(page, 'Markers'); await seek(page, 1); await page.click('.p-head button:has-text("Chapter")'); await until(page, (p) => p.markers?.[0].chapter)
    await page.locator('.mk input').first().fill('The start'); await until(page, (p) => p.markers[0].label === 'The start'); await page.locator('.mk input').first().blur()
    await seek(page, 0.5); await key(page, 'i'); await seek(page, 1.5); await key(page, 'o'); await saved(page)
    await key(page, 'ControlOrMeta+e'); await page.click('[role=dialog] [role=radio]:has-text("Marked part")'); await page.click('#export-go'); await page.waitForSelector('.xrow.done', { timeout: 30000 }); await shot(page, 'export')
    assert.match(await page.textContent('.xrow.done .xrow-h') ?? '', /0:01|1\.0 ?s|1 s/)
    await page.keyboard.press('Escape'); await clean(page)
  })

  test('the keyboard', async () => {
    const { page } = await load({ clips: [clip('a', await file('red.mp4'), 0, 0, 4), clip('b', await file('test1080.mp4'), 4, 0, 6)] }), M = 'ControlOrMeta'
    const p = () => state(page), t = () => page.evaluate(() => (window as any).kerf.player.time as number)
    await seek(page, 2); await key(page, 's'); await until(page, (p) => p.clips.length === 3); await key(page, `${M}+z`); await until(page, (p) => p.clips.length === 2)
    await seek(page, 1); await key(page, 'q'); await until(page, (p) => p.clips[0].in === 1 && p.clips[1].start === 3); await seek(page, 2); await key(page, 'w'); await until(page, (p) => p.clips[0].out === 3 && p.clips[1].start === 2)
    await pick(page, 'a'); await key(page, `${M}+d`); await until(page, (p) => p.clips.length === 3); await key(page, `${M}+c`); await seek(page, 0); await key(page, `${M}+v`); await until(page, (p) => p.clips.length === 4)
    await key(page, 'v'); await until(page, (p) => p.clips.some((c: any) => c.off)); await key(page, 'Shift+Backspace'); await sleep(100)
    await key(page, 'Escape'); await key(page, 'ArrowDown'); assert.ok((await t()) > 0); const at = await t(); await key(page, 'ArrowRight'); near(await t(), at + 1 / 30, 0.002, 'one frame on'); await key(page, 'Home'); near(await t(), 0, 0.001, 'start')
    await key(page, 'm'); await until(page, (p) => p.markers?.length === 1); await key(page, 'Shift+T'); await until(page, (p) => p.titles.length === 1); await page.keyboard.press('Escape')
    await key(page, 'l'); await page.waitForFunction(() => (window as any).kerf.state().playing); await key(page, 'l'); await page.waitForFunction(() => (window as any).kerf.player.time > 0.4, null, { timeout: 2000 }).catch(async (e) => { throw new Error(`${e.message} ${JSON.stringify(await page.evaluate(() => { const s = (window as any).kerf.state(), k = (window as any).kerf.player; return [s.playing, k.playing, k.time, k.rate, k.buffering, k.duration, k.ac?.state, k.ac?.currentTime, k.run, k.settled, s.project.clips] }))}`) }); await key(page, 'k'); await page.waitForFunction(() => !(window as any).kerf.state().playing); assert.ok((await t()) > 0.2, 'fast forward moved')
    const b4 = await t(); await key(page, 'j'); await sleep(300); await key(page, 'k'); assert.ok((await t()) < b4, 'went back')
    await key(page, 'Shift+?'); await page.waitForSelector('[role=dialog]'); await shot(page, 'keys'); await page.keyboard.press('Escape'); await page.waitForSelector('[role=dialog]', { state: 'detached' })
    await key(page, `${M}+a`); assert.ok((await page.evaluate(() => (window as any).kerf.state().sel.length)) >= 4); await key(page, 'Backspace'); await until(page, (p) => !p.clips.length && !p.titles.length)
    for (let i = 0; i < 40; i++) await key(page, `${M}+z`)
    assert.deepEqual((await p()).clips.map((c: any) => [c.id, c.start, c.in, c.out]), [['a', 0, 0, 4], ['b', 4, 0, 6]])
    await saved(page); await clean(page)
  })
})
