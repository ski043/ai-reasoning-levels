import assert from 'node:assert/strict'
import { test } from 'node:test'
import { normalization } from '../src/shared/analysis'
import { parseTime, timecode } from '../src/shared/model'
import { divideCue } from '../src/shared/transcript'

test('frame fields round-trip across second, minute and hour boundaries at fractional rates', () => {
  for (const fps of [24, 23.976, 24000 / 1001, 25, 29.97, 30000 / 1001, 30, 59.94, 60, 120, 240]) {
    for (const s of [0, 1, 2, 15, 32, 59, 60, 2400, 3599, 3600, 36000, 86400]) {
      for (let offset = -2; offset < 4; offset++) {
        const n = Math.max(0, Math.floor(s * fps) + offset)
        const value = timecode(n / fps, fps)
        assert.equal(Math.round(parseTime(value, fps) * fps), n, fps + ' fps ' + value)
      }
    }
    assert.equal(parseTime('01:02:03', fps), 3723)
    assert.equal(parseTime('1.5', fps), 1.5)
  }
})
test('caption boundaries can be selected by caret or playhead without breaking emoji', () => {
  const cue = { start: 1, end: 3, text: 'Take this shot' }
  assert.deepEqual(divideCue(cue, 30, 2.5), { left: 'Take this', right: 'shot', time: 2.5 })
  assert.deepEqual(divideCue(cue, 30, 2.5, 4), { left: 'Take', right: 'this shot', time: 2.5 })
  const icon = '👩🏽‍💻'
  assert.equal(divideCue({ ...cue, text: icon + 'a' }, 30, 2)?.left, icon)
  assert.equal(divideCue({ ...cue, text: icon }, 30, 2), undefined)
})
test('normalization caps true peaks and handles gated and silent material', () => {
  assert.equal(normalization({ lufs: -24, peakDb: -0.6 }, -14)?.trimDb, -0.4)
  assert.equal(normalization({ lufs: -24, peakDb: -12 }, -16)?.trimDb, 8)
  assert.equal(normalization({ lufs: null, peakDb: -8 }, -3, true)?.trimDb, 5)
  assert.equal(normalization({ lufs: null, peakDb: null }, -3, true), undefined)
})
