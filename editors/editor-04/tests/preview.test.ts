import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { after, before, describe, it } from 'node:test'
import type { Browser, Page } from 'playwright-core'
import { launch, open } from './browser.ts'
import { clip, makeFiles, project, Server } from './helper.ts'

// The preview is drawn by the browser, the export by the server. Both must look the same.
const s = new Server()
let b: Browser
const m: Record<string, any> = {}
const OUT = process.env.KEEP ?? fs.mkdtempSync(path.join(os.tmpdir(), 'kerf-preview-'))
before(async () => {
  makeFiles()
  await s.start()
  b = await launch()
  for (const f of ['test1080.mp4', 'photo.jpg', 'alpha.png', 'green-silent.mp4', 'phone-rotated.mp4', 'hdr.mov', 'count.mp4', 'odd.webm']) { const r = await s.upload(f); assert.equal(r.status, 201); m[f] = r.body }
})
after(async () => { await b?.close(); await s.end(); if (!process.env.KEEP) fs.rmSync(OUT, { recursive: true, force: true }) })

const W = 960, H = 540
/** Mean difference of a picture and the largest difference of a small area, in 0..255. */
function compare(a: string, c: string): [number, number] {
  const px = (f: string, w: number, h: number) => execFileSync('ffmpeg', ['-v', 'error', '-i', f, '-vf', `scale=${w}:${h}:flags=area`, '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'], { maxBuffer: 2 ** 28 })
  const x = px(a, W / 12, H / 12), y = px(c, W / 12, H / 12)
  let sum = 0, max = 0
  for (let i = 0; i < x.length; i++) { const d = Math.abs(x[i] - y[i]); sum += d; if (d > max) max = d }
  return [sum / x.length, max]
}
async function shot(page: Page, t: number, file: string) {
  await page.evaluate(async (t) => {
    const p = (window as any).kerf.player
    p.seek(t, true)
    const end = performance.now() + 8000
    await new Promise((r) => setTimeout(r, 30))
    while ((!p.settled || !p.fontsReady()) && performance.now() < end) await new Promise((r) => setTimeout(r, 20))
    if (!p.settled || !p.fontsReady()) throw new Error(`no picture at ${t}`)
  }, t)
  const data = await page.evaluate(() => (window as any).kerf.shot()) as string
  fs.writeFileSync(file, Buffer.from(data.split(',')[1], 'base64'))
}
async function same(name: string, proj: any, times: number[], mean = 1.6, max = 24, query = '', before = '') {
  const p = await s.call('POST', '/api/projects', project({ width: W, height: H, ...proj }))
  assert.equal(p.status, 201, JSON.stringify(p.body))
  const page = await open(b, `${s.base}/?project=${p.body.id}${query}`, undefined, before)
  await page.waitForFunction(() => (window as any).kerf?.player?.composer)
  const bad: string[] = []
  for (const t of times) {
    const a = path.join(OUT, `${name}-${t}-preview.png`), e = path.join(OUT, `${name}-${t}-export.png`)
    await shot(page, t, a)
    const r = await fetch(`${s.base}/api/projects/${p.body.id}/frame?t=${t}`)
    assert.equal(r.status, 200)
    fs.writeFileSync(e, Buffer.from(await r.arrayBuffer()))
    const [me, mx] = compare(a, e)
    if (process.env.KEEP) console.log(name, t, me.toFixed(2), mx)
    if (me > mean || mx > max) bad.push(`${name} at ${t}s: mean ${me.toFixed(2)}, max ${mx}`)
  }
  assert.deepEqual(page.errors, [])
  await page.close()
  assert.deepEqual(bad, [])
}

describe('preview and export look the same', { concurrency: 4 }, () => {
  it('plain clips, images and formats', () => same('plain', { clips: [clip(m['test1080.mp4'].id, 0, 1, 3), clip(m['photo.jpg'].id, 2, 0, 1), clip(m['alpha.png'].id, 3, 0, 1), clip(m['phone-rotated.mp4'].id, 4, 0, 1), clip(m['hdr.mov'].id, 5, 0, 1), clip(m['odd.webm'].id, 6, 0, 1), clip(m['green-silent.mp4'].id, 7, 0, 1, { fadeIn: 1 })] }, [0.5, 1.9, 2.5, 3.5, 4.5, 5.5, 6.5, 7.5], 2.2, 34))
  it('colour, keying and effects', () => {
    const v = m['test1080.mp4'].id, o = (i: number, x: any) => clip(v, i, 1, 2, x)
    const list = [{ grade: { exposure: 20, contrast: 30, saturation: 20, temperature: 30 } }, { look: { id: 'tealorange', amount: 1 } }, { look: { id: 'noir', amount: 0.7 }, grade: { curve: [{ x: 0, y: 0 }, { x: 0.3, y: 0.5 }, { x: 1, y: 1 }] } }, { chroma: { color: '#00ff00', similarity: 0.3, smoothness: 0.2, spill: 0.5 } }, ...['blur', 'sharpen', 'glow', 'vignette', 'vhs', 'rgb', 'pixelate', 'tilt', 'mirror', 'glitch', 'grain'].map((type) => ({ fx: [{ type, amount: 0.6 }] }))]
    return same('colour', { clips: list.map((x, i) => o(i, x)) }, list.map((_, i) => i + 0.5), 2.4, 40)
  })
  it('placing, masks, backdrops and blending', () => {
    const v = m['test1080.mp4'].id, ph = m['photo.jpg'].id
    const list = [{ scale: 0.5, x: 0.3, y: 0.4, rotation: 20, radius: 0.3, borderWidth: 0.01, shadow: 0.8 }, { crop: { l: 0.2, t: 0.1, r: 0.1, b: 0.3 }, fit: 'fill', flipX: true }, { mask: { shape: 'ellipse', x: 0.5, y: 0.5, w: 0.5, h: 0.7, feather: 0.3 } }, { mask: { shape: 'linear', x: 0.5, y: 0.5, w: 1, h: 1, feather: 0.2, rotation: 30 } }, { opacity: 0.4 }, { mask: { shape: 'heart', x: 0.5, y: 0.5, w: 0.5, h: 0.7, feather: 0, invert: true } }]
    return same('place', { background: '#224466', clips: [...list.map((x, i) => clip(v, i, 1, 2, x)), clip(m['phone-rotated.mp4'].id, 6, 0, 1, { backdrop: 'blur' })], overlays: ['multiply', 'screen', 'overlay'].map((blend, i) => ({ ...clip(ph, 4.02 + i * 0.3, 0, 0.3, { blend, scale: 0.5 }), track: 1 })) }, [0.5, 1.5, 2.5, 3.5, 4.1, 4.4, 4.7, 5.5, 6.5], 2.4, 40)
  })
  it('titles, shapes and captions', () => {
    const t = (i: number, x: any) => ({ id: `t${i}`, text: `Title number ${i}`, start: i, end: i + 1, x: 0.5, y: 0.5, size: 0.12, color: '#ffffff', track: 2, ...x })
    return same('text', {
      background: '#305040',
      titles: [t(0, {}), t(1, { font: 'Playfair Display', weight: 900, rotation: -8, color2: '#ff8800', strokeWidth: 0.04, strokeColor: '#000000' }), t(2, { font: 'Bebas Neue', upper: true, letterSpacing: 0.1, bgColor: '#ff3300', bgOpacity: 1, bgPad: 0.3, bgRadius: 0.2, bgMode: 'line', text: 'Two lines\nof text' }), t(3, { font: 'Caveat', shadowOpacity: 0.8, glow: 0.6, animIn: { type: 'letters', duration: 0.8 } }), t(4, { text: '{n} views', counter: { from: 0, to: 12345, decimals: 0 } }), t(5, { text: 'A much longer title that has to be wrapped into several lines', width: 0.5, align: 'left', scale: 1.2, animLoop: { type: 'pulse', duration: 1 } })],
      shapes: ['rect', 'star', 'bubble', 'arrow', 'curve', 'progress'].map((kind, i) => ({ id: `s${i}`, kind, start: i, end: i + 1, track: 1, x: 0.3, y: 0.3, w: 0.3, h: 0.3, fill: '#ffcc00', stroke: '#ffffff', strokeWidth: 0.01, radius: 0.2, shadow: 0.5 })),
      captions: { items: [{ id: 'k', start: 0, end: 6, text: 'These are the captions now' }], style: { mode: 'box', active: '#22cc88', strokeWidth: 0.1, strokeColor: '#000000' } },
    }, [0.5, 1.5, 2.5, 3.3, 3.9, 4.3, 5.5], 2, 45)
  })
  it('transitions and adjustment layers', () => {
    const types = ['dissolve', 'wipeLeft', 'circleOpen', 'pushUp', 'zoomIn', 'whipLeft', 'spin', 'burn', 'clock', 'blinds']
    return same('trans', { clips: types.map((type, i) => clip(m[i % 2 ? 'photo.jpg' : 'test1080.mp4'].id, i, i % 2 ? 0 : 2, i % 2 ? 1 : 3, i ? { transition: { type, duration: 0.6 } } : {})), effects: [{ id: 'e', start: 8, end: 10, track: 1, look: { id: 'noir', amount: 1 }, fx: [{ type: 'vignette', amount: 0.5 }] }] }, types.slice(1).map((_, i) => i + 1.1).concat([0.8, 8.9]), 2.6, 46)
  })
  it('speed and reverse', () => same('speed', { clips: [clip(m['count.mp4'].id, 0, 0, 3, { speed: 2 }), clip(m['count.mp4'].id, 1.5, 0, 3, { reverse: true }), clip(m['count.mp4'].id, 4.5, 0, 3, { speedCurve: [{ x: 0, s: 1 }, { x: 0.5, s: 3 }, { x: 1, s: 1 }] })] }, [0.5, 1.2, 1.7, 3, 4.4, 4.8, 5.4], 4.1, 8))
  it('without a video decoder', () => same('noDecoder', { clips: [clip(m['test1080.mp4'].id, 0, 1, 3)] }, [0.5, 1.5], 3, 40, '&decoder=img'))
  it('without filters and letter spacing', () => same('oldCanvas', { clips: [clip(m['test1080.mp4'].id, 0, 1, 3, { fx: [{ type: 'blur', amount: 0.5 }] }), clip(m['phone-rotated.mp4'].id, 2, 0, 1, { backdrop: 'blur' })], titles: [{ id: 't', text: 'Wide letters 😍', start: 0, end: 3, x: 0.5, y: 0.5, size: 0.1, color: '#ffffff', letterSpacing: 0.3, animOut: { type: 'fade', duration: 0.3 } }] }, [0.5, 2.5], 3, 62, '', 'delete CanvasRenderingContext2D.prototype.filter; delete CanvasRenderingContext2D.prototype.letterSpacing'))
  it('without a graphics card', () => same('noGpu', { clips: [clip(m['test1080.mp4'].id, 0, 1, 3, { look: { id: 'gold', amount: 1 }, fx: [{ type: 'sharpen', amount: 0.6 }] })] }, [0.5], 2.4, 40, '&pixels=cpu'))
})
