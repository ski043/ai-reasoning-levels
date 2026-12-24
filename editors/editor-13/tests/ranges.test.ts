import assert from 'node:assert/strict'
import test from 'node:test'
import { levelAt } from '../src/shared/audio'
import {
  type AssetMap,
  type Clip,
  type Project,
  activeAt,
  blank,
  duration,
  envelope,
  endOf,
  lengthOf,
  sourceTime,
  transformAt,
} from '../src/shared/model'
import { cutRanges, removeRanges } from '../src/shared/ranges'
import { validateProject } from '../src/shared/validation'

const movie = {
  id: 'vid',
  name: 'Take',
  type: 'video' as const,
  duration: 30,
  width: 320,
  height: 180,
  hasAudio: true,
  bytes: 3000,
  mime: 'video/mp4',
  codec: 'h264',
  direct: true,
}
const assets: AssetMap = {
  vid: movie,
  still: { ...movie, id: 'still', type: 'image', duration: null, hasAudio: false },
}
const base: Clip = {
  id: 'c',
  mediaId: 'vid',
  start: 0,
  in: 2,
  out: 14,
  volume: 1,
  fadeIn: 5,
  fadeOut: 4,
  speed: 1.5,
}
const near = (a: number, b: number) => assert.ok(Math.abs(a - b) < 1e-7, a + ' vs ' + b)

test('fractional transcript cuts merge and retain motion, levels, fade phases, stills and locks', () => {
  const p: Project = blank('Review', 640, 360, 30)
  const c: Clip = {
    ...base,
    groupId: 'session',
    motion: [
      { at: 0, x: 0, y: 0, scale: 1, rotation: 0, opacity: 1 },
      { at: 8, x: 1, y: 1, scale: 1.7, rotation: 60, opacity: 0.5 },
    ],
    easing: 'smooth',
    levels: [
      { at: 0, value: 0.8 },
      { at: 2, value: 0.9 },
      { at: 6, value: 0.35 },
      { at: 8, value: 1 },
    ],
  }
  p.clips = [c]
  p.audio = [{ ...c, id: 'voice' }]
  p.overlays = [
    { ...base, id: 'picture', mediaId: 'still', in: 0, out: 8, speed: 1 },
    { ...base, id: 'hold', in: 0, out: 8, speed: 1, freeze: 1.5 },
  ]
  p.tracks = [{ id: 'fixed', group: 'titles', name: 'Logo', locked: true }]
  const title = {
    text: 'Passage',
    start: 1.01,
    end: 2.04,
    x: 0.5,
    y: 0.8,
    size: 0.05,
    color: '#ffffff',
    caption: true,
  }
  p.titles = [
    { ...title, id: 'lock', track: 'fixed' },
    { ...title, id: 'first' },
    { ...title, id: 'second', start: 2, end: 3 },
    { ...title, id: 'last', start: 5, end: 5.99 },
  ]
  const spans = p.titles.slice(1)
  const original = JSON.stringify(p)
  const cuts = cutRanges([...spans].reverse(), p.fps, duration(p))
  assert.deepEqual(cuts, [
    { start: 31 / 30, end: 3 },
    { start: 5, end: 6 },
  ])
  for (const ripple of [false, true]) {
    const next = { ...p, ...removeRanges(p, assets, spans, ripple) }
    validateProject(next, id => assets[id])
    assert.equal(JSON.stringify(p), original)
    assert.deepEqual(next.titles, [p.titles[0]])
    assert.equal(next.clips.length, 3)
    assert.equal(next.audio.length, 3)
    assert.equal(next.overlays!.length, 6)
    assert.equal(new Set(next.clips.map(v => v.groupId)).size, 3)
    for (const i of next.overlays!) {
      assert.equal(i.in, 0)
      if (i.mediaId === movie.id) assert.equal(i.freeze, 1.5)
    }
    const times = [
      [0, 31 / 30],
      [3, 5],
      [6, 8],
    ]
    let cursor = 0
    for (let n = 0; n < 3; n++) {
      const item = next.clips[n]
      const [a, b] = times[n]
      near(item.start, ripple ? cursor : a)
      near(lengthOf(item), b - a)
      assert.equal(item.groupId, next.audio[n].groupId)
      for (let f = 0; f < (b - a) * 30 - 1e-5; f++) {
        const t = f / 30
        near(sourceTime(item, item.start + t), sourceTime(c, a + t))
        near(envelope(c, a + t), envelope(item, t))
        near(levelAt(c.levels, a + t), levelAt(item.levels, t))
        near(transformAt(c, a + t).x, transformAt(item, t).x)
        near(transformAt(c, a + t).rotation, transformAt(item, t).rotation)
      }
      cursor += b - a
    }
    near(duration(next), ripple ? cursor : 8)
  }
})
test('cutting a locked member of a linked take is atomic and cannot desynchronize its tracks', () => {
  const p = blank()
  p.clips = [{ ...base, groupId: 'pair' }]
  p.audio = [{ ...base, groupId: 'pair', id: 'mic' }]
  p.tracks = [{ id: 'audio', group: 'audio', name: 'Mic', locked: true }]
  const old = JSON.stringify(p)
  assert.throws(() => removeRanges(p, assets, [{ start: 1, end: 3 }], true), /Unlock/)
  assert.equal(JSON.stringify(p), old)
  delete p.clips[0].groupId
  const next = { ...p, ...removeRanges(p, assets, [{ start: 1, end: 3 }], true) }
  assert.equal(next.audio, p.audio)
  near(endOf(next.clips.at(-1)!), 6)
})
test('long extracts at fractional frame rates do not accumulate drift', () => {
  const p = blank('Hour', 640, 360, 30000 / 1001)
  p.clips = Array.from({ length: 1200 }, (_, n) => ({
    ...base,
    id: 'shot' + n,
    start: 3 * n,
    in: 0,
    out: 3,
    speed: 1,
    fadeIn: 0,
    fadeOut: 0,
  }))
  const spans = p.clips.map(c => ({ start: c.start + 0.37, end: c.start + 1.76 }))
  const cuts = cutRanges(spans, p.fps, duration(p))
  const next = { ...p, ...removeRanges(p, assets, spans, true) }
  validateProject(next, id => assets[id])
  assert.equal(next.clips.length, 2400)
  const count = cuts.reduce((n, c) => n + Math.round((c.end - c.start) * p.fps), 0)
  near(duration(next), 3600 - count / p.fps)
  assert.ok(activeAt(next.clips.at(-1)!, duration(next) - 0.1))
  for (let j = 1; j < next.clips.length; j++) near(next.clips[j].start, endOf(next.clips[j - 1]))
})
