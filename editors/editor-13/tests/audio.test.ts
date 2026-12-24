import assert from 'node:assert/strict'
import { test } from 'node:test'
import { audibleSpans, duckCurve, levelAt, setLevel, timelineSpans, trimCurve } from '../src/shared/audio'
import { type Clip } from '../src/shared/model'
import { placeCue, wrapCaption } from '../src/shared/transcript'

const item = (extra: Partial<Clip> = {}): Clip => ({
  id: 'id',
  mediaId: 'm',
  in: 1,
  out: 5,
  start: 4,
  volume: 1,
  fadeIn: 0,
  fadeOut: 0,
  ...extra,
})
test('editing automation preserves the level on both sides of a trim', () => {
  const c = item()
  setLevel(c, 1, 0.25)
  setLevel(c, 2, 0)
  setLevel(c, 1.00001, 0.5)
  assert.deepEqual(c.levels, [
    { at: 0, value: 1 },
    { at: 1, value: 0.5 },
    { at: 2, value: 0 },
    { at: 4, value: 1 },
  ])
  assert.equal(levelAt(c.levels, 0.5), 0.75)
  const cut = trimCurve(c.levels, 0.7, 2.4)
  for (let t = 0; t < 1.7; t += 0.01)
    assert.ok(Math.abs(levelAt(cut, t) - levelAt(c.levels, 0.7 + t)) < 0.0001)
  assert.equal(levelAt(undefined, 2), 1)
  assert.equal(levelAt([], 2), 1)
})
test('silence detector respects source trims, padding, quiet gaps and retimed clips', () => {
  const c = item({ speed: 2 })
  const peaks = Array.from({ length: 600 }, (_, j) =>
    (j >= 150 && j < 200) || (j >= 210 && j < 220) || (j >= 400 && j < 450) ? 60 : 1,
  )
  const spans = audibleSpans(c, { step: 0.01, peaks }, -30, 0.4, 0.1)
  assert.equal(spans.length, 2)
  const times = timelineSpans(c, spans)
  const expected = [4.2, 4.65, 5.45, 5.8]
  ;[times[0].start, times[0].end, times[1].start, times[1].end].forEach((v, k) =>
    assert.ok(Math.abs(v - expected[k]) < 0.0001),
  )
  assert.deepEqual(audibleSpans(c, { step: 0.01, peaks }, -10, 0.4, 0.1), [])
})
test('ducking merges overlaps, ramps and clamps to the audible part of the selection', () => {
  const pts = duckCurve(
    item(),
    [
      { start: 1, end: 2 },
      { start: 5, end: 6 },
      { start: 6.1, end: 7 },
      { start: 9, end: 11 },
    ],
    0.22,
    0.25,
  )
  assert.deepEqual(pts, [
    { at: 0.75, value: 1 },
    { at: 1, value: 0.22 },
    { at: 3, value: 0.22 },
    { at: 3.25, value: 1 },
  ])
  assert.equal(levelAt(pts, 2.05), 0.22)
  assert.ok(Math.abs(levelAt(pts, 3.125) - 0.61) < 0.00001)
  assert.equal(levelAt(pts, 0), 1)
})
test('speech offsets, trims and speed map to the timeline in project time', () => {
  const clip = item({ speed: 2 })
  const cue = placeCue(clip, 1, { text: 'Hello', start: 0.5, end: 2 })
  assert.deepEqual(cue, { text: 'Hello', start: 4.75, end: 5.5 })
  assert.equal(placeCue(clip, 0, { text: 'Fine', start: 3, end: 4.25 }).end, 6)
  assert.equal(wrapCaption('A short line', 0.56), 'A short line')
  assert.equal(wrapCaption('Good morning from the mountains', 0.56), 'Good morning from\nthe mountains')
})
