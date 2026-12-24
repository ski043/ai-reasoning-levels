import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtemp, readdir, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { after, before, test } from 'node:test'
import { render } from '../server/render.mjs'
import { transitionPlan, transitionFrame } from '../server/transitions.mjs'
import { validateProject } from '../server/validate.mjs'

const dir = await mkdtemp(join(process.cwd(), '.render-test-'))
const media = {}
const encode = (...args) =>
  execFileSync('ffmpeg', ['-nostdin', '-v', 'error', '-y', ...args], {
    maxBuffer: 32 * 1024 * 1024
  })

before(() => {
  const make = (id, type, width, height, hasAudio, args) => {
    const path = join(dir, id)
    // The originals have no extension in the media store.
    encode(...args, path)
    media[id] = { id, type, path, width, height, hasAudio }
  }
  make('red', 'video', 160, 120, true, [
    '-f',
    'lavfi',
    '-i',
    'color=red:s=160x120:r=24:d=5',
    '-f',
    'lavfi',
    '-i',
    'sine=frequency=1000:duration=5',
    '-c:v',
    'libx264',
    '-c:a',
    'aac',
    '-f',
    'mp4'
  ])
  make('blue', 'image', 90, 120, false, [
    '-f',
    'lavfi',
    '-i',
    'color=blue:s=90x120',
    '-frames:v',
    '1',
    '-c:v',
    'png',
    '-f',
    'image2pipe'
  ])
  make('tone', 'audio', null, null, true, [
    '-f',
    'lavfi',
    '-i',
    'sine=frequency=600:sample_rate=48000:duration=5',
    '-f',
    'wav'
  ])
  make('counter', 'video', 96, 54, false, [
    '-f',
    'lavfi',
    '-i',
    "color=black:s=96x54:r=24:d=8,geq=lum='mod(N,10)*20+36':cb=128:cr=128",
    '-c:v',
    'libx264',
    '-crf',
    '0',
    '-g',
    '30',
    '-f',
    'mp4'
  ])
  make('portrait', 'video', 54, 96, false, [
    '-display_rotation',
    '90',
    '-i',
    media.counter.path,
    '-c',
    'copy',
    '-f',
    'mp4'
  ])
})
after(() => rm(dir, { recursive: true, force: true }))

let id = 0
function clip(mediaId, start, duration, extra = {}) {
  return {
    id: String(++id),
    mediaId,
    start,
    in: 0,
    out: duration,
    fadeIn: 0,
    fadeOut: 0,
    volume: 1,
    ...extra
  }
}

async function movie(project) {
  project = { width: 160, height: 90, fps: 30, clips: [], audio: [], titles: [], ...project }
  const output = join(dir, 'test.mp4')
  const progress = [0]
  await render({
    project,
    media,
    output,
    signal: new AbortController().signal,
    onProgress: (p) => progress.push(p)
  })
  assert.deepEqual(
    progress.toSorted((a, b) => a - b),
    progress
  )
  assert.equal(progress.at(-1), 1)
  const [video, audio] = JSON.parse(
    execFileSync('ffprobe', ['-v', 'error', '-show_streams', '-of', 'json', output])
  ).streams
  assert.equal(video.codec_name, 'h264')
  assert.equal(video.width, project.width)
  assert.equal(video.height, project.height)
  const [n, d] = video.avg_frame_rate.split('/').map(Number)
  assert.ok(Math.abs(n / d - project.fps) < 0.0001)
  assert.equal(audio.codec_name, 'aac')
  assert.equal(audio.sample_rate, '48000')
  const rgb = encode('-i', output, '-pix_fmt', 'rgb24', '-f', 'rawvideo', 'pipe:1')
  const sound = encode('-i', output, '-ac', '1', '-f', 'f32le', 'pipe:1')
  const pcm = new Float32Array(sound.buffer, sound.byteOffset, sound.length / 4)
  return {
    frames: Number(video.nb_frames),
    pixel(frame, x = Math.floor(video.width / 2), y = Math.floor(video.height / 2)) {
      const i = 3 * ((frame * video.height + y) * video.width + x)
      return [...rgb.subarray(i, i + 3)]
    },
    rms(time) {
      const part = pcm.subarray(Math.round(time * 48000), Math.round(time * 48000) + 960)
      return Math.sqrt(part.reduce((sum, v) => sum + v * v, 0) / part.length)
    }
  }
}

test('picture, title, gaps, volume, overlapping audio and both fades follow the project clock', async () => {
  const { frames, pixel, rms } = await movie({
    clips: [clip('red', 0.2, 2.8, { in: 2, fadeIn: 0.2, fadeOut: 0.2 }), clip('blue', 1.2, 0.6)],
    audio: [clip('tone', 1.2, 1.1, { volume: 0.5 }), clip('tone', 1.4, 0.3, { volume: 0.5 })],
    titles: [{ start: 1.8, end: 2, x: 0.25, y: 0.75, size: 0.25, color: '#ffffff', text: 'Hi' }]
  })
  assert.equal(frames, 69)
  assert.ok(pixel(5)[0] < 5 && pixel(9)[0] > 105 && pixel(9)[0] < 145)
  assert.ok(pixel(12)[0] > 230 && pixel(12, 5, 45)[0] < 5, 'contained with black gutters')
  assert.ok(pixel(27)[0] > 105 && pixel(27)[0] < 145)
  assert.ok(pixel(30)[0] < 5 && pixel(35)[2] < 5)
  assert.ok(pixel(36)[2] > 230 && pixel(53)[2] > 230 && pixel(54)[2] < 5)
  const hasTitle = (f) => {
    for (let x = 29; x < 51; x++)
      for (let y = 60; y < 75; y++) {
        if (pixel(f, x, y).every((value) => value > 220)) return true
      }
    return false
  }
  assert.ok(!hasTitle(53) && hasTitle(54) && hasTitle(59) && !hasTitle(60))
  assert.ok(rms(0.12) < 0.001 && rms(0.48) > 0.08 && rms(1.03) < 0.001)
  assert.ok(rms(0.28) > 0.025 && rms(0.28) < 0.055 && rms(0.9) < 0.055)
  assert.ok(rms(1.27) > 0.035 && rms(1.27) < 0.055 && rms(1.52) > 0.08)
  assert.ok(rms(2.21) > 0.035)
})

test('every frame matches the source trim at six speeds across mixed frame rates', async () => {
  const clips = [0.25, 0.5, 1, 1.25, 2, 4].map((speed, i) =>
    clip('counter', i * 1.2, 2.25 + speed * 1.2, { in: 2.25, speed })
  )
  const { frames, pixel, rms } = await movie({ width: 96, height: 54, clips })
  assert.equal(frames, 216)
  for (let i = 0; i < frames; i++) {
    const c = clips[Math.floor(i / 36)]
    const sourceFrame = Math.floor((c.in + ((i % 36) / 30) * c.speed) * 24 + 1e-5)
    const expected = (((sourceFrame % 10) * 20 + 20) * 255) / 219
    assert.ok(Math.abs(pixel(i)[0] - expected) < 6, `output frame ${i}`)
  }
  assert.ok(rms(1) < 0.001)
})

test('phone rotation, mute, opacity, desaturation and picture-in-picture positioning', async () => {
  const { pixel, rms } = await movie({
    clips: [clip('portrait', 0, 0.5), clip('red', 0.5, 0.5, { muted: true, saturation: 0 })],
    overlays: [clip('blue', 0.1, 0.7, { scale: 0.5, x: 0.15, y: 0.5, opacity: 0.5, rotation: 90 })]
  })
  assert.ok(pixel(4, 24, 45)[2] > 110 && pixel(4, 24, 45)[2] < 145)
  assert.ok(pixel(4, 24, 20)[2] < 10)
  assert.ok(pixel(4)[0] > 50 && pixel(4, 120, 45)[0] < 5)
  const [r, g, b] = pixel(18)
  assert.ok(r > 45 && r < 65 && Math.abs(r - g) < 4 && Math.abs(b - g) < 4)
  assert.ok(rms(0.72) < 0.001)
})

test('single-frame cuts, fractional fps, odd dimensions and audio survive segment joins', async () => {
  const fps = 29.97
  const clips = Array.from({ length: 28 }, (_, i) =>
    clip(i % 2 ? 'red' : 'blue', i / fps, 1 / fps, { volume: 0 })
  )
  const { frames, pixel, rms } = await movie({
    width: 121,
    height: 91,
    fps,
    clips,
    audio: [clip('tone', 0, 28 / fps, { fadeIn: 0.8 })]
  })
  assert.equal(frames, 28)
  for (let i = 0; i < frames; i++) assert.ok(pixel(i)[i % 2 ? 0 : 2] > 230)
  assert.ok(rms(0.15) < rms(0.4) && rms(0.4) < rms(0.6) && rms(0.6) < rms(0.85))
})

test('cancellation interrupts encoding and removes temporary files', async () => {
  const signal = AbortSignal.timeout(100)
  await assert.rejects(
    render({
      project: { width: 1280, height: 720, fps: 30, clips: [clip('blue', 0, 300)], titles: [], audio: [] },
      media,
      output: join(dir, 'cancel.mp4'),
      signal
    }),
    { name: 'TimeoutError' }
  )
  assert.ok(!(await readdir(dir)).some((name) => name.startsWith('render-')))
})

test('dissolve blends the entire incoming scene, wipe reveals it from the left, dip crosses black', async () => {
  const clips = [
    clip('red', 0, 1),
    clip('blue', 1, 1, { transition: { type: 'dissolve', duration: 0.8 } }),
    clip('red', 2, 1, { transition: { type: 'wipe', duration: 0.8 } }),
    clip('blue', 3, 1, { transition: { type: 'dip', duration: 0.8 } })
  ]
  const { frames, pixel, rms } = await movie({ clips: clips.reverse() })
  assert.equal(frames, 120)
  const half = (n) => n > 112 && n < 144
  assert.ok(half(pixel(18)[0]) && half(pixel(18)[2]), '50/50 blend at 0.6 seconds')
  assert.ok(half(pixel(18, 30, 45)[0]), 'black padding is included in the dissolve')
  assert.ok(pixel(30)[2] > 230)
  assert.ok(rms(0.59) > 0.035 && rms(0.59) < 0.055)
  assert.ok(pixel(48, 60, 45)[0] > 230 && pixel(48, 100, 45)[2] > 230, 'wipe is at the center')
  assert.ok(pixel(60)[0] > 230 && rms(1.92) < 0.001 && rms(2.05) > 0.08)
  assert.ok(half(pixel(84)[0]) && pixel(90).every((v) => v < 5) && half(pixel(96)[2]))
  assert.ok(rms(2.79) > 0.035 && rms(2.79) < 0.055 && rms(3.04) < 0.001)
})

test('insufficient source handles hold the first frame, then play the source up to the exact cut', async () => {
  const clips = [
    clip('blue', 0, 1),
    clip('counter', 1, 1.5, { in: 0.5, speed: 2, transition: { type: 'wipe', duration: 0.5 } })
  ]
  const { frames, pixel } = await movie({ clips, width: 96, height: 54 })
  assert.equal(frames, 45)
  for (let i = 17; i < 45; i++) {
    const t = i / 30
    const sourceFrame = Math.floor(Math.max(0, 0.5 + (t - 1) * 2) * 24 + 1e-5)
    const expected = (((sourceFrame % 10) * 20 + 20) * 255) / 219
    assert.ok(Math.abs(pixel(i, 6, 22)[0] - expected) < 6, `output frame ${i} at source ${sourceFrame}`)
  }
  const plan = transitionPlan(clips)
  assert.equal(transitionFrame(plan, clips[1], 0.7).held, true)
  assert.equal(transitionFrame(plan, clips[1], 0.875).sourceTime, 0.25)
  assert.equal(transitionFrame(plan, clips[1], 0.875).gain, 0.5)
})

test('the incoming audio handle fades up, even when a render part starts before the cut', async () => {
  const clips = [
    clip('blue', 0, 1),
    clip('red', 1, 2.5, { in: 1.5, transition: { type: 'dissolve', duration: 0.8 } })
  ]
  // Force a graph boundary in the middle of the dissolve.
  const audio = Array.from({ length: 17 }, () => clip('tone', 0, 0.2, { volume: 0.01 }))
  audio.push(clip('tone', 0.42, 0.01, { volume: 0.01 }), clip('tone', 0.42, 0.01, { volume: 0.01 }))
  const { rms, pixel } = await movie({ clips, audio })
  assert.ok(rms(0.59) > 0.035 && rms(0.59) < 0.055)
  assert.ok(rms(0.97) > 0.075 && rms(1.05) > 0.08)
  assert.ok(pixel(18)[0] > 115 && pixel(18)[0] < 140)
})

test('only adjacent transitions take effect, with no overlap between a dip and the next wipe', () => {
  const clips = [
    clip('blue', 0, 1),
    clip('red', 1, 0.5, { transition: { type: 'dip', duration: 5 } }),
    clip('blue', 1.5, 1, { transition: { type: 'wipe', duration: 1 } }),
    clip('red', 3, 1, { transition: { type: 'dissolve', duration: 0.5 } })
  ]
  const plan = transitionPlan(clips)
  assert.equal(plan.get(clips[1].id).incoming.duration, 0.5)
  assert.equal(plan.get(clips[2].id).incoming.duration, 0.25)
  assert.equal(transitionFrame(plan, clips[1], 1.125).alpha, 0.5)
  assert.equal(transitionFrame(plan, clips[2], 1.125).active, false)
  assert.equal(transitionFrame(plan, clips[2], 1.375).wipe, 0.5)
  assert.equal(transitionFrame(plan, clips[3], 2.8).active, false)
  const project = { name: 'Transitions', width: 160, height: 90, fps: 30, clips, audio: [], titles: [] }
  const getMedia = (id) => ({ ...media[id], duration: 5 })
  validateProject(project, getMedia)
  for (const invalid of [
    null,
    {},
    { type: 'dip', duration: 0.001 },
    { type: 'wipe', duration: 6 },
    { type: 'unavailable', duration: 1 }
  ]) {
    clips[1].transition = invalid
    assert.throws(() => validateProject(project, getMedia), { status: 400 })
  }
})
