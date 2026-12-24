import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawn, execFileSync } from 'node:child_process'
import fs from 'node:fs'
import { once } from 'node:events'
import { setTimeout as wait } from 'node:timers/promises'
import { blank } from '../shared/model.js'

test('API, original streams, render clocks, restart, snapshot retention and concurrency', async (t) => {
  const dir = fs.mkdtempSync('.test-server-')
  let server, base
  async function start() {
    server = spawn('./start.sh', {
      env: { ...process.env, PORT: '0', DATA_DIR: dir + '/database' },
      stdio: ['ignore', 'pipe', 'inherit'],
    })
    base = (await once(server.stdout, 'data'))[0].toString().trim().split(' ').at(-1) + '/api/'
  }
  async function stop() {
    server.kill('SIGTERM')
    await once(server, 'close')
  }
  t.after(async () => {
    if (server?.exitCode == null) await stop()
    fs.rmSync(dir, { force: true, recursive: true })
  })
  const request = async (p, expected = 200, method = 'GET', data) => {
    const r = await fetch(base + p, { method, body: Buffer.isBuffer(data) ? data : JSON.stringify(data) })
    const result = r.status === 204 ? null : await r.json()
    assert.equal(r.status, expected, p + ' ' + JSON.stringify(result))
    if (expected >= 400) assert.ok(result.error)
    return result
  }
  const ff = (...args) =>
    execFileSync('ffmpeg', ['-v', 'error', '-y', ...args], { maxBuffer: 32 * 1024 ** 2 })
  const load = (n, ...args) => {
    ff(...args, dir + '/' + n)
    return request('media?name=' + n, 201, 'POST', fs.readFileSync(dir + '/' + n))
  }
  const clip = (m, id, start, out = 1) => ({
    id,
    start,
    in: 0,
    out,
    mediaId: m.id,
    volume: 1,
    fadeIn: 0,
    fadeOut: 0,
  })
  const post = (p) => request('projects', 201, 'POST', p)
  async function render(id) {
    return request('projects/' + id + '/exports', 202, 'POST')
  }
  async function finish(j) {
    let last = 0
    for (let i = 0; i < 500; i++) {
      const s = await request('exports/' + j.id)
      assert.ok(s.progress >= last && s.progress <= 1)
      last = s.progress
      if (s.status === 'done') {
        assert.equal(last, 1)
        const out = dir + '/' + j.id + '.mp4'
        fs.writeFileSync(
          out,
          Buffer.from(await (await fetch(base + 'exports/' + j.id + '/file')).arrayBuffer()),
        )
        return out
      }
      assert.notEqual(s.status, 'failed', s.error)
      await wait(100)
    }
    assert.fail('export timeout')
  }
  await start()
  assert.deepEqual(await request('media'), { media: [] })
  await request('media?name=error.mp4', 400, 'POST', Buffer.from('bad input'))
  const [v, im, a, silent] = await Promise.all([
    load(
      'av.mp4',
      '-f',
      'lavfi',
      '-i',
      'color=red:size=320x240:rate=24:d=2',
      '-f',
      'lavfi',
      '-i',
      'sine=frequency=880:duration=2',
      '-c:v',
      'libx264',
      '-c:a',
      'aac',
    ),
    load('still.png', '-f', 'lavfi', '-i', 'color=blue:s=320x90', '-frames:v', '1'),
    load('tone.wav', '-f', 'lavfi', '-i', 'sine=frequency=440:duration=4'),
    load(
      'silent.mp4',
      '-f',
      'lavfi',
      '-i',
      'testsrc2=size=320x240:rate=60000/1001:duration=2',
      '-c:v',
      'libx264',
    ),
  ])
  assert.equal(v.hasAudio, true)
  assert.equal(im.duration, null)
  assert.equal(a.width, null)
  assert.equal(silent.hasAudio, false)
  const rot = await load('rot.mov', '-display_rotation', '90', '-i', dir + '/silent.mp4', '-c', 'copy')
  assert.equal(rot.width, 240)
  assert.equal(rot.height, 320)
  const original = fs.readFileSync(dir + '/av.mp4')
  for (const [range, result] of [
    ['bytes=5-12', original.subarray(5, 13)],
    ['bytes=-50', original.subarray(-50)],
    ['bytes=14-', original.subarray(14)],
  ]) {
    const r = await fetch(base + 'media/' + v.id + '/file', { headers: { Range: range } })
    assert.equal(r.status, 206)
    assert.deepEqual(Buffer.from(await r.arrayBuffer()), result)
  }
  const data = {
    ...blank(),
    width: 320,
    height: 180,
    fps: 30,
    clips: [
      { ...clip(v, 'v', 0.4, 1.25), in: 0.25, fadeIn: 0.2 },
      clip(im, 'im', 1.4, 0.6),
      clip(rot, 'rot', 2.25, 0.75),
    ],
    audio: [{ ...clip(a, 'music', 2, 1), volume: 0.35, fadeOut: 0.5 }],
    titles: [
      { text: 'Test', start: 3, end: 3.5, x: 0.5, y: 0.5, size: 0.2, color: '#00ff00', id: 'title' },
    ],
    custom: { a: true },
  }
  await request('projects', 400, 'POST', { ...data, clips: [clip(a, 'music', 0)] })
  await request('projects', 400, 'POST', { ...data, clips: [clip(v, 'a', 0), clip(v, 'b', 0.5)] })
  await request('projects', 400, 'POST', { ...data, clips: [clip(v, 'a', 0, 5)] })
  const p = await post(data)
  const url = 'projects/' + p.id
  const statuses = await Promise.all(
    [1, 2].map((i) =>
      fetch(base + url, { method: 'PUT', body: JSON.stringify({ ...p, name: 'v' + i }) }).then(
        (r) => r.status,
      ),
    ),
  )
  assert.deepEqual(statuses.sort(), [200, 409])
  assert.equal((await request(url)).version, 2)
  assert.deepEqual((await request(url)).custom, p.custom)
  await request('media/' + v.id, 409, 'DELETE')
  const j = await render(p.id)
  await request('exports/' + j.id + '/file', 409)
  await request(url, 204, 'DELETE')
  await request('media/' + v.id, 204, 'DELETE')
  await request('media/' + v.id + '/file', 404)
  await stop()
  await start()
  const out = await finish(j)
  await request('exports/' + j.id, 409, 'DELETE')
  const meta = JSON.parse(
    execFileSync('ffprobe', ['-v', 'error', '-show_streams', '-of', 'json', out]),
  ).streams
  assert.equal(meta[0].nb_frames, '105')
  assert.equal(meta[0].codec_name, 'h264')
  assert.equal(meta[1].codec_name, 'aac')
  const colors = ff('-i', out, '-vf', 'scale=1:1', '-pix_fmt', 'rgb24', '-f', 'rawvideo', '-')
  const pixel = (n) => [...colors.subarray(n * 3, n * 3 + 3)]
  console.log(
    'frames',
    [11, 12, 13, 15, 19, 41, 42, 59, 60, 68, 89, 95].map((i) => [i, pixel(i)]),
  )
  assert.ok(pixel(11)[0] < 5 && pixel(13)[0] > 15 && pixel(15)[0] > 75 && pixel(19)[0] > 170)
  assert.ok(pixel(41)[0] > 170 && pixel(42)[2] > 95 && pixel(59)[2] > 95 && pixel(60)[2] < 5)
  assert.ok(pixel(68)[0] > 30 && pixel(89)[2] > 30 && pixel(95)[1] > 0)
  const pcm = ff('-i', out, '-vn', '-ar', '48000', '-ac', '1', '-f', 'f32le', '-')
  const samples = new Float32Array(pcm.buffer, pcm.byteOffset, pcm.length / 4)
  const rms = (t) =>
    Math.sqrt(
      samples.slice(Math.floor(48000 * t), Math.floor(48000 * t) + 2400).reduce((n, v) => n + v * v, 0) /
        2400,
    )
  console.log('audio', [0.1, 0.44, 0.6, 1.1, 1.55, 2.1, 2.9, 3.1].map(rms))
  assert.ok(
    rms(0.1) < 0.001 &&
      rms(0.44) > 0 &&
      rms(0.44) < rms(0.6) &&
      rms(1.55) < 0.001 &&
      rms(2.1) > rms(2.9) &&
      rms(3.1) < 0.001,
  )
  const complex = await post({
    ...data,
    clips: [
      {
        ...clip(silent, 'a', 0, 1.8),
        speed: 0.5,
        brightness: 0.85,
        saturation: 0.2,
        contrast: 1.1,
        rotation: 90,
        flip: true,
      },
    ],
    overlays: [
      {
        ...clip(im, 'b', 0.5, 2.5),
        fadeIn: 0.5,
        opacity: 0.5,
        scale: 0.4,
        motion: [
          { at: 0, x: 0.2, y: 0.3 },
          { at: 1, x: 0.8, y: 0.7 },
        ],
      },
    ],
    titles: Array.from({ length: 24 }, (_, i) => ({
      ...data.titles[0],
      id: 'title' + i,
      start: i * 0.15,
      end: i * 0.15 + 0.14,
    })),
    fps: 29.97,
  })
  const batch = await Promise.all([render(complex.id), render(complex.id), render(complex.id)])
  const cancel = await request('exports/' + batch[2].id, 200, 'DELETE')
  assert.equal(cancel.status, 'cancelled')
  const files = await Promise.all(batch.slice(0, 2).map(finish))
  const check = JSON.parse(
    execFileSync('ffprobe', ['-v', 'error', '-show_streams', '-of', 'json', files[0]]),
  ).streams
  assert.equal(+check[0].nb_frames, 108)
  assert.ok(Math.abs(+check[1].duration - 3.604) < 0.03)
  const audio = await post({ ...blank(), width: 160, height: 90, audio: [clip(a, 'sound', 0)] })
  await finish(await render(audio.id))
})
