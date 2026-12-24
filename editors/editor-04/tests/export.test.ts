import assert from 'node:assert/strict'
import fs from 'node:fs'
import { after, before, describe, it } from 'node:test'
import { clip, frames, makeFiles, near, probe, project, rms, Server, sleep, sound } from './helper.ts'

makeFiles()
const s = new Server(), m: Record<string, any> = {}
before(async () => {
  await s.start()
  await Promise.all(['count.mp4', 'red.mp4', 'green-silent.mp4', 'flash.mp4', 'phone-rotated.mp4', 'vfr.mp4', 'picture.png', 'tone.wav', 'test1080.mp4', 'hdr.mov', 'alpha.png', 'truncated-usable.mp4', 'odd.webm', 'photo-turned.jpg'].map(async (n) => { const r = await s.upload(n); assert.equal(r.status, 201, n); m[n] = r.body }))
})
after(() => s.end())

describe('exports', { concurrency: 4 }, () => {
  it('uses exactly the right frames', async () => {
    // two parts of the counting video, with a gap of 0.5 s
    const f = await s.export(project({ clips: [clip(m['count.mp4'].id, 0, 1, 2), clip(m['count.mp4'].id, 1.5, 0.5, 3)] }))
    const p = probe(f), v = p.streams.find((x: any) => x.codec_type === 'video'), a = p.streams.find((x: any) => x.codec_type === 'audio')
    assert.equal(v.codec_name, 'h264'); assert.equal(a.codec_name, 'aac'); assert.equal(v.r_frame_rate, '30/1'); assert.equal(v.avg_frame_rate, '30/1')
    assert.equal(Number(v.nb_read_frames), 120); assert.equal(Number(v.start_time), 0)
    const got = frames(f, 8, 8), want = (i: number) => (i < 30 ? 30 + i : i < 45 ? null : 15 + i - 45)
    got.forEach((b, i) => { const n = want(i), g = b[96]; if (n === null) assert.ok(g < 6, `frame ${i} should be black, is ${g}`); else assert.ok(Math.abs(g - (2 * n * 255) / 219) < 3.2, `frame ${i}: shows ${(g * 219) / 510}, expected ${n}`) })
  })
  it('cuts files of every kind at the right picture and the right sound', async () => {
    const parts = [[1.5, 3.5], [5.2, 7.2], [0.1, 0.6], [3.95, 4.95]]
    await Promise.all(['code.mp4', 'code.ts', 'code.mts', 'code.mpg', 'code.vob', 'code.mxf', 'code.avi', 'late-sound.ts'].map(async (n) => {
      const { body } = await s.upload(n)
      assert.ok(Math.abs(body.duration - (n === 'late-sound.ts' ? 9.5 : 9)) < 0.05, `${n} is ${body.duration} s long`); assert.equal(body.fps, 30, n)
      let at = 0
      const f = await s.export(project({ clips: parts.map(([a, b]) => { at += b - a; return clip(body.id, at - (b - a), a, b) }) })), v = frames(f, 10, 1), a = sound(f)
      const code = (b: Buffer) => { let x = 0; for (let i = 0; i < 10; i++) if (b[i * 3] > 128) x += 2 ** i; return x }
      let t = 0
      for (const [p, q] of parts) {
        // Some of these files begin with a little silence, or a picture that is shown late: at most one frame.
        const off = Array.from({ length: Math.round((q - p) * 30) }, (_, k) => code(v[Math.round(t * 30) + k]) - Math.floor(p * 30 + k + 0.05))
        assert.ok(off.every((x) => (n === 'code.mp4' || n === 'code.mxf' ? x === 0 : x === 0 || x === -1)), `${n}, part from ${p}: ${off}`)
        const late = n === 'late-sound.ts' ? 0.5 : 0
        for (let b = Math.ceil(p - late) + late; b < q - 0.1; b++) { let k = Math.max(0, Math.round((t + b - p - 0.03) * 48000)); while (Math.abs(a[k]) < 0.15) k++; assert.ok(Math.abs(k / 48000 - (t + b - p)) < 0.034, `${n}: the beep at ${b} s is at ${k / 48000}, not ${t + b - p}`) }
        t += q - p
      }
    }))
  })
  it('keeps sound and picture together over many pieces', async () => {
    const c = Array.from({ length: 5 }, (_, i) => clip(m['flash.mp4'].id, i * 3, 1, 4))
    const f = await s.export(project({ clips: c })), v = frames(f, 4, 4), a = sound(f)
    assert.equal(v.length, 450)
    for (let t = 0; t < 15; t++) {
      const i = v.findIndex((b, k) => k >= t * 30 - 5 && b[24] > 128)
      assert.equal(i, t * 30, `flash ${t}`)
      let k = Math.max(0, Math.round((t - 0.1) * 48000)); while (Math.abs(a[k]) < 0.15) k++
      assert.ok(Math.abs(k / 48000 - t) < 0.012, `beep ${t} is at ${k / 48000}`)
    }
  })
  it('fades picture and sound, and applies volume', async () => {
    const f = await s.export(project({ clips: [clip(m['red.mp4'].id, 0, 0, 4, { fadeIn: 2, fadeOut: 1 })], audio: [] }))
    const v = frames(f, 4, 4), a = sound(f)
    assert.ok(v[0][24] < 8); assert.ok(near(v[30].subarray(24), [127, 0, 0], 14), `${[...v[30].subarray(24, 27)]}`); assert.ok(near(v[75].subarray(24), [254, 0, 0], 8), `${[...v[75].subarray(24, 27)]}`); assert.ok(v[118][24] < 30)
    const full = rms(a, 2.2, 2.8)
    assert.ok(Math.abs(rms(a, 0.95, 1.05) / full - 0.5) < 0.06); assert.ok(rms(a, 0, 0.05) / full < 0.05); assert.ok(rms(a, 3.95, 4) / full < 0.08)
    const g = await s.export(project({ audio: [clip(m['tone.wav'].id, 0, 0, 2, { volume: 2 }), clip(m['tone.wav'].id, 2, 0, 2, { volume: 0.5 })] })), b = sound(g)
    assert.ok(Math.abs(rms(b, 0.5, 1.5) / rms(b, 2.5, 3.5) - 4) < 0.1)
    assert.ok(frames(g, 4, 4).every((x) => x[24] < 4))
  })
  it('fits pictures without cropping', async () => {
    const f = await s.export(project({ width: 1280, height: 720, clips: [clip(m['phone-rotated.mp4'].id, 0, 0, 1), clip(m['picture.png'].id, 1, 0, 1), clip(m['green-silent.mp4'].id, 2, 0, 1)] }))
    const v = frames(f, 1280, 720), px = (i: number, x: number, y: number) => [...v[i].subarray((y * 1280 + x) * 3, (y * 1280 + x) * 3 + 3)]
    const blue = px(15, 640, 360); assert.ok(blue[2] > 200 && blue[0] < 40)
    const span = (i: number, on: (c: number[]) => boolean) => { let a = 0, b = 1279; while (!on(px(i, a, 360))) a++; while (!on(px(i, b, 360))) b--; return [a, b] }
    assert.ok(near(span(15, (c) => c[2] > 100), [438, 842], 1))    // 405 px wide, centred
    assert.deepEqual(span(45, (c) => c[2] > 100), [160, 1119])                                  // 4:3 in 16:9
    assert.ok(near(px(45, 640, 360), [0x33, 0x66, 0xcc], 4)); assert.ok(near(px(75, 640, 360), [0, 255, 0], 8), `${px(75, 640, 360)}`)
    assert.ok(px(45, 80, 360).every((c) => c < 4)); assert.ok(px(45, 640, 2)[2] > 180)
  })
  it('shows the frame that is on screen in files with a changing frame rate', async () => {
    const f = await s.export(project({ clips: [clip(m['vfr.mp4'].id, 0, 5, 12)] })), v = frames(f, 4, 4)
    const change = v.findIndex((b) => b[26] > 128)
    assert.ok(Math.abs(change - 150) <= 1, `changes at frame ${change}`)
    assert.ok(v[0][24] > 200)
  })
  it('places titles', async () => {
    const f = await s.export(project({ width: 1280, height: 720, clips: [clip(m['green-silent.mp4'].id, 0, 0, 4)], titles: [{ id: 't', text: 'Hello', start: 1, end: 2, x: 0.25, y: 0.7, size: 0.1, color: '#ff0000' }] }))
    const v = frames(f, 1280, 720)
    const box = (b: Buffer) => { let x0 = 1e9, x1 = -1, y0 = 1e9, y1 = -1; for (let y = 0; y < 720; y++) for (let x = 0; x < 1280; x++) if (b[(y * 1280 + x) * 3] > 128) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y) } return [x0, x1, y0, y1] }
    assert.equal(box(v[29])[1], -1); assert.equal(box(v[60])[1], -1)
    for (const i of [30, 45, 59]) {
      const [x0, x1, y0, y1] = box(v[i])
      assert.ok(Math.abs((x0 + x1) / 2 - 320) < 6, `x centre ${(x0 + x1) / 2}`); assert.ok(Math.abs((y0 + y1) / 2 - 504) < 6, `y centre ${(y0 + y1) / 2}`)
      assert.ok(y1 - y0 > 45 && y1 - y0 < 80, `height ${y1 - y0}`)
    }
  })
  it('writes other frame rates and sizes', async () => {
    for (const [fps, text] of [[23.976, '24000/1001'], [60, '60/1'], [29.97, '30000/1001'], [25, '25/1']] as const) {
      const f = await s.export(project({ width: 608, height: 1080, fps, clips: [clip(m['test1080.mp4'].id, 0, 0, 5)] })), v = probe(f).streams[0]
      assert.equal(v.r_frame_rate, text); assert.equal(v.avg_frame_rate, text); assert.equal(v.width, 608); assert.equal(v.height, 1080)
      assert.ok(Math.abs(Number(v.nb_read_frames) - 5 * fps) <= 1); assert.ok(Math.abs(Number(v.duration) - 5) < 0.05)
    }
  })
  it('renders everything else without failing', async () => {
    const [A, B, C] = [m['test1080.mp4'].id, m['hdr.mov'].id, m['odd.webm'].id]
    const kinds = ['dissolve', 'wipeLeft', 'burn', 'whipLeft', 'clock', 'glitch', 'blur']
    const f = await s.export(project({
      clips: kinds.map((type, i) => clip(i % 2 ? B : A, i, i % 2 ? 0.4 : 1, i % 2 ? 1.4 : 2, { transition: { type, duration: 0.6 }, look: { id: 'tealorange', amount: 1 }, fx: [{ type: ['grain', 'vhs', 'glow', 'pixelate', 'oldfilm', 'tilt', 'leak'][i], amount: 0.6 }] })),
      overlays: [clip(C, 0.5, 0, 1.6, { track: 1, scale: 0.4, x: 0.8, y: 0.2, rotation: 8, radius: 0.3, borderWidth: 0.01, shadow: 0.8, chroma: { color: '#00ff00', similarity: 0.3, smoothness: 0.2, spill: 0.5 }, animIn: { type: 'pop', duration: 0.4 } }), clip(m['alpha.png'].id, 2, 0, 3, { track: 2, scale: 0.5, keys: { x: [{ t: 0, v: 0.2 }, { t: 3, v: 0.8, e: 'inOut' }] }, mask: { shape: 'ellipse', x: 0.5, y: 0.5, w: 0.8, h: 0.8, feather: 0.4 } }), clip(A, 3, 0, 4, { track: 3, scale: 0.3, x: 0.2, y: 0.8, speed: 2, reverse: true, blend: 'screen' })],
      effects: [{ id: 'e1', start: 1, end: 3, track: 4, look: { id: 'mono', amount: 1 }, fx: [{ type: 'vignette', amount: 0.8 }] }],
      shapes: [{ id: 's1', kind: 'star', start: 0, end: 4, track: 5, x: 0.5, y: 0.5, w: 0.2, h: 0.3, fill: '#ffcc00', animIn: { type: 'spin', duration: 0.5 } }],
      titles: [{ id: 't1', text: 'Letters 😀\nsecond line', start: 0, end: 5, x: 0.5, y: 0.5, size: 0.12, color: '#ffffff', font: 'Anton', strokeWidth: 0.05, animIn: { type: 'letters', duration: 1 }, animOut: { type: 'typewriter', duration: 1 } }],
      captions: { style: { mode: 'box', font: 'Poppins', bgColor: '#000000' }, items: [{ id: 'k1', start: 1, end: 4, text: 'one two three four' }] },
      audio: [clip(m['tone.wav'].id, 0, 0, 6, { duck: 1, role: 'music', fadeOut: 1 }), clip(m['test1080.mp4'].id, 1, 0, 4, { speed: 1.5, enhance: 1, denoise: 0.6, pan: -0.5, track: 1 })],
      markers: [{ id: 'm', time: 1, label: 'Hi' }],
    }))
    assert.equal(Number(probe(f).streams[0].nb_read_frames), 210)
  })
  it('exports the project as it was when the export started', async () => {
    const up = await s.upload('red.mp4', 'mine.mp4')
    const p = (await s.call('POST', '/api/projects', project({ clips: [clip(up.body.id, 0, 0, 4)] }))).body
    const e = (await s.call('POST', `/api/projects/${p.id}/exports`)).body
    assert.equal(e.projectId, p.id); assert.equal(e.error, null); assert.ok(['queued', 'running'].includes(e.status))
    assert.equal((await s.call('GET', `/api/exports/${e.id}/file`)).status, 409)
    assert.equal((await s.call('DELETE', `/api/projects/${p.id}`)).status, 204)
    assert.equal((await s.call('DELETE', `/api/media/${up.body.id}`)).status, 204)
    assert.equal((await s.call('GET', `/api/media/${up.body.id}/file`)).status, 404)
    const v = frames(await s.finish(e.id), 4, 4)
    assert.equal(v.length, 120); assert.ok(v.every((x) => x[24] > 200))
    assert.equal((await s.call('DELETE', `/api/exports/${e.id}`)).status, 409)
    for (let i = 0; i < 20 && fs.existsSync(`${s.dir}/media/${up.body.id}`); i++) await sleep(100)
    assert.ok(!fs.existsSync(`${s.dir}/media/${up.body.id}`), 'the files of deleted media go away')
  })
  it('can be cancelled', async () => {
    const p = (await s.call('POST', '/api/projects', project({ width: 1920, height: 1080, clips: [clip(m['picture.png'].id, 0, 0, 600)] }))).body
    const e = (await s.call('POST', `/api/projects/${p.id}/exports`)).body
    await sleep(500)
    const d = await s.call('DELETE', `/api/exports/${e.id}`)
    assert.equal(d.status, 200); assert.equal(d.body.status, 'cancelled')
    assert.equal((await s.call('DELETE', `/api/exports/${e.id}`)).status, 409)
    await sleep(300)
    assert.equal((await s.call('GET', `/api/exports/${e.id}`)).body.status, 'cancelled')
    assert.ok(!fs.existsSync(`${s.dir}/exports/${e.id}`))
  })
})
