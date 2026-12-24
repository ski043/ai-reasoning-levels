// A complete 10-minute delivery render. Keep it separate from the short suite
// because it encodes and then decodes every frame on the host machine.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { statSync } from 'node:fs'
import { setTimeout as delay } from 'node:timers/promises'
import { blank, type Project, type Job } from '../src/shared/model'
import { presets } from '../src/shared/equalizer'
import { fixtures, TestServer, ffmpeg, probe } from './fixture'

fixtures()
const server = await new TestServer().start()
try {
  const demo = await server.call<Project>('starter', 'POST', undefined, 201)
  const [tone, card] = await Promise.all([server.media('tone.wav'), server.media('green.png')])
  const p = blank('Ten-minute edit', 1280, 720, 24)
  p.clips = Array.from({ length: 120 }, (_, n) => {
    const speed = [1, 1.2, 1, 0.8][n % 4]
    return {
      ...demo.clips[n % demo.clips.length],
      id: 'shot-' + n,
      start: n * 5,
      in: 0.25,
      out: 0.25 + 5 * speed,
      speed,
      fadeOut: 0,
      transition: n > 0 && n % 3 === 0 ? { type: 'dissolve', duration: 0.6 } : undefined,
      contrast: n % 7 === 0 ? 1.08 : 1,
      motion:
        n % 8 === 0
          ? [
              { at: 0, x: 0.5, y: 0.5, rotation: 0, scale: 1, opacity: 1 },
              { at: 5, x: 0.5, y: 0.5, rotation: 0, scale: 1.18, opacity: 1 },
            ]
          : undefined,
    }
  })
  p.titles = Array.from({ length: 120 }, (_, n) => ({
    id: 'caption-' + n,
    text: 'Route ' + (n + 1) + ' · Into the mountains',
    start: n * 5 + 0.5,
    end: n * 5 + 3.75,
    x: 0.5,
    y: 0.85,
    size: 0.045,
    color: '#ffffff',
    bold: true,
    background: '#121416',
    caption: true,
    fadeIn: 0.15,
    fadeOut: 0.2,
    animation: n % 4 === 0 ? 'rise' : 'none',
  }))
  p.markers = Array.from({ length: 10 }, (_, n) => ({
    id: 'chapter-' + n,
    name: 'Part ' + (n + 1),
    time: n * 60,
    chapter: true,
  }))
  for (let i = 0; i < 20; i++) {
    const out = i === 19 ? 25 : 30
    p.audio.push({
      ...demo.audio[0],
      id: 'music-' + i,
      start: i * 30,
      out,
      fadeIn: 0.55,
      fadeOut: 1,
      equalizer: presets['Music under voice'],
      levels: [
        { at: 0, value: 0.85 },
        { at: out / 2, value: 0.6 },
        { at: out, value: 0.85 },
      ],
    })
    p.audio.push({ ...demo.audio[1], id: 'wind-' + i, start: i * 30, out, fadeIn: 1, fadeOut: 1 })
  }
  // A hard switch on both channels at exactly 09:58 makes even small drift
  // between the first picture and the end of the program observable.
  p.overlays = [
    {
      id: 'end-card',
      mediaId: card.id,
      start: 598,
      in: 0,
      out: 2,
      volume: 1,
      fadeIn: 0,
      fadeOut: 0,
      fit: 'stretch',
    },
  ]
  p.audio.push({
    id: 'sync',
    mediaId: tone.id,
    start: 598,
    in: 0,
    out: 2,
    volume: 1,
    fadeIn: 0,
    fadeOut: 0,
  })
  const project = await server.call<Project>('projects', 'POST', p, 201)
  const start = Date.now()
  const job = await server.render(project.id)
  const update = await server.call<Project>('projects/' + project.id, 'PUT', {
    ...project,
    name: 'Updated timeline',
    audio: [],
    overlays: [],
  })
  assert.equal(update.version, project.version + 1)
  let done = false,
    last = -1,
    prev = 0
  while (Date.now() - start < 7200000) {
    const state = await server.call<Job>('exports/' + job.id)
    assert.ok(state.progress >= prev && state.progress <= 1)
    prev = state.progress
    const pct = Math.floor(state.progress * 10) * 10
    if (pct > last) {
      console.log(pct + '%', Math.round((Date.now() - start) / 1000) + ' s')
      last = pct
    }
    if (state.status === 'done') {
      done = true
      break
    }
    if (state.status === 'failed' || state.status === 'cancelled')
      throw Error(state.error + ' ' + server.logs.slice(-1000))
    await delay(1250)
  }
  assert.ok(done && prev === 1)
  const path = server.output(job.id)
  const meta = probe(path)
  assert.deepEqual(
    meta.streams.slice(0, 2).map((v: { codec_name: string }) => v.codec_name),
    ['h264', 'aac'],
  )
  assert.equal(Number(meta.streams[0].nb_frames), 14400)
  assert.ok(Math.abs(Number(meta.format.duration) - 600) < 1 / 24)
  execFileSync(
    'ffmpeg',
    [
      '-nostdin',
      '-v',
      'error',
      '-xerror',
      '-threads',
      '2',
      '-i',
      path,
      '-map',
      '0:v',
      '-map',
      '0:a',
      '-f',
      'null',
      '-',
    ],
    { timeout: 600000 },
  )
  const samples = ffmpeg([
    '-ss',
    '597.5',
    '-i',
    path,
    '-t',
    '1',
    '-vn',
    '-ar',
    '48000',
    '-ac',
    '1',
    '-f',
    'f32le',
    'pipe:1',
  ])
  const floats = new Float32Array(samples.buffer, samples.byteOffset, samples.length / 4)
  const offset = floats.findIndex(v => Math.abs(v) > 0.02) / 48000 - 0.5
  assert.ok(Math.abs(offset) < 0.025, 'Audio offset ' + offset)
  const frames = ffmpeg([
    '-ss',
    '597.875',
    '-i',
    path,
    '-frames:v',
    '6',
    '-an',
    '-vf',
    'crop=64:64,scale=2:2',
    '-pix_fmt',
    'rgb24',
    '-threads',
    '1',
    '-f',
    'rawvideo',
    'pipe:1',
  ])
  assert.equal(frames.length, 6 * 2 * 2 * 3)
  for (let n = 0; n < 6; n++) {
    const base = n * 12
    const green = frames[base + 1] > 235 && frames[base] < 15 && frames[base + 2] < 15
    assert.equal(green, n >= 3, 'End card at relative frame ' + n)
  }
  console.log(
    '✓ 10 min, 120 shots, 120 timed captions, 14,400 frames fully decoded. Audio offset at 09:58',
    Math.round(offset * 1000),
    'ms. File',
    Math.round(statSync(path).size / 1e6),
    'MB.',
  )
} finally {
  await server.close()
}
