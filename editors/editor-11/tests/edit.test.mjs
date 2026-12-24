import test from 'node:test'
import assert from 'node:assert/strict'
import { Studio, arrange, makeClip, move, trim } from '../src/model.ts'
import { duration, end, playbackClips, geometry } from '../shared/edit.js'
const media = { id: 'a', duration: 30, width: 1920, height: 1080, hasAudio: true, type: 'video' }
const item = (start, out = 3) => ({ ...makeClip(media, start), out })
const project = () => ({
  id: 'edit',
  version: 1,
  name: 'Local',
  width: 1280,
  height: 720,
  fps: 30,
  clips: [item(0), item(3), item(6)],
  overlays: [],
  audio: [],
  titles: [],
})

test('trim respects source limits, playback speed, fades and still-image timing', () => {
  const shot = { ...item(5, 12), in: 2, speed: 2, fadeIn: 1 }
  const start = trim(shot, 'left', 0, media, 24)
  assert.equal(start.start, 4)
  assert.equal(start.in, 0)
  assert.equal(end(start), end(shot))
  const short = trim(shot, 'right', 5.25, media, 24)
  assert.equal(short.out, 2.5)
  assert.equal(short.fadeIn, 0.25)
  const image = trim(item(2), 'left', 3, { ...media, type: 'image', duration: null }, 30)
  assert.equal(image.in, 0)
  assert.equal(image.out, 2)
  assert.equal(image.start, 3)
})
test('primary track insertion, moving across cuts and leaving gaps', () => {
  const { clips } = project()
  const [a, b, c] = clips
  const reordered = arrange(clips, move(c, 0.2), true)
  assert.deepEqual(
    reordered.map((i) => i.id),
    [c, a, b].map((i) => i.id),
  )
  const inserted = arrange(clips, item(3, 1.5))
  assert.deepEqual(
    inserted.map((i) => i.start),
    [0, 3, 4.5, 7.5],
  )
  const moved = arrange(clips, move(b, 15), true)
  assert.deepEqual(
    moved.map((i) => i.start),
    [0, 6, 15],
  )
  assert.equal(end(moved[2]), 18)
})
test('transition handles are transient, crop geometry preserves the visible aspect', () => {
  const p = project()
  p.clips[1].transition = 'dissolve'
  const mix = playbackClips(p)
  assert.equal(mix[1].fadeIn, 0.6)
  assert.equal(end(mix[0]), 3.6)
  assert.equal(end(p.clips[0]), 3)
  assert.equal(duration(p.clips[1]), 3)
  assert.deepEqual(geometry(p, { cropLeft: 0.25, cropRight: 0.25 }, media), { w: 640, h: 720 })
})
test('split, history, grouped slider edits, detached sound and a durable draft', () => {
  const drafts = new Map()
  Object.assign(globalThis, { window: { setTimeout: () => 0 }, document: { title: '' } })
  Object.defineProperty(globalThis, 'localStorage', {
    value: { setItem: (k, v) => drafts.set(k, v) },
    configurable: true,
  })
  const app = new Studio()
  app.setMedia([media])
  app.p = project()
  const c = app.p.clips[0]
  app.select({ lane: 'clips', id: c.id })
  app.split(1.25)
  assert.equal(app.p.clips.length, 4)
  assert.equal(app.p.clips[0].out, 1.2666666666666666)
  assert.equal(app.current.in, app.p.clips[0].out)
  app.change({ volume: 0.8 }, 'gain')
  app.change({ volume: 0.5 }, 'gain')
  app.undo()
  assert.equal(app.current.volume, 1)
  app.undo(true)
  assert.equal(app.current.volume, 0.5)
  app.detach()
  assert.equal(app.p.clips[1].muted, true)
  assert.equal(app.p.audio[0].volume, 0.5)
  assert.equal(JSON.parse([...drafts.values()].at(-1)).p.audio.length, 1)
  app.undo()
  assert.equal(app.p.audio.length, 0)
})
