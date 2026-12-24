// Full-length example with the same originals, animated titles and sound beds
// as the first run. Also exercise a UHD render on this host's real encoder.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { type HistoryJob, type Project } from '../src/shared/model'
import { ffmpeg, probe, TestServer, work } from './fixture'

const folder = join(work, 'production')
mkdirSync(folder, { recursive: true })
process.env.TMPDIR = folder
const s = await new TestServer().start()
try {
  const p = await s.call<Project>('starter', 'POST', undefined, 201)
  const start = Date.now()
  const job = await s.render(p.id)
  const n = 75
  const path = s.base + '/api/projects/' + p.id + '/frame?n=' + n + '&version=' + p.version
  const frame = await fetch(path, { method: 'POST' })
  assert.equal(frame.status, 200)
  const png = join(folder, 'cover.png')
  writeFileSync(png, new Uint8Array(await frame.arrayBuffer()))
  await s.call('projects/' + p.id + '/frame?n=99999', 'POST', undefined, 400)
  const updated = await s.call<Project>('projects/' + p.id, 'PUT', {
    ...p,
    name: 'Newer version',
    titles: [],
  })
  assert.equal((await fetch(path, { method: 'POST' })).status, 409)
  await s.wait(job.id, 0, 1200000)
  const file = s.output(job.id)
  const meta = probe(file)
  const [v, a] = meta.streams
  assert.deepEqual(
    [v.width, v.height, v.r_frame_rate, v.nb_frames, v.codec_name, a.codec_name],
    [1920, 1080, '30/1', '900', 'h264', 'aac'],
  )
  assert.ok(Math.abs(Number(meta.format.duration) - 30) <= 1 / 30)
  execFileSync(
    'ffmpeg',
    [
      '-v',
      'error',
      '-xerror',
      '-nostdin',
      '-threads',
      '2',
      '-i',
      file,
      '-map',
      '0:v',
      '-map',
      '0:a',
      '-f',
      'null',
      '-',
    ],
    { timeout: 240000 },
  )
  const samples = ffmpeg(['-i', file, '-vn', '-ar', '24000', '-ac', '1', '-f', 'f32le', 'pipe:1'])
  const floats = new Float32Array(samples.buffer, samples.byteOffset, samples.length / 4)
  assert.ok(floats.some(n => Math.abs(n) > 0.04))
  const extract = (path: string, time: number) =>
    ffmpeg([
      '-ss',
      String(time),
      '-i',
      path,
      '-an',
      '-frames:v',
      '1',
      '-vf',
      'scale=480:270',
      '-pix_fmt',
      'rgb24',
      '-f',
      'rawvideo',
      '-threads',
      '1',
      'pipe:1',
    ])
  const cover = extract(png, 0),
    video = extract(file, n / 30)
  assert.equal(cover.length, 480 * 270 * 3)
  assert.equal(video.length, cover.length)
  const mae = video.reduce((sum, c, i) => sum + Math.abs(c - cover[i]), 0) / video.length
  assert.ok(mae < 6, 'MP4 vs uncompressed cover MAE ' + mae)
  const details = (await s.call<{ exports: HistoryJob[] }>('exports')).exports[0]
  assert.equal(details.version, p.version)
  assert.equal(details.name, p.name)
  assert.equal(details.duration, 30)
  assert.equal(details.bytes, Number(meta.format.size))
  console.log(
    '✓ Full 30 s timeline, 900 frames, stereo AAC, all frames decoded, snapshot match MAE',
    mae.toFixed(2),
    'elapsed',
    Math.round((Date.now() - start) / 1000),
    'seconds',
  )
  const ultra = await s.call<Project>('projects/' + updated.id, 'PUT', {
    ...updated,
    width: 3840,
    height: 2160,
    fps: 24,
    clips: [{ ...p.clips[0], out: 1 }],
    titles: [{ ...p.titles[0], start: 0, end: 1 }],
    audio: [],
  })
  const uhd = await s.render(ultra.id)
  await s.wait(uhd.id, 0, 300000)
  const [picture, sound] = probe(s.output(uhd.id)).streams
  assert.deepEqual(
    [
      picture.width,
      picture.height,
      picture.r_frame_rate,
      picture.nb_frames,
      picture.codec_name,
      sound.codec_name,
    ],
    [3840, 2160, '24/1', '24', 'h264', 'aac'],
  )
  console.log('✓ UHD 3840 × 2160 animated title render')
} finally {
  await s.close()
}
