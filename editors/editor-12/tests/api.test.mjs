// Runs against the actual HTTP process, FFmpeg, and a new local SQLite database.
// Run with node --test tests/api.test.mjs after setup.sh.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawn, execFileSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { once } from 'node:events'
import { setTimeout as delay } from 'node:timers/promises'

const output = (program, args) => execFileSync(program, ['-v', 'error', ...args])
const ffmpeg = (...args) => output('ffmpeg', args)
const probe = (path) => JSON.parse(output('ffprobe', ['-show_format', '-show_streams', '-of', 'json', path]))
const clip = (id, media, start, length) => ({
  id,
  mediaId: media.id,
  start,
  in: 0,
  out: length,
  volume: 1,
  fadeIn: 0,
  fadeOut: 0
})

test('HTTP API, media pipeline, snapshots, crash recovery and render', { timeout: 90000 }, async (t) => {
  const dir = mkdtempSync(join(process.cwd(), '.api-test-'))
  const file = (name) => join(dir, name)
  let server, url
  async function start(database = 'database') {
    server = spawn(process.execPath, ['server/index.mjs'], {
      env: { ...process.env, PORT: '0', DATA_DIR: file(database) },
      stdio: ['ignore', 'pipe', 'inherit']
    })
    const [data] = await Promise.race([
      once(server.stdout, 'data'),
      once(server, 'exit').then(() => {
        throw Error('Server did not start.')
      })
    ])
    url = data.toString().match(/http:\/\/localhost:\d+/)[0] + '/api'
  }
  async function stop(signal = 'SIGTERM') {
    if (server && server.exitCode === null && server.signalCode === null) {
      const exited = once(server, 'exit')
      server.kill(signal)
      await exited
    }
  }
  t.after(async () => {
    await stop()
    rmSync(dir, { recursive: true, force: true })
  })
  await start()
  const request = (path, method = 'GET', document) =>
    fetch(url + path, {
      method,
      headers: {
        'Content-Type': Buffer.isBuffer(document) ? 'application/octet-stream' : 'application/json'
      },
      body: Buffer.isBuffer(document) ? document : JSON.stringify(document)
    })
  const api = async (path, method, document, expected = 200) => {
    const response = await request(path, method, document)
    const body = response.status === 204 ? null : await response.json()
    assert.equal(response.status, expected, JSON.stringify({ path, method, body }))
    if (expected >= 400) assert.ok(body.error?.length)
    return body
  }
  const upload = (name) =>
    api('/media?name=' + encodeURIComponent(name), 'POST', readFileSync(file(name)), 201)
  const binary = async (path) => {
    const response = await request(path)
    assert.equal(response.status, 200, path)
    return Buffer.from(await response.arrayBuffer())
  }
  const waitFor = async (job, state = 'done') => {
    let progress = job.progress
    for (let retry = 0; retry < 400; retry++) {
      const next = await api('/exports/' + job.id)
      assert.ok(next.progress >= progress && next.progress <= 1)
      progress = next.progress
      if (next.status === state) return next
      assert.ok(['queued', 'running'].includes(next.status), JSON.stringify(next))
      await delay(50)
    }
    assert.fail('Export timed out.')
  }

  const project = { name: 'Session', width: 320, height: 180, fps: 30, clips: [], audio: [], titles: [] }
  await t.test('new database and JSON errors', async () => {
    assert.deepEqual(await api('/media'), { media: [] })
    assert.deepEqual(await api('/projects'), { projects: [] })
    for (const path of ['/media/missing/file', '/exports/missing', '/projects/missing', '/unknown']) {
      await api(path, 'GET', undefined, 404)
    }
    await api('/projects', 'POST', Buffer.from('{'), 400)
    await api('/media?name=no.mp4', 'POST', Buffer.from('Broken video'), 400)
    await api('/media?name=no.mp4', 'POST', Buffer.alloc(0), 400)
    assert.deepEqual(await api('/media'), { media: [] })
  })

  let av, music, rotated, image
  await t.test('uploads, rotation, proxy generation, byte ranges and thumbnails', async () => {
    ffmpeg(
      '-f',
      'lavfi',
      '-i',
      'color=red:size=256x144:r=24:d=3',
      '-f',
      'lavfi',
      '-i',
      'sine=frequency=440:duration=3',
      '-c:v',
      'libx264',
      '-c:a',
      'aac',
      file('red.mp4')
    )
    ffmpeg('-display_rotation', '90', '-i', file('red.mp4'), '-an', '-c', 'copy', file('phone.mov'))
    ffmpeg('-i', file('red.mp4'), '-vn', file('音楽 file.wav'))
    ffmpeg('-f', 'lavfi', '-i', 'color=blue:size=100x100', '-frames:v', '1', file('blue.png'))
    ffmpeg('-i', file('red.mp4'), '-c:v', 'ffv1', '-c:a', 'pcm_s16le', file('archive.mkv'))
    av = await upload('red.mp4')
    assert.equal(av.type, 'video')
    assert.equal(av.duration, 3)
    assert.equal(av.hasAudio, true)
    let archive
    ;[rotated, music, image, archive] = await Promise.all(
      ['phone.mov', '音楽 file.wav', 'blue.png', 'archive.mkv'].map(upload)
    )
    assert.deepEqual([rotated.width, rotated.height, rotated.hasAudio], [144, 256, false])
    assert.deepEqual([music.type, music.width, music.height, music.hasAudio], ['audio', null, null, true])
    assert.deepEqual([image.type, image.duration, image.width], ['image', null, 100])
    const all = (await api('/media')).media
    assert.equal(all.length, 5)
    assert.deepEqual(all[0], av)
    const range = await fetch(url + '/media/' + av.id + '/file', { headers: { Range: 'bytes=3-22' } })
    assert.equal(range.status, 206)
    assert.deepEqual(Buffer.from(await range.arrayBuffer()), readFileSync(file('red.mp4')).subarray(3, 23))
    const phone = file('phone-preview.mp4')
    writeFileSync(phone, await binary('/media/' + rotated.id + '/preview'))
    assert.equal(probe(phone).streams[0].side_data_list[0].rotation, 90)
    assert.deepEqual(await binary('/media/' + music.id + '/file'), readFileSync(file(music.name)))
    const peaks = await api('/media/' + av.id + '/waveform')
    assert.equal(peaks.peaks.length, 300)
    assert.ok(Math.max(...peaks.peaks) > 0.05)
    for (const path of [image.id + '/thumb', av.id + '/strip', image.id + '/preview']) {
      assert.ok((await binary('/media/' + path)).length)
    }
    const previews = await Promise.all([0, 1].map(() => binary('/media/' + archive.id + '/preview')))
    assert.deepEqual(...previews)
    writeFileSync(file('proxy.mp4'), previews[0])
    assert.deepEqual(
      probe(file('proxy.mp4')).streams.map((s) => s.codec_name),
      ['h264', 'aac']
    )
    await api('/media/' + archive.id, 'DELETE', undefined, 204)
    await api('/media/' + archive.id + '/file', 'GET', undefined, 404)
  })

  await t.test('a streaming voice recording gets a duration and seekable preview', async () => {
    const recording = ffmpeg(
      '-f',
      'lavfi',
      '-i',
      'sine=duration=1.5',
      '-c:a',
      'libopus',
      '-f',
      'webm',
      'pipe:1'
    )
    const voice = await api('/media?name=voice.webm', 'POST', recording, 201)
    assert.equal(voice.type, 'audio')
    assert.ok(Math.abs(voice.duration - 1.5) < 0.05)
    writeFileSync(file('indexed.webm'), await binary('/media/' + voice.id + '/preview'))
    assert.ok(Math.abs(Number(probe(file('indexed.webm')).format.duration) - 1.5) < 0.05)
  })

  let saved
  await t.test('project validation, media references and competing revisions', async () => {
    const first = clip('a', av, 0.2, 1)
    for (const invalid of [
      { mediaId: 'no' },
      { mediaId: music.id },
      { volume: 2.1 },
      { volume: -1 },
      { out: 5 },
      { in: -1 },
      { in: 1.1 },
      { start: -1 },
      { fadeOut: -1 },
      { speed: 0 }
    ]) {
      await api('/projects', 'POST', { ...project, clips: [{ ...first, ...invalid }] }, 400)
    }
    await api('/projects', 'POST', { ...project, audio: [clip('silent', rotated, 0, 1)] }, 400)
    await api('/projects', 'POST', { ...project, clips: [first, clip('b', image, 0.5, 3)] }, 400)
    const edit = {
      ...project,
      clips: [first, clip('b', image, 1.2, 0.8)],
      audio: [clip('c', music, 0.5, 0.5), clip('d', av, 0.5, 0.75)],
      titles: [
        { id: 'txt', text: 'Frame test', x: 0.5, y: 0.8, start: 0.2, end: 0.8, color: '#ffffff', size: 0.1 }
      ],
      markers: [{ id: 'm', time: 1, label: 'Cut' }],
      custom: 'retain me'
    }
    const doc = await api('/projects', 'POST', edit, 201)
    assert.equal(doc.version, 1)
    await api('/media/' + music.id, 'DELETE', undefined, 409)
    const path = '/projects/' + doc.id
    const races = await Promise.all(['First', 'Second'].map((name) => request(path, 'PUT', { ...doc, name })))
    assert.deepEqual(races.map((r) => r.status).sort(), [200, 409])
    saved = await api(path)
    assert.equal(saved.version, 2)
    assert.equal(saved.custom, 'retain me')
    await api(path, 'PUT', doc, 409)
    assert.deepEqual(await api(path), saved)
  })

  await t.test('queued snapshot survives edits, source deletion and restart', async () => {
    const long = await api(
      '/projects',
      'POST',
      { ...project, width: 1280, height: 720, clips: [clip('long', image, 0, 20)] },
      201
    )
    const submit = (doc) => api('/projects/' + doc.id + '/exports', 'POST', undefined, 202)
    const [busy1, busy2] = await Promise.all([submit(long), submit(long)])
    const job = await submit(saved)
    assert.deepEqual([job.status, job.progress, job.error], ['queued', 0, null])
    await api('/exports/' + job.id + '/file', 'GET', undefined, 409)
    const cancel = await submit(long)
    assert.equal((await api('/exports/' + cancel.id, 'DELETE')).status, 'cancelled')
    await api('/exports/' + cancel.id, 'DELETE', undefined, 409)
    await api('/projects/' + saved.id, 'PUT', { ...saved, width: 640, clips: [] })
    await api('/projects/' + saved.id, 'DELETE', undefined, 204)
    await api('/media/' + av.id, 'DELETE', undefined, 204)
    await api('/media/' + music.id, 'DELETE', undefined, 204)
    await api('/media/' + av.id + '/file', 'GET', undefined, 404)
    await api('/exports/' + busy1.id, 'DELETE')
    const running = await waitFor(job, 'running')
    await stop()
    await start()
    await api('/exports/' + busy2.id, 'DELETE')
    const done = await waitFor(running)
    assert.equal(done.progress, 1)
    await api('/exports/' + done.id, 'DELETE', undefined, 409)
    assert.equal((await api('/exports/' + cancel.id)).status, 'cancelled')
    const download = '/exports/' + done.id + '/file'
    const mp4 = await binary(download)
    writeFileSync(file('done.mp4'), mp4)
    const { streams, format } = probe(file('done.mp4'))
    assert.deepEqual(
      streams.map((s) => s.codec_name),
      ['h264', 'aac']
    )
    assert.deepEqual([streams[0].width, streams[0].height, streams[0].r_frame_rate], [320, 180, '30/1'])
    assert.ok(Math.abs(Number(format.duration) - 2) < 1 / 30)
    const pixel = (time) => [
      ...ffmpeg(
        '-ss',
        String(time),
        '-i',
        file('done.mp4'),
        '-frames:v',
        '1',
        '-vf',
        'crop=2:2:160:90,scale=1:1',
        '-pix_fmt',
        'rgb24',
        '-f',
        'rawvideo',
        '-'
      )
    ]
    assert.ok(Math.max(...pixel(0)) < 10)
    assert.ok(pixel(0.2)[0] > 230)
    assert.ok(pixel(1.2)[2] > 230)
    await stop('SIGKILL')
    await start()
    assert.deepEqual(await binary(download), mp4)
    assert.deepEqual(await api('/projects/' + long.id), long)
    assert.deepEqual(await binary('/media/' + image.id + '/file'), readFileSync(file(image.name)))
  })

  if (existsSync('dist/starter/manifest.json')) {
    await t.test('the starter is initialized just once and only on request', async () => {
      await stop()
      await start('starter')
      assert.deepEqual(await api('/media'), { media: [] })
      const [first, second] = await Promise.all([api('/starter', 'POST'), api('/starter', 'POST')])
      assert.deepEqual(first, second)
      assert.deepEqual((await api('/projects')).projects, [first.project])
      assert.deepEqual((await api('/media')).media, first.media)
      for (const m of first.media) {
        assert.deepEqual(await binary('/media/' + m.id + '/file'), readFileSync(join('dist/starter', m.name)))
      }
    })
  }
})
