import { test, after, before } from 'node:test'
import assert from 'node:assert/strict'
import { spawn, execFileSync } from 'node:child_process'
import { readFileSync, writeFileSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { once } from 'node:events'
import { setTimeout as wait } from 'node:timers/promises'
import { join, resolve } from 'node:path'
mkdirSync('.test', { recursive: true })
const dir = mkdtempSync(resolve('.test/api-'))
let server,
  base,
  log = ''
async function start() {
  server = spawn('./start.sh', {
    env: { ...process.env, DATA_DIR: dir, PORT: '0' },
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  server.stderr.on('data', (b) => {
    log += b
    process.stderr.write(b)
  })
  const [line] = await once(server.stdout, 'data')
  base = 'http://127.0.0.1:' + line.toString().trim().split(' ').at(-1) + '/api/'
}
async function stop(signal = 'SIGTERM') {
  server.kill(signal)
  await once(server, 'exit')
}
const ff = (...args) =>
  execFileSync('ffmpeg', ['-loglevel', 'error', '-y', ...args], { maxBuffer: 128 * 1024 * 1024 })
async function request(path, method = 'GET', body = undefined, status = 200) {
  const raw = Buffer.isBuffer(body)
  const res = await fetch(base + path, {
    method,
    body: raw ? body : JSON.stringify(body),
    headers: raw ? {} : { 'Content-Type': 'application/json' },
  })
  const json = res.status === 204 ? null : await res.json()
  assert.equal(res.status, status, method + ' ' + path + ' ' + JSON.stringify(json))
  if (status >= 400) assert.equal(typeof json.error, 'string')
  return json
}
const upload = async (name) => request('media?name=' + name, 'POST', readFileSync(join(dir, name)), 201)
const create = (p) => request('projects', 'POST', p, 201)
const launch = (p) => request('projects/' + p.id + '/exports', 'POST', undefined, 202)
async function finish(j) {
  let n = 0
  while (j.status === 'queued' || j.status === 'running') {
    await wait(90)
    const next = await request('exports/' + j.id)
    assert(next.progress >= j.progress)
    assert(++n < 500, 'Export timed out')
    j = next
  }
  assert.equal(j.status, 'done', JSON.stringify(j) + log)
  assert.equal(j.progress, 1)
  const output = join(dir, j.id + '.mp4')
  const file = await fetch(base + 'exports/' + j.id + '/file')
  assert.equal(file.status, 200)
  writeFileSync(output, Buffer.from(await file.arrayBuffer()))
  return output
}
const probe = (file) =>
  JSON.parse(
    execFileSync('ffprobe', ['-v', 'error', '-show_streams', '-show_format', '-of', 'json', file]),
  )
const cut = (id, m, start, t) => ({
  id,
  mediaId: m.id,
  start,
  in: 0,
  out: t,
  volume: 1,
  fadeIn: 0,
  fadeOut: 0,
})
const project = { name: 'test', width: 320, height: 180, fps: 30, clips: [], titles: [], audio: [] }
let red, blue, green, sine, phone
before(async () => {
  await start()
  ff(
    '-f',
    'lavfi',
    '-i',
    'color=red:s=320x180:d=3:r=25',
    '-f',
    'lavfi',
    '-i',
    'sine=f=880:d=3',
    '-c:v',
    'libx264',
    '-c:a',
    'aac',
    join(dir, 'red.mp4'),
  )
  ff('-f', 'lavfi', '-i', 'color=blue:s=140x210:d=3:r=60', '-c:v', 'libx264', join(dir, 'blue.mp4'))
  ff('-f', 'lavfi', '-i', 'color=lime:s=160x90', '-frames:v', '1', join(dir, 'green.png'))
  ff('-f', 'lavfi', '-i', 'sine=f=220:d=4', join(dir, 'sine.wav'))
  ff('-display_rotation:v:0', '90', '-i', join(dir, 'red.mp4'), '-c', 'copy', join(dir, 'phone.mov'))
})
after(async () => {
  await stop()
  rmSync(dir, { recursive: true, force: true })
})
test('empty data, invalid media, concurrent uploads, rotation and byte ranges', async () => {
  assert.deepEqual(await request('media'), { media: [] })
  assert.deepEqual(await request('projects'), { projects: [] })
  await request('media?name=broken.mp4', 'POST', Buffer.from('invalid media'), 400)
  await request('media?name=empty', 'POST', Buffer.alloc(0), 400)
  ;[red, blue, green, sine, phone] = await Promise.all(
    ['red.mp4', 'blue.mp4', 'green.png', 'sine.wav', 'phone.mov'].map(upload),
  )
  assert.equal((await request('media')).media.length, 5)
  assert.equal(red.hasAudio, true)
  assert.equal(blue.hasAudio, false)
  assert.equal(green.type, 'image')
  assert.equal(green.duration, null)
  assert.equal(sine.type, 'audio')
  assert.equal(sine.width, null)
  assert.equal(phone.width, 180)
  assert.equal(phone.height, 320)
  const original = readFileSync(join(dir, 'red.mp4'))
  const res = await fetch(base + 'media/' + red.id + '/file', { headers: { Range: 'bytes=13-151' } })
  assert.equal(res.status, 206)
  assert.deepEqual(Buffer.from(await res.arrayBuffer()), original.subarray(13, 152))
  for (const m of [red, green, sine, phone]) {
    for (const kind of [
      'play',
      ...(m.type === 'audio' ? [] : ['strip.jpg', 'poster.jpg']),
      ...(m.hasAudio ? ['peaks.json'] : []),
    ]) {
      const r = await fetch(base + 'media/' + m.id + '/' + kind)
      assert.equal(r.status, 200, kind + ' ' + m.name)
      assert((await r.arrayBuffer()).byteLength > 30)
    }
  }
})
test('validation and optimistic concurrent saves', async () => {
  for (const item of [
    { ...project, fps: 0 },
    { ...project, width: 1.5 },
    { ...project, clips: [cut('x', sine, 0, 1)] },
    { ...project, audio: [cut('x', blue, 0, 1)] },
    { ...project, clips: [cut('x', red, 0, 4)] },
    { ...project, clips: [cut('x', green, 0, 12), cut('y', red, 2, 2)] },
    { ...project, clips: [cut('x', { id: 'missing' }, 0, 2)] },
    { ...project, clips: [{ ...cut('x', red, 0, 1), volume: -1 }] },
    { ...project, titles: [{ start: 0 }] },
  ])
    await request('projects', 'POST', item, 400)
  const p = await create({ ...project, clips: [cut('clip', red, 0, 2)], customData: { test: true } })
  assert.equal(p.version, 1)
  assert(p.customData.test)
  await request('media/' + red.id, 'DELETE', undefined, 409)
  const race = await Promise.all(
    [0, 1, 2].map((i) =>
      fetch(base + 'projects/' + p.id, {
        method: 'PUT',
        body: JSON.stringify({ ...p, name: 'edit' + i }),
        headers: { 'Content-Type': 'application/json' },
      }),
    ),
  )
  assert.deepEqual(race.map((r) => r.status).sort(), [200, 409, 409])
  const saved = await request('projects/' + p.id)
  assert.equal(saved.version, 2)
  await request('projects/' + p.id, 'PUT', { ...saved, clips: [cut('x', red, 0, 5)] }, 400)
  assert.deepEqual(await request('projects/' + p.id), saved)
  await request('projects/' + p.id, 'DELETE', undefined, 204)
  await request('projects/' + p.id, 'GET', undefined, 404)
})
test('frame-accurate cuts, black gaps, letterbox, fades, titles, and audio', async () => {
  const p = await create({
    ...project,
    clips: [
      { ...cut('first', red, 0.5, 1.5), in: 0.5, fadeIn: 0.4 },
      cut('second', blue, 1.5, 0.5),
      cut('third', green, 2.25, 0.75),
    ],
    audio: [{ ...cut('sound', sine, 2, 1), volume: 0.35, fadeOut: 0.4 }],
    titles: [
      {
        id: 'title',
        text: 'A: test 100% — yes',
        color: '#ffffff',
        start: 3,
        end: 3.5,
        x: 0.5,
        y: 0.5,
        size: 0.15,
      },
    ],
  })
  const j = await launch(p)
  await request('exports/' + j.id + '/file', 'GET', undefined, 409)
  const file = await finish(j),
    { streams } = probe(file)
  assert.equal(streams[0].codec_name, 'h264')
  assert.equal(streams[1].codec_name, 'aac')
  assert.equal(streams[0].width, 320)
  assert.equal(streams[0].height, 180)
  assert.equal(streams[0].r_frame_rate, '30/1')
  assert.equal(+streams[0].nb_frames, 105)
  const pixels = ff('-i', file, '-an', '-pix_fmt', 'rgb24', '-f', 'rawvideo', '-')
  const pixel = (n, x = 160, y = 90) =>
    Array.from(pixels.subarray(((n * 180 + y) * 320 + x) * 3, ((n * 180 + y) * 320 + x) * 3 + 3))
  const black = (i) => assert(Math.max(...pixel(i)) < 12, i + ' ' + pixel(i))
  black(14)
  black(15)
  assert(Math.abs(pixel(21)[0] - 127) < 12, 'fade ' + pixel(21))
  assert(pixel(44)[0] > 240)
  assert(pixel(45)[2] > 240, 'blue ' + pixel(45))
  assert(pixel(59)[2] > 240)
  assert(Math.max(...pixel(48, 10)) < 12)
  black(60)
  black(67)
  assert(pixel(68)[1] > 240)
  assert(pixel(89)[1] > 240)
  assert(pixels.subarray(90 * 320 * 180 * 3, 91 * 320 * 180 * 3).filter((n) => n > 220).length > 400)
  const pcm = ff('-i', file, '-vn', '-ac', '1', '-ar', '48000', '-f', 'f32le', '-')
  const samples = new Float32Array(pcm.buffer, pcm.byteOffset, pcm.byteLength / 4)
  const volume = (time) =>
    samples.slice(48000 * time, 48000 * time + 2400).reduce((n, v) => n + Math.abs(v), 0) / 2400
  assert(volume(0.25) < 0.001)
  assert(volume(0.96) > 0.03)
  assert(volume(1.75) < 0.001)
  assert(volume(2.2) > 0.01)
  assert(volume(2.9) < 0.01)
  assert(volume(3.1) < 0.001)
  await request('exports/' + j.id, 'DELETE', undefined, 409)
})
test('overlays, transforms, image duration, rotated proxy, speed and fractional rates', async () => {
  const p = await create({
    ...project,
    fps: 29.97,
    clips: [
      {
        ...cut('v', phone, 0, 2),
        speed: 2,
        fill: true,
        rotation: 90,
        saturation: 0,
        brightness: 1.3,
        contrast: 0.95,
      },
    ],
    overlays: [
      {
        ...cut('over', green, 0.4, 1.25),
        scale: 0.5,
        x: 0.75,
        opacity: 0.7,
        flipX: true,
        top: 0.1,
        bottom: 0.1,
        pan: true,
        endX: 0.6,
      },
    ],
    audio: [{ ...cut('a', red, 1, 2), speed: 0.5 }],
  })
  const file = await finish(await launch(p))
  const { streams } = probe(file)
  assert.equal(streams[0].nb_frames, '150')
  const rgb = ff(
    '-ss',
    '0.6',
    '-i',
    file,
    '-frames:v',
    '1',
    '-vf',
    'crop=4:4:238:88',
    '-pix_fmt',
    'rgb24',
    '-f',
    'rawvideo',
    '-',
  )
  assert(rgb[1] > 140 && rgb[0] < 90, rgb.subarray(0, 3))
})
test('long edit across render segments', async () => {
  const clips = Array.from({ length: 34 }, (_, i) => cut('c' + i, i % 2 ? blue : green, i * 0.2, 0.2))
  const p = await create({ ...project, clips, audio: [cut('a', sine, 0.5, 4)] })
  const file = await finish(await launch(p))
  assert.equal(probe(file).streams[0].nb_frames, '204')
})
test('persistent queue, cancellation, snapshot deletion, restart and download', async () => {
  const temp = await upload('green.png')
  const p = await create({ ...project, width: 1280, height: 720, clips: [cut('image', temp, 0, 6)] })
  const jobs = await Promise.all([launch(p), launch(p), launch(p)])
  const stopped = await request('exports/' + jobs[2].id, 'DELETE')
  assert.equal(stopped.status, 'cancelled')
  await request('exports/' + jobs[2].id, 'DELETE', undefined, 409)
  await request('projects/' + p.id, 'PUT', { ...p, clips: [] })
  await request('projects/' + p.id, 'DELETE', undefined, 204)
  await request('media/' + temp.id, 'DELETE', undefined, 204)
  await request('media/' + temp.id + '/file', 'GET', undefined, 404)
  await wait(250)
  const active = await Promise.all(jobs.slice(0, 2).map((j) => request('exports/' + j.id)))
  assert(active.some((j) => j.status === 'running'))
  await stop('SIGKILL')
  await start()
  const outputs = await Promise.all(active.map(finish))
  assert.equal(probe(outputs[0]).streams[0].nb_frames, '180')
  assert.equal((await request('exports/' + stopped.id)).status, 'cancelled')
  await stop()
  await start()
  assert.equal((await fetch(base + 'exports/' + jobs[0].id + '/file')).status, 200)
  assert((await request('projects')).projects.length > 0)
  assert.equal((await request('media')).media.length, 5)
})

test('browser recording without a duration header', async () => {
  const stream = ff(
    '-f',
    'lavfi',
    '-i',
    'sine=f=440:d=1.5',
    '-c:a',
    'libopus',
    '-f',
    'webm',
    '-live',
    '1',
    '-',
  )
  const m = await request('media?name=capture.webm', 'POST', stream, 201)
  assert.equal(m.type, 'audio')
  assert(Math.abs(m.duration - 1.5) < 0.05)
  const preview = await fetch(base + 'media/' + m.id + '/play')
  assert.equal(preview.status, 200)
  assert((await preview.arrayBuffer()).byteLength > 1000)
})
