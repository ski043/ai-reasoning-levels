import assert from 'node:assert/strict'
import { existsSync, readFileSync, renameSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { before, test } from 'node:test'
import { setTimeout as delay } from 'node:timers/promises'
import { type Clip, type Job, type Media, type Project, type Title, blank } from '../src/shared/model'
import { TestServer, ffmpeg, fixtures, probe, toFile } from './fixture'

const clip = (m: Media, start: number, dt: number, extra: Partial<Clip> = {}): Clip => ({
  id: crypto.randomUUID(),
  mediaId: m.id,
  start,
  in: 0,
  out: dt,
  volume: 1,
  fadeIn: 0,
  fadeOut: 0,
  ...extra,
})
const title = (text: string, start: number, end: number, extra: Partial<Title> = {}): Title => ({
  id: crypto.randomUUID(),
  text,
  start,
  end,
  x: 0.5,
  y: 0.5,
  size: 0.125,
  color: '#ffffff',
  ...extra,
})
function frames(path: string, w = 320, h = 180) {
  const data = ffmpeg([
    '-i',
    path,
    '-an',
    '-vf',
    'scale=' + w + ':' + h,
    '-pix_fmt',
    'rgb24',
    '-f',
    'rawvideo',
    '-threads',
    '1',
    'pipe:1',
  ])
  return {
    data,
    count: data.length / (w * h * 3),
    color: (n: number, x = w / 2, y = h / 2) => [
      ...data.subarray((n * h * w + y * w + x) * 3, (n * h * w + y * w + x) * 3 + 3),
    ],
    max: (n: number, x = 0, y = 0, w1 = w, h1 = h) => {
      let max = 0
      for (let i = x; i < x + w1; i++)
        for (let j = y; j < y + h1; j++) {
          const offset = (n * w * h + j * w + i) * 3
          max = Math.max(max, data[offset] + data[offset + 1] + data[offset + 2])
        }
      return max
    },
  }
}
function audio(path: string) {
  const b = ffmpeg(['-i', path, '-vn', '-ar', '48000', '-ac', '2', '-f', 'f32le', 'pipe:1'])
  const floats = new Float32Array(b.buffer, b.byteOffset, b.length / 4)
  const rms = (t: number, dt = 0.05, ch = 0) => {
    let sum = 0
    const n = Math.round(dt * 48000)
    for (let j = Math.round(t * 48000); j < Math.round(t * 48000) + n; j++) sum += floats[j * 2 + ch] ** 2
    return Math.sqrt(sum / n)
  }
  return { floats, rms }
}
const approx = (actual: number, expected: number, tolerance: number) =>
  assert.ok(
    Math.abs(actual - expected) <= tolerance,
    'Expected ' + expected + '±' + tolerance + ' but got ' + actual,
  )
const color = (rgb: number[], expected: number[], tolerance = 8) =>
  rgb.forEach((v, k) => approx(v, expected[k], tolerance))
const black = [0, 0, 0],
  red = [253, 0, 0],
  blue = [0, 0, 254],
  green = [0, 253, 0]

before(() => fixtures())
test('raw uploads, probe, range requests, derivative files and durable storage', async t => {
  const s = await new TestServer().start()
  t.after(() => s.close())
  assert.deepEqual(await s.call('media'), { media: [] })
  assert.deepEqual(await s.call('projects'), { projects: [] })
  await s.call('media?name=empty.mp4', 'POST', Buffer.alloc(0), 400)
  await s.call('media?name=junk.mp4', 'POST', Buffer.from('definitely not an MP4'), 400)
  await s.call('media?name=bad.mp4', 'POST', readFileSync(toFile('red.mp4')).subarray(0, 512), 400)
  const full = readFileSync(toFile('chart.mp4'))
  await s.call('media?name=partial.mp4', 'POST', full.subarray(0, Math.floor(full.length * 0.6)), 400)
  const red = await s.media('red.mp4')
  const music = await s.media('tone.wav')
  const green = await s.media('green.png')
  assert.deepEqual(
    [red.type, red.width, red.height, red.hasAudio, red.duration],
    ['video', 320, 180, true, 3],
  )
  assert.deepEqual(
    [music.type, music.width, music.height, music.hasAudio, music.duration],
    ['audio', null, null, true, 4],
  )
  assert.deepEqual(
    [green.type, green.width, green.height, green.hasAudio, green.duration],
    ['image', 120, 120, false, null],
  )
  const [rotated, blue, jpeg, webm, phone, mp3, flac] = await Promise.all(
    ['portrait.mov', 'blue.mp4', 'rainbow.jpg', 'vp9.webm', 'phone.mov', 'tone.mp3', 'compressed.flac'].map(
      name => s.media(name),
    ),
  )
  assert.deepEqual([rotated.width, rotated.height], [180, 320])
  assert.deepEqual([blue.type, blue.hasAudio], ['video', false])
  assert.deepEqual([jpeg.type, jpeg.width, jpeg.height], ['image', 451, 259])
  assert.equal(webm.type, 'video')
  assert.equal(phone.type, 'video')
  assert.equal(mp3.type, 'audio')
  assert.equal(flac.type, 'audio')
  const [exif, hevc] = await Promise.all([s.media('rotated.jpg'), s.media('vfr-hevc.mov')])
  assert.deepEqual([exif.type, exif.width, exif.height], ['image', 259, 451])
  assert.deepEqual([hevc.type, hevc.width, hevc.height, hevc.hasAudio], ['video', 480, 270, false])
  const list = (await s.call('media')).media
  assert.deepEqual(list.slice(0, 3), [red, music, green])
  assert.equal(list.length, 12)
  const bytes = readFileSync(toFile('red.mp4'))
  const path = s.base + '/api/media/' + red.id + '/file'
  for (const [range, start, end] of [
    ['bytes=0-4', 0, 5],
    ['bytes=27-', 27, bytes.length],
    ['bytes=-61', bytes.length - 61, bytes.length],
    ['bytes=1-999999999', 1, bytes.length],
  ] as const) {
    const response = await fetch(path, { headers: { Range: range } })
    assert.equal(response.status, 206)
    assert.equal(
      response.headers.get('content-range'),
      'bytes ' + start + '-' + (end - 1) + '/' + bytes.length,
    )
    assert.deepEqual(Buffer.from(await response.arrayBuffer()), bytes.subarray(start, end))
  }
  assert.equal((await fetch(path, { headers: { Range: 'bytes=999999999-' } })).status, 416)
  assert.equal((await fetch(path, { method: 'HEAD' })).headers.get('accept-ranges'), 'bytes')
  await s.stop(true)
  await s.start()
  assert.deepEqual((await s.call('media')).media, list)
  assert.deepEqual(
    Buffer.from(await (await fetch(s.base + '/api/media/' + red.id + '/file')).arrayBuffer()),
    bytes,
  )
  for (let j = 0; j < 250; j++) {
    const data = await s.call('media?details=1')
    if (
      data.media.every(
        (a: any) =>
          a.preview === 'ready' && (!a.hasAudio || a.waveform) && (a.type !== 'video' || a.thumbs),
      )
    )
      break
    if (j === 249) assert.fail('Derivatives missing: ' + JSON.stringify(data) + s.logs)
    await delay(150)
  }
  for (const [asset, side] of [
    [red, 'wave'],
    [phone, 'preview'],
    [blue, 'strip'],
    [jpeg, 'poster'],
  ] as const)
    assert.equal((await fetch(s.base + '/api/media/' + asset.id + '/' + side)).status, 200)
  const proxy = await s.call('media/' + hevc.id)
  assert.equal(proxy.proxy, 'ready')
  assert.equal(proxy.direct, false)
  assert.equal((await fetch(s.base + '/api/media/' + hevc.id + '/preview')).status, 200)
  const edited = blank('VFR + EXIF', 480, 270, 30)
  edited.clips = [clip(hevc, 0, 1.5, { in: 0.2 }), clip(exif, 1.3, 1)]
  const render = await s.render((await s.call('projects', 'POST', edited, 201)).id)
  await s.wait(render.id)
  const video = frames(s.output(render.id))
  assert.ok(video.max(10) > 500)
  color(video.color(50, 15), black)
  assert.ok(video.max(50, 130, 60, 60, 60) > 350)
  await s.call('media/' + music.id, 'DELETE', undefined, 204)
  await s.call('media/' + music.id + '/file', 'GET', undefined, 404)
  await s.call('media/' + music.id, 'DELETE', undefined, 404)
})

test('validate projects, protect references, preserve custom fields and serialize version conflicts', async t => {
  const s = await new TestServer().start()
  t.after(() => s.close())
  const [m, v, pic] = await Promise.all([s.media('tone.wav'), s.media('red.mp4'), s.media('green.png')])
  const base = blank('First', 320, 180, 30)
  const valid = {
    ...base,
    clips: [clip(v, 0, 2), clip(pic, 2, 100)],
    titles: [title('Hi', 0, 0.7)],
    audio: [clip(v, 1, 2), clip(m, 0.5, 2)],
    comment: { demo: true },
  }
  for (const body of [
    null,
    {},
    [],
    { ...valid, width: -1 },
    { ...valid, fps: 0 },
    { ...valid, height: 100.2 },
    { ...valid, name: '' },
    { ...valid, clips: [clip(m, 0, 2)] },
    { ...valid, audio: [clip(pic, 0, 1)] },
    { ...valid, clips: [clip(v, 0, 3.2)] },
    { ...valid, audio: [clip(m, 0, 1, { mediaId: 'absent' })] },
    { ...valid, clips: [clip(v, 0, 1, { in: 2 })] },
    { ...valid, clips: [clip(v, 0, 2), clip(v, 1.999, 2)] },
    { ...valid, clips: [clip(pic, 0, 5, { in: 1 })] },
    { ...valid, titles: [title('Text', -0.4, 2)] },
    { ...valid, titles: [title('Hi', 1, 1)] },
    { ...valid, titles: [title('Hi', 0, 1, { size: 0 })] },
    { ...valid, clips: [clip(v, 0, 1, { volume: 3 })] },
    { ...valid, clips: [clip(v, 0, 1, { fadeIn: -1 })] },
    { ...valid, clips: [clip(v, 0, 1, { id: 'a' })], audio: [clip(v, 1, 2, { id: 'a' })] },
  ]) {
    await s.call('projects', 'POST', body, 400)
  }
  const p = await s.call('projects', 'POST', valid, 201)
  assert.equal(p.version, 1)
  const second = await s.call('projects', 'POST', { ...base, name: 'Second' }, 201)
  assert.deepEqual(await s.call('projects'), { projects: [p, second] })
  for (const x of [v, m, pic]) await s.call('media/' + x.id, 'DELETE', undefined, 409)
  const id = 'projects/' + p.id
  const puts = await Promise.all(
    Array.from({ length: 18 }, async (_, i) => {
      const r = await fetch(s.base + '/api/' + id, {
        method: 'PUT',
        body: JSON.stringify({ ...p, name: 'Changed ' + i }),
      })
      return { status: r.status, data: await r.json() }
    }),
  )
  assert.equal(puts.filter(x => x.status === 200).length, 1)
  assert.equal(puts.filter(x => x.status === 409 && x.data.error).length, 17)
  const final = await s.call(id)
  assert.deepEqual(final, puts.find(x => x.status === 200)?.data)
  assert.equal(final.version, 2)
  assert.deepEqual(final.comment, valid.comment)
  await s.call(id, 'PUT', { ...final, audio: [clip(m, 1, 5)] }, 400)
  assert.deepEqual(await s.call(id), final)
  await s.stop(true)
  await s.start()
  assert.deepEqual(await s.call(id), final)
  await s.call(id, 'DELETE', undefined, 204)
  await s.call(id, 'GET', undefined, 404)
  await s.call(id + '/exports', 'POST', undefined, 404)
  await s.call(id, 'DELETE', undefined, 404)
  await s.call('media/' + v.id, 'DELETE', undefined, 204)
  await s.call('exports/missing', 'GET', undefined, 404)
  await s.call('exports/missing/file', 'GET', undefined, 404)
})

test('base contract renders exact edits, gaps, fades, titles, linear gains and overlapping sounds', async t => {
  const s = await new TestServer().start()
  t.after(() => s.close())
  const [v, b, pic, m] = await Promise.all([
    s.media('red.mp4'),
    s.media('blue.mp4'),
    s.media('green.png'),
    s.media('tone.wav'),
  ])
  const project = {
    ...blank('Precision', 320, 180, 30),
    clips: [
      clip(v, 0.2, 2.5, { in: 1.5, volume: 0.5, fadeIn: 0.2, fadeOut: 0.2 }),
      clip(b, 1.2, 0.75),
      clip(pic, 2, 1),
    ],
    audio: [clip(m, 2, 2, { in: 1, volume: 1, fadeOut: 0.2 }), clip(m, 2.5, 1, { volume: 0.5 })],
    titles: [
      title('HELLO', 0.5, 1, { x: 0.5, y: 0.5, size: 0.2 }),
      title('A', 3.5, 4.25, { size: 0.2, x: 0.25, y: 0.75, color: '#ffbb00' }),
    ],
  }
  const p = await s.call('projects', 'POST', project, 201)
  const j = await s.render(p.id)
  await s.call('exports/' + j.id + '/file', 'GET', undefined, 409)
  await s.wait(j.id)
  const path = s.output(j.id)
  const meta = probe(path)
  assert.deepEqual(
    [
      meta.streams[0].codec_name,
      meta.streams[1].codec_name,
      meta.streams[0].r_frame_rate,
      meta.streams[0].width,
      meta.streams[0].height,
    ],
    ['h264', 'aac', '30/1', 320, 180],
  )
  approx(+meta.format.duration, 4.25, 1 / 30)
  const pix = frames(path)
  assert.equal(pix.count, 128)
  color(pix.color(5), black)
  color(pix.color(6), black)
  color(pix.color(9), [127, 0, 0], 10)
  color(pix.color(14), red)
  assert.ok(pix.max(14) < 300 && pix.max(15, 90, 60, 140, 60) > 670)
  assert.ok(pix.max(29) > 650 && pix.max(30) < 300)
  color(pix.color(33), [127, 0, 0], 12)
  color(pix.color(36), blue)
  color(pix.color(45, 50, 90), black)
  color(pix.color(58), blue)
  color(pix.color(59), black)
  color(pix.color(60), green)
  color(pix.color(60, 60, 90), black)
  color(pix.color(89), green)
  color(pix.color(90), black)
  assert.ok(pix.max(104) < 10 && pix.max(105, 50, 105, 60, 60) > 350)
  assert.ok(pix.max(127, 0, 0, 320, 95) < 10)
  const { rms } = audio(path)
  approx(rms(0.01), 0, 0.0008)
  approx(rms(0.5), 0.044, 0.005)
  approx(rms(0.28, 0.04), 0.022, 0.005)
  approx(rms(1.45), 0, 0.0008)
  approx(rms(2.2), 0.088, 0.005)
  approx(rms(2.6), 0.132, 0.008)
  approx(rms(3.35), 0.044, 0.005)
  approx(rms(3.66), 0, 0.001)
  await s.call('exports/' + j.id, 'DELETE', undefined, 409)
  const file = await fetch(s.base + '/api/exports/' + j.id + '/file')
  assert.equal(file.status, 200)
  assert.deepEqual(Buffer.from(await file.arrayBuffer()), readFileSync(path))
})
test('immutable snapshots, parallel queue, cancellation, crash restart and output persistence', async t => {
  const s = await new TestServer().start()
  t.after(() => s.close())
  const input = await s.media('green.png')
  const p = await s.call(
    'projects',
    'POST',
    {
      ...blank('A snapshot', 640, 360),
      clips: [clip(input, 0, 8)],
      titles: [title('Snapshot', 2.1, 4.5, { color: '#ff00ee' })],
    },
    201,
  )
  const j1 = await s.render(p.id)
  const j2 = await s.render(p.id)
  const [j3, j4] = await Promise.all([s.render(p.id), s.render(p.id)])
  const stopped = await s.call<Job>('exports/' + j4.id, 'DELETE')
  assert.equal(stopped.status, 'cancelled')
  await s.call('exports/' + j4.id, 'DELETE', undefined, 409)
  await s.call('exports/' + j4.id + '/file', 'GET', undefined, 409)
  const cancelled = await s.call<Job>('exports/' + j2.id, 'DELETE')
  assert.equal(cancelled.status, 'cancelled')
  await s.call('projects/' + p.id, 'PUT', { ...p, width: 1000, clips: [] })
  await s.call('projects/' + p.id, 'DELETE', undefined, 204)
  await s.call('media/' + input.id, 'DELETE', undefined, 204)
  assert.equal((await s.call('media')).media.length, 0)
  await s.call('media/' + input.id + '/file', 'GET', undefined, 404)
  assert.ok(existsSync(s.dir + '/media/' + input.id + '.source'))
  let progress = 0
  for (let i = 0; i < 250; i++) {
    const job = await s.call<Job>('exports/' + j1.id)
    if (job.progress > 0 && job.progress < 0.99) {
      progress = job.progress
      break
    }
    await delay(25)
  }
  assert.ok(progress > 0, 'Export never signalled progress.')
  await s.stop(true)
  await s.start()
  assert.deepEqual(await s.call('exports/' + j2.id), cancelled)
  await Promise.all([s.wait(j1.id, progress), s.wait(j3.id)])
  for (const j of [j1, j3]) {
    const path = s.output(j.id)
    const meta = probe(path)
    assert.equal(meta.streams[0].width, 640)
    assert.equal(meta.streams[0].height, 360)
    approx(Number(meta.format.duration), 8, 1 / 30)
    const pixels = frames(path, 160, 90)
    color(pixels.color(15), green)
    assert.ok(pixels.max(85) > 400)
  }
  assert.ok(!existsSync(s.dir + '/media/' + input.id + '.source'))
  const bytes = readFileSync(s.output(j1.id))
  await s.stop(true)
  await s.start()
  assert.equal((await s.call('exports/' + j1.id)).status, 'done')
  const response = await fetch(s.base + '/api/exports/' + j1.id + '/file')
  assert.deepEqual(Buffer.from(await response.arrayBuffer()), bytes)
  assert.deepEqual((await s.call('projects')).projects, [])
})
test('rotations, source trims across frame rates, speed, picture overlays and hold frames', async t => {
  const s = await new TestServer().start()
  t.after(() => s.close())
  const [spec, rot, greenPic] = await Promise.all([
    s.media('colorcuts.mp4'),
    s.media('portrait.mov'),
    s.media('green.png'),
  ])
  const p = await s.call(
    'projects',
    'POST',
    {
      ...blank('Frame accuracy', 320, 180, 24),
      clips: [
        clip(spec, 0, 2.5, { in: 0.5 }),
        clip(rot, 2, 1),
        clip(spec, 3, 1.5, { in: 0.5, speed: 2 }),
        clip(spec, 3.5, 0.75, { in: 0, freeze: 1.5 }),
      ],
      overlays: [clip(greenPic, 1, 0.5, { x: 0.25, y: 0.5, scale: 0.3, rotation: 45 })],
    },
    201,
  )
  const j = await s.render(p.id)
  await s.wait(j.id)
  const path = s.output(j.id)
  const pixels = frames(path)
  assert.equal(pixels.count, 102)
  for (const n of [0, 11, 72, 77]) color(pixels.color(n), blue)
  for (const n of [12, 25, 35, 48, 60, 71, 78, 83, 84, 101]) color(pixels.color(n), red)
  for (const n of [36, 47]) color(pixels.color(n), green)
  color(pixels.color(30, 80, 90), green)
  color(pixels.color(60, 80, 90), black)
})
test('audio-only and title-only timelines, fractional fps and odd dimensions', async t => {
  const s = await new TestServer().start()
  t.after(() => s.close())
  const m = await s.media('stereo.wav')
  const a = await s.call(
    'projects',
    'POST',
    { ...blank('Only sound', 321, 181, 29.97), audio: [clip(m, 0.33, 1.75, { in: 1, pan: -1 })] },
    201,
  )
  const b = await s.call(
    'projects',
    'POST',
    { ...blank('Only titles', 320, 180, 25), titles: [title('Test:% $[] café', 0.5, 1, { size: 0.075 })] },
    201,
  )
  const [j, k] = await Promise.all([s.render(a.id), s.render(b.id)])
  await Promise.all([s.wait(j.id), s.wait(k.id)])
  const sound = probe(s.output(j.id)),
    pix = frames(s.output(k.id))
  assert.equal(sound.streams[0].width, 321)
  assert.equal(sound.streams[0].height, 181)
  assert.equal(sound.streams[0].r_frame_rate, '2997/100')
  approx(+sound.format.duration, 1.08, 1 / 29.97)
  const out = audio(s.output(j.id))
  approx(out.rms(0.1), 0, 0.0005)
  approx(out.rms(0.45), 0.25 / Math.SQRT2, 0.004)
  approx(out.rms(0.45, 0.05, 1), 0, 0.0005)
  assert.equal(pix.count, 25)
  assert.ok(pix.max(12) < 10)
  assert.ok(pix.max(13) > 580)
  approx(audio(s.output(k.id)).rms(0.6), 0, 0.0001)
})
test('FFmpeg cut path and compositor agree on frames, color, spacing and static titles', async t => {
  const s = await new TestServer().start()
  t.after(() => s.close())
  const [colors, tall] = await Promise.all([s.media('colorcuts.mp4'), s.media('blue.mp4')])
  const base = {
    ...blank('Compare', 320, 180, 30),
    clips: [clip(colors, 0.2, 2.5, { in: 0.5, fadeIn: 0.2, fadeOut: 0.2 }), clip(tall, 2.63, 0.72)],
    titles: [title('Red', 0.6, 1.2), title('Lime', 1.2, 2.5, { color: '#fd8833', size: 0.13 })],
  }
  const a = await s.call('projects', 'POST', base, 201)
  // An explicit full-frame crop exercises the general renderer with the same picture.
  const b = await s.call(
    'projects',
    'POST',
    { ...base, clips: base.clips.map(c => ({ ...c, crop: { left: 0, right: 0, top: 0, bottom: 0 } })) },
    201,
  )
  const [fast, normal] = await Promise.all([s.render(a.id), s.render(b.id)])
  await Promise.all([s.wait(fast.id), s.wait(normal.id)])
  assert.doesNotMatch(s.logs, /Retrying|instead/)
  const x = frames(s.output(fast.id)),
    y = frames(s.output(normal.id))
  assert.equal(x.count, y.count)
  for (let j = 0; j < x.count; j++) {
    let diff = 0
    const size = 320 * 180 * 3
    for (let k = j * size; k < (j + 1) * size; k++) diff += Math.abs(x.data[k] - y.data[k])
    assert.ok(
      diff / size < 4.8,
      'At frame ' + j + ': ' + diff / size + ' ' + x.color(j, 140, 70) + ' vs ' + y.color(j, 140, 70),
    )
  }
  for (const v of [fast, normal]) {
    const meta = probe(s.output(v.id))
    assert.ok(Math.abs(+meta.streams[0].duration - +meta.streams[1].duration) < 1 / 30)
  }
})

test('audio automation, mixer gain, and linear fades affect the actual exported PCM', async t => {
  const s = await new TestServer().start()
  t.after(() => s.close())
  const sound = await s.media('tone.wav')
  const p = blank('Narration', 320, 180, 24)
  p.audio = [
    clip(sound, 0, 4, {
      fadeIn: 0.5,
      fadeOut: 0.5,
      pan: 0.5,
      levels: [
        { at: 0.9, value: 1 },
        { at: 1.1, value: 0.2 },
        { at: 1.9, value: 0.2 },
        { at: 2.1, value: 1 },
      ],
    }),
  ]
  p.masterVolume = 0.75
  p.tracks = [{ id: 'audio', group: 'audio', name: 'Music', volume: 0.8 }]
  const created = await s.call('projects', 'POST', p, 201)
  const job = await s.render(created.id)
  await s.wait(job.id)
  const a = audio(s.output(job.id))
  const full = a.rms(0.6, 0.1, 1)
  approx(full, (0.125 / Math.sqrt(2)) * 0.75 * 0.8, 0.004)
  approx(a.rms(1.5, 0.1, 1) / full, 0.2, 0.04)
  approx(a.rms(2.5, 0.1, 1) / full, 1, 0.04)
  approx(a.rms(2.5, 0.1, 0) / full, 0.5, 0.04)
  approx(a.rms(0.2, 0.1, 1) / full, 0.5, 0.05)
  approx(a.rms(3.7, 0.1, 1) / full, 0.5, 0.05)
  p.audio[0].levels = [
    { at: 1, value: 0.5 },
    { at: 1, value: 1 },
  ]
  await s.call('projects', 'POST', p, 400)
  await s.call('media/' + sound.id + '/captions', 'POST', { language: 'no-such-language' }, 400)
  await s.call('media/' + sound.id + '/captions', 'POST', { in: -1 }, 400)
})

test('range export retains absolute title animation, mix automation and edit boundaries after a restart', async t => {
  const s = await new TestServer().start()
  t.after(() => s.close())
  const [source, sound] = await Promise.all([s.media('colorcuts.mp4'), s.media('tone.wav')])
  const p = blank('Section', 320, 180, 30)
  p.clips = [clip(source, 0, 3)]
  p.audio = [
    clip(sound, 0.25, 3.1, {
      levels: [
        { at: 0.5, value: 0 },
        { at: 2.5, value: 1 },
      ],
    }),
  ]
  p.titles = [title('SECTION', 1, 2.1, { x: 0.3, y: 0.2, animation: 'rise', size: 0.094 })]
  const doc = await s.call('projects', 'POST', p, 201)
  const url = 'projects/' + doc.id + '/exports'
  for (const q of ['from=0', 'from=-1&to=1', 'from=a&to=2', 'from=0&to=4', 'from=2&to=2']) {
    await s.call(url + '?' + q, 'POST', undefined, 400)
  }
  const segment = await s.call<Job>(url + '?from=1.5&to=2.5', 'POST', undefined, 202)
  await s.stop(true)
  await s.start()
  await s.wait(segment.id)
  const result = frames(s.output(segment.id))
  assert.equal(result.count, 30)
  color(result.color(0), red)
  color(result.color(14), red)
  color(result.color(15), green)
  assert.ok(result.max(2, 30, 10, 130, 55) > 650)
  assert.ok(result.max(27, 30, 10, 130, 55) < 310)
  const { rms } = audio(s.output(segment.id))
  approx(rms(0.2, 0.1), (0.125 / Math.sqrt(2)) * 0.5, 0.005)
  approx(rms(0.7, 0.1), (0.125 / Math.sqrt(2)) * 0.75, 0.005)
  assert.deepEqual(await s.call('projects/' + doc.id), doc)
  assert.equal((await s.call('exports')).exports[0].duration, 1)
})

test('solo and track mute route the correct stereo channels to AAC', async t => {
  const s = await new TestServer().start()
  t.after(() => s.close())
  const source = await s.media('tone.wav')
  const p = blank('Stereo bus', 192, 108)
  p.tracks = [
    { id: 'L', name: 'Left', group: 'audio', solo: true },
    { id: 'R', name: 'Right', group: 'audio' },
  ]
  p.audio = [clip(source, 0, 1, { track: 'L', pan: -1 }), clip(source, 0, 1, { track: 'R', pan: 1 })]
  const doc = await s.call<Project>('projects', 'POST', p, 201)
  const j1 = await s.render(doc.id)
  doc.tracks![0].muted = true
  doc.tracks![0].solo = false
  await s.call('projects/' + doc.id, 'PUT', doc)
  const j2 = await s.render(doc.id)
  await Promise.all([s.wait(j1.id), s.wait(j2.id)])
  const a = audio(s.output(j1.id)),
    b = audio(s.output(j2.id))
  assert.ok(a.rms(0.25, 0.15, 0) > 0.06 && a.rms(0.25, 0.15, 1) < 0.001)
  assert.ok(b.rms(0.25, 0.15, 1) > 0.06 && b.rms(0.25, 0.15, 0) < 0.001)
})

test('HLG and PQ phone footage receive SDR playback copies, alpha images composite over a lower track', async t => {
  const s = await new TestServer().start()
  t.after(() => s.close())
  const [hlg, pq, opacity, image] = await Promise.all(
    ['hdr-arib-std-b67.mov', 'hdr-smpte2084.mov', 'alpha.png', 'green.png'].map(n => s.media(n)),
  )
  const p = blank('HDR', 320, 180, 24)
  p.clips = [clip(hlg, 0, 1), clip(pq, 1, 1), clip(image, 2, 1)]
  p.overlays = [clip(opacity, 2, 1)]
  const project = await s.call('projects', 'POST', p, 201)
  const job = await s.render(project.id)
  await s.wait(job.id)
  for (const item of [hlg, pq]) {
    for (let n = 0; n < 120; n++) {
      const details = await s.call('media/' + item.id)
      assert.ok(details.hdr)
      if (details.preview === 'ready') break
      assert.notEqual(details.preview, 'failed', s.logs)
      await delay(250)
    }
    const metadata = probe(s.dir + '/media/' + item.id + '.proxy.mp4')
    const proxy = metadata.streams[0]
    assert.equal(proxy.codec_name, 'h264')
    assert.equal(proxy.color_transfer, 'bt709')
    assert.equal(proxy.color_primaries, 'bt709')
    assert.deepEqual([proxy.width, proxy.height], [320, 180])
  }
  const file = frames(s.output(job.id))
  assert.equal(file.count, 72)
  assert.ok(file.max(3) > 400 && file.max(33) > 400)
  color(file.color(60), [128, 254, 128], 12)
})

test('recover a fully probed upload interrupted between filesystem publication and commit', async t => {
  const { DatabaseSync } = await import('node:sqlite')
  const { copyFileSync, writeFileSync } = await import('node:fs')
  const s = await new TestServer().start()
  t.after(() => s.close())
  const video = await s.media('red.mp4')
  const metadata = await s.call('media/' + video.id)
  await s.stop()
  const db = new DatabaseSync(s.dir + '/cutroom.sqlite')
  const ids: string[] = []
  for (const published of [false, true]) {
    const id = crypto.randomUUID(),
      name = crypto.randomUUID() + '.upload'
    ids.push(id)
    db.prepare('INSERT INTO prepared_uploads VALUES (?,?,?)').run(
      id,
      name,
      JSON.stringify({ ...metadata, id, name: 'recover.mp4' }),
    )
    copyFileSync(
      s.dir + '/media/' + video.id + '.source',
      published ? s.dir + '/media/' + id + '.source' : s.dir + '/work/' + name,
    )
    copyFileSync(
      s.dir + '/media/' + video.id + '.poster.jpg',
      published ? s.dir + '/media/' + id + '.poster.jpg' : s.dir + '/work/' + id + '.jpg',
    )
  }
  db.close()
  const fragment = s.dir + '/work/' + crypto.randomUUID() + '.upload'
  writeFileSync(fragment, 'incomplete request body')
  await s.start()
  const list = await s.call('media')
  assert.equal(list.media.length, 3)
  assert.equal(existsSync(fragment), false)
  for (const id of ids) {
    assert.deepEqual(readFileSync(s.dir + '/media/' + id + '.source'), readFileSync(toFile('red.mp4')))
    assert.equal((await s.call('media/' + id)).name, 'recover.mp4')
  }
})

test('unequal audio and picture lengths keep sound offsets and hold the last decoded picture', async t => {
  const s = await new TestServer().start()
  t.after(() => s.close())
  const [long, late] = await Promise.all(['long-sound.mp4', 'late-sound.mp4'].map(n => s.media(n)))
  const p = blank('Longer soundtrack', 320, 180, 30)
  p.clips = [clip(long, 0, 3.5, { in: 2.5 }), clip(late, 1, 2.8)]
  const doc = await s.call<Project>('projects', 'POST', p, 201)
  const job = await s.render(doc.id)
  await s.wait(job.id)
  const output = s.output(job.id)
  const f = frames(output)
  color(f.color(0), red)
  color(f.color(29), red)
  color(f.color(30), blue)
  color(f.color(110), blue)
  const a = audio(output)
  assert.ok(a.rms(0.5) > 0.07 && a.rms(1.1) < 0.001 && a.rms(1.8) > 0.07 && a.rms(3.35) < 0.001)
  const wave = await s.call<{ peaks: number[]; step: number }>('media/' + late.id + '/wave')
  assert.ok(wave.peaks.slice(0, Math.floor(0.5 / wave.step)).every(n => n === 0))
  assert.ok(wave.peaks[Math.floor(0.85 / wave.step)] > 16)
  const section = await s.call<Job>(
    'projects/' + doc.id + '/exports?from=0.25&to=1.25',
    'POST',
    undefined,
    202,
  )
  await s.wait(section.id)
  const sample = frames(s.output(section.id))
  color(sample.color(0), red)
  color(sample.color(21), red)
  color(sample.color(22), blue)
  assert.equal(sample.count, 30)
})

test('source scene boundaries and EBU R128 analysis drive the exported audio trim', async t => {
  const s = await new TestServer().start()
  t.after(() => s.close())
  const [cuts, tone] = await Promise.all(['colorcuts.mp4', 'tone.wav'].map(n => s.media(n)))
  const scenes = await s.call<{ time: number; score: number }[]>('media/' + cuts.id + '/scenes', 'POST', {
    in: 0.25,
    out: 2.8,
  })
  assert.deepEqual(
    scenes.map(s => s.time),
    [0.75, 1.75],
  )
  const stats = await s.call<{ lufs: number; peakDb: number }>('media/' + tone.id + '/loudness', 'POST', {
    in: 0.25,
    out: 2.8,
  })
  approx(stats.lufs, -19, 0.25)
  approx(stats.peakDb, -18.06, 0.1)
  await s.call('media/' + tone.id + '/scenes', 'POST', {}, 400)
  await s.call('media/' + cuts.id + '/loudness', 'POST', {}, 400)
  await s.call('media/' + tone.id + '/loudness', 'POST', { speed: -1 }, 400)
  const p = blank('Trim', 320, 180, 30)
  p.audio = [clip(tone, 0, 1), clip(tone, 1, 1, { trimDb: 12 })]
  const doc = await s.call<Project>('projects', 'POST', p, 201)
  const job = await s.render(doc.id)
  await s.wait(job.id)
  const a = audio(s.output(job.id))
  approx(a.rms(1.5) / a.rms(0.5), 10 ** (12 / 20), 0.09)
})

test('version history survives restarts, preserves full JSON and allows explicit source deletion', async t => {
  const s = await new TestServer().start()
  t.after(() => s.close())
  const source = await s.media('red.mp4')
  const p = blank('Early', 320, 180, 30)
  p.clips = [clip(source, 0, 2, { speed: 1.25, rotation: 12 })]
  const first = await s.call<Project>('projects', 'POST', p, 201)
  const path = 'projects/' + first.id
  const next = await s.call<Project>(path, 'PUT', {
    ...first,
    name: 'Late',
    clips: [],
    titles: [title('Fin', 0, 1)],
  })
  await s.call(path, 'PUT', first, 409)
  await s.stop(true)
  await s.start()
  assert.deepEqual(await s.call(path + '/versions?version=1'), first)
  const versions = (await s.call(path + '/versions')).versions
  assert.equal(versions.length, 2)
  assert.deepEqual(
    versions.map((v: any) => [v.name, v.version, v.items, v.duration, v.missing]),
    [
      ['Late', 2, 1, 1, 0],
      ['Early', 1, 1, 1.6, 0],
    ],
  )
  await s.call('media/' + source.id, 'DELETE', undefined, 204)
  assert.equal((await s.call(path + '/versions')).versions[1].missing, 1)
  let latest = next
  for (let n = 0; n < 35; n++) latest = await s.call<Project>(path, 'PUT', { ...latest, name: 'Save ' + n })
  const recent = (await s.call(path + '/versions')).versions
  assert.ok(recent.length >= 30 && recent.length <= 32)
  assert.equal(recent[0].version, latest.version)
  assert.deepEqual(await s.call(path + '/versions?version=' + latest.version), latest)
  await s.call(path, 'DELETE', undefined, 204)
  await s.call(path + '/versions?version=' + latest.version, 'GET', undefined, 404)
  await s.call(path + '/versions', 'GET', undefined, 404)
})

test('anamorphic footage is displayed at square-pixel dimensions and alpha video retains transparency', async t => {
  const s = await new TestServer().start()
  t.after(() => s.close())
  const [wide, portrait, mov, webm] = await Promise.all(
    ['anamorphic.mp4', 'anamorphic-portrait.mov', 'prores-alpha.mov', 'alpha-vp9.webm'].map(n =>
      s.media(n),
    ),
  )
  assert.deepEqual([wide.width, wide.height], [320, 180])
  assert.deepEqual([portrait.width, portrait.height], [180, 320])
  const p = blank('Anamorphic', 320, 180, 30)
  p.clips = [clip(wide, 0, 1), clip(portrait, 1, 1)]
  const doc = await s.call<Project>('projects', 'POST', p, 201)
  const raw = await s.render(doc.id)
  await s.wait(raw.id)
  const f = frames(s.output(raw.id))
  color(f.color(4, 11), red)
  color(f.color(35, 112), red)
  color(f.color(35, 102), black)
  const composite = blank('Transparency', 320, 180, 30)
  composite.background = '#0000ff'
  composite.clips = [clip(mov, 0, 1), clip(webm, 1, 1), clip(wide, 2, 1)]
  const project = await s.call<Project>('projects', 'POST', composite, 201)
  const job = await s.render(project.id)
  await s.wait(job.id)
  const preview = await s.call('media/' + mov.id)
  assert.ok(preview.alpha && (await s.call('media/' + webm.id)).alpha)
  assert.equal(preview.preview, 'ready')
  const proxy = await fetch(s.base + '/api/media/' + mov.id + '/preview')
  assert.equal(proxy.headers.get('Content-Type'), 'video/webm')
  const movie = frames(s.output(job.id))
  color(movie.color(10), [127, 0, 127], 10)
  color(movie.color(40), [127, 0, 127], 10)
  color(movie.color(70, 11), red)
})

test('failure of a proxy, waveform or strip is finite and can be retried while retaining the project', async t => {
  const s = await new TestServer().start()
  t.after(() => s.close())
  const [red, phone] = await Promise.all([s.media('red.mp4'), s.media('phone.mov')])
  const doc = await s.call<Project>(
    'projects',
    'POST',
    { ...blank('Retry', 320, 180, 30), clips: [clip(red, 0, 1), clip(phone, 1, 1)] },
    201,
  )
  await s.stop()
  // Simulate a temporary read failure in this disposable test directory.
  function file(id: string, kind: string) {
    return join(s.dir, 'media', id + '.' + kind)
  }
  for (const m of [red, phone]) {
    renameSync(file(m.id, 'source'), file(m.id, 'held'))
    for (const kind of ['wave.json', 'strip.jpg', 'proxy.mp4']) rmSync(file(m.id, kind), { force: true })
  }
  await s.start()
  async function waitProcessing(success: boolean) {
    for (let attempt = 0; attempt < 300; attempt++) {
      const [a, b] = await Promise.all([s.call('media/' + red.id), s.call('media/' + phone.id)])
      if (
        success
          ? a.waveform === true &&
            a.thumbs > 0 &&
            b.thumbs > 0 &&
            b.preview === 'ready' &&
            b.proxy === 'ready'
          : a.waveform === false &&
            a.thumbs === 0 &&
            b.thumbs === 0 &&
            b.preview === 'failed' &&
            b.proxy === 'failed'
      )
        return
      await delay(100)
    }
    throw Error('Media did not reach its expected state. ' + s.logs.slice(-400))
  }
  await waitProcessing(false)
  for (const m of [red, phone]) {
    renameSync(file(m.id, 'held'), file(m.id, 'source'))
    await s.call('media/' + m.id + '/retry', 'POST', undefined, 202)
  }
  await waitProcessing(true)
  assert.deepEqual(await s.call('projects/' + doc.id), doc)
  const bytes = await (await fetch(s.base + '/api/media/' + red.id + '/file')).arrayBuffer()
  assert.deepEqual(Buffer.from(bytes), readFileSync(toFile('red.mp4')))
  const job = await s.render(doc.id)
  await s.wait(job.id)
})
