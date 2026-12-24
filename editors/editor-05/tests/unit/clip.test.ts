import assert from 'node:assert/strict';
import { test } from 'node:test';
import { clipLength, localTimeOf, sourceFrame, sourceTime, speedAt } from '../../shared/timeline/clip.ts';
import { fpsToRational, formatTimecode, parseTimecode } from '../../shared/timeline/time.ts';

const near = (a: number, b: number, eps = 1e-6) => assert.ok(Math.abs(a - b) <= eps, `${a} is not close to ${b}`);

test('a plain clip lasts as long as the part that is used', () => {
  near(clipLength({ in: 2.5, out: 6 }), 3.5);
  near(sourceTime({ in: 2.5, out: 6 }, 1), 3.5);
});

test('constant speed and reverse', () => {
  const clip = { in: 1, out: 5, speed: 2 };
  near(clipLength(clip), 2);
  near(sourceTime(clip, 1), 3);
  near(sourceTime({ ...clip, reverse: true }, 0), 5);
  near(sourceTime({ ...clip, reverse: true }, 2), 1);
  near(localTimeOf({ ...clip, reverse: true }, 2), 1.5);
});

test('speed ramps are exact in both directions', () => {
  const clip = { in: 2, out: 12, ramp: [{ p: 0, v: 1 }, { p: 0.5, v: 4 }, { p: 0.7, v: 0.5 }, { p: 1, v: 1 }] };
  const length = clipLength(clip);
  near(sourceTime(clip, 0), 2);
  near(sourceTime(clip, length), 12, 1e-6);
  let numeric = 0;
  for (let i = 0; i < 100000; i++) numeric += speedAt(clip, ((i + 0.5) / 100000) * length) * (length / 100000);
  near(numeric, 10, 1e-3);
  for (let i = 0; i <= 20; i++) {
    const t = (length * i) / 20;
    near(localTimeOf(clip, sourceTime(clip, t)), t, 1e-6);
  }
});

test('frame selection uses every source frame once at equal rates', () => {
  const seen = [];
  for (let k = 0; k < 60; k++) seen.push(sourceFrame({ in: 2.5, out: 4.5 }, k / 30, 30, 1000));
  assert.deepEqual(seen, Array.from({ length: 60 }, (_, i) => 75 + i));
  assert.equal(sourceFrame({ in: 0, out: 2, reverse: true }, 0, 30, 60), 59);
  assert.equal(sourceFrame({ in: 0, out: 2, reverse: true }, 59 / 30, 30, 60), 0);
});

test('frame rates and timecodes', () => {
  assert.deepEqual(fpsToRational(29.97), { num: 30000, den: 1001 });
  assert.deepEqual(fpsToRational(25), { num: 25, den: 1 });
  assert.equal(formatTimecode(61.5, 30), '00:01:01:15');
  assert.equal(parseTimecode('1:02', 30), 62);
  assert.equal(parseTimecode('1215', 30), 12.5);
  assert.equal(parseTimecode('00:00:12:15', 30), 12.5);
});
