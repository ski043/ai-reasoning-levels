import assert from 'node:assert/strict'
import fs from 'node:fs'
import http from 'node:http'
import { after, before, describe, it } from 'node:test'
import { clip, frames, makeFiles, movingWebp, probe, project, sample, Server, sleep } from './helper.ts'

makeFiles()
const s = new Server()
before(() => s.start())
after(() => s.end())
const isError = (r: { status: number; body: any }, status: number) => { assert.equal(r.status, status, JSON.stringify(r.body)); assert.equal(typeof r.body.error, 'string'); assert.ok(r.body.error.length > 5) }

describe('media', { concurrency: true }, () => {
  it('reads what people see', async () => {
    const want: Record<string, any[]> = {
      'phone-rotated.mp4': ['video', 1080, 1920, true, 3.03], 'green-silent.mp4': ['video', 640, 480, false, 4], 'red.mp4': ['video', 1280, 720, true, 4], 'tone.mp3': ['audio', null, null, true, 5], 'tone.wav': ['audio', null, null, true, 8],
      'photo-turned.jpg': ['image', 3024, 4032, false, null], 'picture.png': ['image', 800, 600, false, null], 'anim.gif': ['video', 320, 240, false, 2], 'hdr.mov': ['video', 1280, 720, false, 2],
    }
    await Promise.all(Object.entries(want).map(async ([n, [type, w, h, a, d]]) => {
      const { status, body } = await s.upload(n)
      assert.equal(status, 201, n); assert.equal(body.name, n)
      assert.deepEqual([body.type, body.width, body.height, body.hasAudio], [type, w, h, a], n)
      if (d === null) assert.equal(body.duration, null); else assert.ok(Math.abs(body.duration - d) < 0.1, `${n}: ${body.duration}`)
    }))
  })
  it('reads pictures that move and pictures made of lines', async () => {
    fs.writeFileSync(sample('moving.webp'), movingWebp())
    const w = (await s.upload('moving.webp', 'a/b\\c.webp')).body, l = (await s.upload('logo.svg')).body
    assert.deepEqual([w.type, w.width, w.height, w.duration, w.name], ['image', 320, 240, null, 'a/b\\c.webp']); assert.deepEqual([l.type, l.width, l.height], ['image', 100, 50])
    fs.writeFileSync(sample('tall.svg'), '<svg xmlns="http://www.w3.org/2000/svg" width="100%" viewBox="0 0 24 48"><rect width="24" height="48"/></svg>')
    const t = (await s.upload('tall.svg')).body; assert.deepEqual([t.width, t.height], [24, 48])
    for (const [m, t, n] of [[w, 'image/webp', 'moving.webp'], [l, 'image/svg+xml', 'logo.svg']]) { const r = await fetch(`${s.base}/api/media/${m.id}/file`); assert.equal(r.headers.get('content-type'), t); assert.ok(Buffer.from(await r.arrayBuffer()).equals(fs.readFileSync(sample(n)))) }
  })
  it('refuses files that cannot be used', async () => { for (const n of ['garbage.mp4', 'text.mp4', 'empty.mp4', 'truncated.mp4']) isError(await s.upload(n), 400) })
  it('returns the original file, also in parts', async () => {
    const { body } = await s.upload('red.mp4', 'Käse & "quotes".mp4'), raw = fs.readFileSync(sample('red.mp4')), url = `${s.base}/api/media/${body.id}/file`
    assert.equal(body.name, 'Käse & "quotes".mp4')
    const get = async (range?: string) => { const r = await fetch(url, { headers: range ? { range } : {} }); return { r, b: Buffer.from(await r.arrayBuffer()) } }
    const all = await get(); assert.equal(all.r.status, 200); assert.ok(all.b.equals(raw)); assert.equal(all.r.headers.get('accept-ranges'), 'bytes')
    const a = await get('bytes=100-199'); assert.equal(a.r.status, 206); assert.ok(a.b.equals(raw.subarray(100, 200))); assert.equal(a.r.headers.get('content-range'), `bytes 100-199/${raw.length}`)
    const b = await get('bytes=-50'); assert.ok(b.b.equals(raw.subarray(-50)))
    const c = await get(`bytes=${raw.length - 10}-`); assert.equal(c.b.length, 10)
    const d = await get(`bytes=${raw.length}-`); assert.equal(d.r.status, 416)
  })
  it('lists the oldest first and deletes', async () => {
    const a = (await s.upload('tone.mp3')).body, b = (await s.upload('picture.png')).body
    let ids = (await s.call('GET', '/api/media')).body.media.map((x: any) => x.id)
    assert.ok(ids.indexOf(a.id) >= 0 && ids.indexOf(a.id) < ids.indexOf(b.id))
    const p = (await s.call('POST', '/api/projects', project({ clips: [clip(b.id, 0, 0, 3)] }))).body
    isError(await s.call('DELETE', `/api/media/${b.id}`), 409)
    await s.call('DELETE', `/api/projects/${p.id}`)
    assert.equal((await s.call('DELETE', `/api/media/${b.id}`)).status, 204)
    isError(await s.call('DELETE', `/api/media/${b.id}`), 404)
    ids = (await s.call('GET', '/api/media')).body.media.map((x: any) => x.id)
    assert.ok(!ids.includes(b.id))
  })
})

describe('projects', { concurrency: true }, () => {
  it('saves every field and counts versions', async () => {
    const v = (await s.upload('red.mp4')).body
    const body = project({ clips: [clip(v.id, 0, 0.5, 2.25, { myField: { a: [1, 2] } })], future: 'yes', titles: [{ id: 't', text: 'Hé 😀', start: 0, end: 1, x: 0.5, y: 0.5, size: 0.1, color: '#abc123' }] })
    const a = await s.call('POST', '/api/projects', body)
    assert.equal(a.status, 201); assert.equal(a.body.version, 1); assert.ok(a.body.id)
    for (const [k, x] of Object.entries(body)) assert.deepEqual(a.body[k], x)
    const b = await s.call('PUT', `/api/projects/${a.body.id}`, { ...a.body, name: 'Two' })
    assert.equal(b.status, 200); assert.equal(b.body.version, 2); assert.equal(b.body.name, 'Two')
    isError(await s.call('PUT', `/api/projects/${a.body.id}`, { ...a.body, name: 'Old' }), 409)
    assert.deepEqual((await s.call('GET', `/api/projects/${a.body.id}`)).body, b.body)
    assert.ok((await s.call('GET', '/api/projects')).body.projects.some((x: any) => x.id === a.body.id))
    assert.equal((await s.call('DELETE', `/api/projects/${a.body.id}`)).status, 204)
    isError(await s.call('GET', `/api/projects/${a.body.id}`), 404)
    isError(await s.call('PUT', `/api/projects/${a.body.id}`, b.body), 404)
  })
  it('saves fields it does not understand, and shows the rest', async () => {
    const v = (await s.upload('red.mp4')).body, i = (await s.upload('picture.png')).body, junk = { a: [1] }
    const title = { id: 'same', text: 'x', start: 0, end: 1, x: 0.5, y: 0.5, size: 0.1, color: '#ffffff' }
    const odd = Object.fromEntries(['speed', 'scale', 'opacity', 'grade', 'look', 'fx', 'mask', 'crop', 'keys', 'transition', 'animIn', 'chroma', 'blend', 'speedCurve', 'gain', 'track', 'font', 'counter', 'weight', 'name', 'reverse', 'role', 'backdrop'].map((k, n) => [k, [junk, 'big', -5e9, null, [3], true][n % 6]]))
    for (const more of [
      { clips: [clip(v.id, 0, 0, 2, { id: 'same' }), clip(i.id, 2, 0, 1, { ...odd, id: 'b' })], audio: [clip(v.id, 0, 0, 1, { ...odd, id: 'same' })], titles: [{ ...title, ...odd }] },
      { clips: [clip(v.id, 0, 0, 2)], overlays: 5, shapes: [null, 'x', { id: 'q' }], effects: 'none', markers: { a: 1 }, captions: [1, 2], tracks: [1], background: 'blue', masterVolume: 'loud', bin: 7, folders: null },
      { clips: [clip(v.id, 0, 0, 2)], captions: { items: [{ id: 'k', start: 0, end: 1, text: 'Hi' }, 3], style: 'none' }, overlays: [clip(i.id, 0, 0, 1, { track: 'top' })], tracks: { main: { muted: 'yes' } } },
      { clips: [clip(v.id, 0, 0, 2, { transition: { type: 'nope', duration: 1 }, look: { id: 'nope', amount: 1 }, fx: [{ type: 'nope', amount: 1 }], animIn: { type: 'nope', duration: 1 }, blend: 'nope' })], shapes: [{ id: 'z', kind: 'nope', start: 0, end: 1, track: 1, x: 0.5, y: 0.5, w: 0.1, h: 0.1 }], titles: [{ ...title, font: 'nope' }] },
    ]) {
      const body = project(more), a = await s.call('POST', '/api/projects', body)
      assert.equal(a.status, 201, JSON.stringify(a.body))
      for (const [k, x] of Object.entries(body)) assert.deepEqual(a.body[k], JSON.parse(JSON.stringify(x)), k)
      const r = await fetch(`${s.base}/api/projects/${a.body.id}/frame?t=0.5&height=144`), b = Buffer.from(await r.arrayBuffer())
      assert.equal(r.status, 200, b.toString()); assert.equal(b.toString('latin1', 1, 4), 'PNG')
      const e = await s.call('POST', `/api/projects/${a.body.id}/exports`); assert.equal(e.status, 202)
      assert.ok(Number(probe(await s.finish(e.body.id)).streams[0].nb_read_frames) >= 60)
    }
    isError(await s.call('POST', '/api/projects', project({ overlays: [clip('nope', 0, 0, 1, { track: 1 })] })), 400)
  })
  it('lets only one of many savers win', async () => {
    const p = (await s.call('POST', '/api/projects', project())).body
    const r = await Promise.all(Array.from({ length: 20 }, (_, i) => s.call('PUT', `/api/projects/${p.id}`, { ...p, name: `n${i}` })))
    assert.equal(r.filter((x) => x.status === 200).length, 1); assert.equal(r.filter((x) => x.status === 409).length, 19)
    const w = r.find((x) => x.status === 200)?.body
    assert.deepEqual((await s.call('GET', `/api/projects/${p.id}`)).body, w); assert.equal(w.version, 2)
  })
  it('refuses projects that are not valid', async () => {
    const v = (await s.upload('red.mp4')).body, t = (await s.upload('tone.wav')).body, i = (await s.upload('picture.png')).body, q = (await s.upload('green-silent.mp4')).body
    const title = { id: 't', text: 'x', start: 0, end: 1, x: 0.5, y: 0.5, size: 0.1, color: '#ffffff' }
    const wrong: [string, any][] = [
      ['missing media', { clips: [clip('nope', 0, 0, 1)] }], ['after the end', { clips: [clip(v.id, 0, 0, 5)] }], ['before the start', { clips: [clip(v.id, 0, -1, 1)] }], ['out before in', { clips: [clip(v.id, 0, 2, 1)] }], ['empty range', { clips: [clip(v.id, 0, 1, 1)] }],
      ['overlap', { clips: [clip(v.id, 0, 0, 2), clip(v.id, 1.5, 0, 1)] }], ['overlap, other order', { clips: [clip(v.id, 1.5, 0, 1), clip(v.id, 0, 0, 2)] }], ['negative start', { clips: [clip(v.id, -1, 0, 1)] }], ['volume', { clips: [clip(v.id, 0, 0, 1, { volume: 2.5 })] }], ['negative volume', { clips: [clip(v.id, 0, 0, 1, { volume: -0.1 })] }], ['fade', { clips: [clip(v.id, 0, 0, 1, { fadeIn: -1 })] }],
      ['sound as a clip', { clips: [clip(t.id, 0, 0, 1)] }], ['image as sound', { audio: [clip(i.id, 0, 0, 1)] }], ['silent video as sound', { audio: [clip(q.id, 0, 0, 1)] }], ['image in', { clips: [clip(i.id, 0, 1, 2)] }],
      ['title order', { titles: [{ ...title, end: 0 }] }], ['title color', { titles: [{ ...title, color: 'red;' }] }], ['title text', { titles: [{ ...title, text: 5 }] }], ['title size', { titles: [{ ...title, size: 0 }] }],
      ['no clips', { clips: undefined }], ['clips type', { clips: {} }], ['width', { width: 0 }], ['width text', { width: '640' }], ['odd', { height: 361 }], ['fps', { fps: 0 }], ['name', { name: 5 }], ['same id', { titles: [title, title] }], ['number text', { clips: [clip(v.id, 0, 0, 1, { start: '0' })] }],
    ]
    for (const [n, o] of wrong) { const r = await s.call('POST', '/api/projects', project(o)); assert.equal(r.status, 400, `${n}: ${JSON.stringify(r.body)}`); assert.equal(typeof r.body.error, 'string') }
    const p = (await s.call('POST', '/api/projects', project({ clips: [clip(v.id, 0, 0, 4), clip(v.id, 4, 0, 1)], audio: [clip(t.id, 0, 0, 5), clip(t.id, 1, 0, 5), clip(v.id, 0, 0, 1)] }))).body
    assert.ok(p.id, JSON.stringify(p))
    isError(await s.call('PUT', `/api/projects/${p.id}`, { ...p, width: -4 }), 400)
    assert.equal((await s.call('GET', `/api/projects/${p.id}`)).body.version, 1)
    const r = await fetch(`${s.base}/api/projects`, { method: 'POST', body: '{nope' }); assert.equal(r.status, 400); assert.ok((await r.json()).error)
  })
  it('answers 404 for everything unknown', async () => {
    for (const [m, u] of [['GET', '/api/projects/x'], ['DELETE', '/api/projects/x'], ['GET', '/api/media/x/file'], ['DELETE', '/api/media/x'], ['GET', '/api/exports/x'], ['GET', '/api/exports/x/file'], ['DELETE', '/api/exports/x'], ['POST', '/api/projects/x/exports'], ['GET', '/api/what']]) isError(await s.call(m, u), 404)
    isError(await s.call('PUT', '/api/projects/x', project({ version: 1 })), 404)
    for (const path of ['//', '/assets/', '/%E0%A4%A', '/../package.json', '//api/media']) {
      const [status, body] = await new Promise<[number, string]>((ok, no) => { http.get({ port: s.port, path }, (r) => { let t = ''; r.on('data', (b) => { t += b }); r.on('end', () => ok([r.statusCode as number, t])) }).on('error', no) })
      assert.equal(status, 404, path); assert.ok(JSON.parse(body).error, path)
    }
  })
})

describe('preview', () => {
  it('cuts the same pieces on demand and in the background', async () => {
    const m = (await s.upload('count.mp4')).body, get = async (k: number, c = '') => Buffer.from(await (await fetch(`${s.base}/api/media/${m.id}/seg/${k}${c}`)).arrayBuffer())
    assert.equal(m.frames, 99); assert.equal(m.segFrames, 60)
    const a = await get(0), b = await get(1), i = await get(1, '?c=img')
    assert.equal(a.readUInt32LE(0), 60); assert.equal(b.readUInt32LE(0), 39); assert.equal(i.readUInt32LE(0), 39)
    const level = (x: Buffer) => { fs.writeFileSync(`${s.dir}/x.h264`, x.subarray(4 + x.readUInt32LE(0) * 4)); return frames(`${s.dir}/x.h264`, 8, 8).map((f) => Math.round((f[96] * 219) / 510)) }
    level(b).forEach((v, k) => assert.ok(Math.abs(v - 60 - k) <= 1, `frame ${k}: ${v}`))
    assert.equal((await fetch(`${s.base}/api/media/${m.id}/seg/2`)).status, 404)
    for (let q = 0; q < 50 && (await s.call('GET', `/api/media/${m.id}`)).body.prep.preview < 1; q++) await sleep(100)
    const t = await fetch(`${s.base}/api/media/${m.id}/thumb/2`); assert.equal(t.headers.get('content-type'), 'image/jpeg'); assert.ok((await t.arrayBuffer()).byteLength > 200)
  })
  it('gives sound samples and peaks', async () => {
    const m = (await s.upload('tone.wav')).body, b = Buffer.from(await (await fetch(`${s.base}/api/media/${m.id}/pcm?from=48000&n=480`)).arrayBuffer())
    assert.equal(b.length, 1920)
    assert.equal((await (await fetch(`${s.base}/api/media/${m.id}/peaks`)).arrayBuffer()).byteLength, 1600)
    const l = (await s.call('GET', `/api/media/${m.id}/loudness`)).body.lufs; assert.ok(l > -25 && l < -15, `${l}`)
  })
})

describe('uploads that break off', () => {
  it('forgets an upload that breaks off', async () => {
    const before = (await s.call('GET', '/api/media')).body.media.filter((x: any) => x.name === 'broken-off.mp4').length
    await new Promise<void>((ok) => { const r = http.request(`${s.base}/api/media?name=broken-off.mp4`, { method: 'POST', headers: { 'content-length': 1e6 } }); r.on('error', () => ok()); r.write(Buffer.alloc(1000)); setTimeout(() => { r.destroy(); ok() }, 100) })
    await sleep(200)
    assert.equal((await s.call('GET', '/api/media')).body.media.filter((x: any) => x.name === 'broken-off.mp4').length, before)
    assert.equal(fs.readdirSync(`${s.dir}/tmp`).filter((x) => x.startsWith('up-')).length, 0)
  })
})

describe('a stop in the middle of work', () => {
  it('loses nothing, and finishes the export after the next start', async () => {
    const v = (await s.upload('test1080.mp4')).body
    const p = (await s.call('POST', '/api/projects', project({ width: 1920, height: 1080, clips: Array.from({ length: 6 }, (_, i) => clip(v.id, i * 6, 0, 6, { look: { id: 'gold', amount: 1 } })) }))).body
    const e = (await s.call('POST', `/api/projects/${p.id}/exports`)).body, e2 = (await s.call('POST', `/api/projects/${p.id}/exports`, { from: 0, to: 2 })).body
    let last = 0
    for (let i = 0; i < 100 && last < 0.25; i++) { await sleep(100); last = (await s.call('GET', `/api/exports/${e.id}`)).body.progress }
    const up = s.upload('test1080.mp4', 'while-dying.mp4').catch(() => null)
    await sleep(5)
    await s.stop('SIGKILL'); await up
    await s.start()
    const now = (await s.call('GET', `/api/exports/${e.id}`)).body
    assert.ok(['queued', 'running', 'done'].includes(now.status)); assert.ok(now.progress >= last, `${now.progress} after ${last}`)
    assert.deepEqual((await s.call('GET', `/api/projects/${p.id}`)).body, p)
    const [f, f2] = await Promise.all([s.finish(e.id), s.finish(e2.id)])
    assert.equal(Number(probe(f).streams[0].nb_read_frames), 1080); assert.equal(Number(probe(f2).streams[0].nb_read_frames), 60)
    for (const x of (await s.call('GET', '/api/media')).body.media) assert.equal((await fetch(`${s.base}/api/media/${x.id}/file`, { headers: { range: 'bytes=0-10' } })).status, 206)
    await s.stop(); await s.start()
    assert.equal((await fetch(`${s.base}/api/exports/${e.id}/file`)).status, 200)
  })
})
