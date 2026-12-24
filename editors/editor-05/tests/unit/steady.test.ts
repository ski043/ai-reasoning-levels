import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import type { MediaItem } from '../../shared/model/types.ts';
import { isSteady, MOTION_FRAMES, piecesFor, Steadier, steadyLimit, type Correction } from '../../shared/render/steady.ts';
import { Tracker, type Movement } from '../../server/media/tracker.ts';

/** Finding out how the camera moved, and taking the shake out of its path. */

/** Smooth noise without an edge, made of waves in all directions. */
const WAVES = Array.from({ length: 60 }, (_, i) => {
  const angle = i * 2.399963;
  const length = 9 * 1.045 ** i;
  return { x: (Math.cos(angle) * 2 * Math.PI) / length, y: (Math.sin(angle) * 2 * Math.PI) / length, at: i * 1.7, size: 3.2 * (length / 9) ** 0.45 };
});
const scene = (x: number, y: number): number => WAVES.reduce((sum, w) => sum + w.size * Math.sin(w.x * x + w.y * y + w.at), 128);

interface Pose { x: number; y: number; turn: number; size: number }
/** The scene, with its content moved, turned and sized around the middle. */
function film(width: number, height: number, { x, y, turn, size }: Pose, light = 0): Uint8Array {
  const out = new Uint8Array(width * height);
  const [c, s] = [Math.cos(-turn) / size, Math.sin(-turn) / size];
  for (let j = 0; j < height; j++) for (let i = 0; i < width; i++) {
    const [u, v] = [i + 0.5 - width / 2 - x, j + 0.5 - height / 2 - y];
    out[j * width + i] = Math.max(0, Math.min(255, Math.round(scene(c * u - s * v, s * u + c * v) + light)));
  }
  return out;
}
/** Movement from one pose to the next, in the units of the tracker. */
function between(a: Pose, b: Pose, height: number): Movement {
  const [size, turn] = [b.size / a.size, b.turn - a.turn];
  const [c, s] = [size * Math.cos(turn), size * Math.sin(turn)];
  return { dx: (b.x - (c * a.x - s * a.y)) / height, dy: (b.y - (s * a.x + c * a.y)) / height, turn, zoom: Math.log(size) };
}

describe('tracker', () => {
  const [width, height] = [256, 144];
  const poses: Pose[] = [
    { x: 0, y: 0, turn: 0, size: 1 }, { x: 0.4, y: -0.3, turn: 0, size: 1 }, { x: 7.6, y: 4.1, turn: 0.012, size: 1.01 }, { x: -5.2, y: 9.3, turn: -0.02, size: 0.985 }, { x: -5.2, y: 9.3, turn: -0.02, size: 0.985 },
  ];

  test('measures movement, turn and zoom to a small part of a pixel', () => {
    const tracker = new Tracker(width, height);
    // The light changes too, which must not look like movement.
    poses.forEach((pose, i) => {
      const found = tracker.next(film(width, height, pose, i * 6));
      const right = i === 0 ? { dx: 0, dy: 0, turn: 0, zoom: 0 } : between(poses[i - 1], pose, height);
      const off = Math.hypot(found.dx - right.dx, found.dy - right.dy) * height;
      assert.ok(off < 0.06 && Math.abs(found.turn - right.turn) < 8e-4 && Math.abs(found.zoom - right.zoom) < 8e-4, `picture ${i}: ${off.toFixed(3)} px, ${JSON.stringify(found)} for ${JSON.stringify(right)}`);
    });
  });

  test('follows the scene, not something that moves in front of it', () => {
    const tracker = new Tracker(width, height);
    let worst = 0;
    for (let k = 0; k < 6; k++) {
      const pose = { x: k * 1.5, y: 0, turn: 0, size: 1 };
      const picture = film(width, height, pose);
      const other = film(width, height, { x: 400 - k * 5, y: 300 + k * 3, turn: 0.5, size: 1 });
      for (let y = 40; y < 120; y++) picture.set(other.subarray(y * width + 90, y * width + 170), y * width + 90);
      const found = tracker.next(picture);
      if (k > 0) worst = Math.max(worst, Math.abs(found.dx * height - 1.5), Math.abs(found.dy * height));
    }
    assert.ok(worst < 0.1, `${worst} px`);
  });

  test('a cut, a black picture and an upright one are no trouble', () => {
    const tracker = new Tracker(width, height);
    const still = { dx: 0, dy: 0, turn: 0, zoom: 0 };
    tracker.next(film(width, height, poses[0]));
    assert.deepEqual(tracker.next(film(width, height, { x: 9000, y: 5000, turn: 1, size: 1 })), still);
    assert.deepEqual(tracker.next(new Uint8Array(width * height)), still);
    assert.deepEqual(tracker.next(new Uint8Array(width * height)), still);
    const upright = new Tracker(height, width);
    upright.next(film(height, width, poses[0]));
    const found = upright.next(film(height, width, { x: 3, y: -2, turn: 0, size: 1 }));
    assert.ok(Math.hypot(found.dx * width - 3, found.dy * width + 2) < 0.06, JSON.stringify(found));
  });
});

describe('steady path', () => {
  const FRAMES = 1300;
  const media: MediaItem = { id: 'm', name: 'm', type: 'video', duration: FRAMES / 30, width: 1920, height: 1080, hasAudio: false, details: { size: 1, createdAt: 0, fpsNum: 30, fpsDen: 1, frames: FRAMES } };
  const wave = (k: number, hertz: number, start: number) => Math.sin((2 * Math.PI * hertz * k) / 30 + start);
  /** A pan with shake, in picture heights. */
  const pose = (k: number, shake: number): Pose => ({
    x: k * 0.004 + shake * (0.012 * wave(k, 2.3, 1) + 0.006 * wave(k, 5.1, 2)), y: shake * (0.013 * wave(k, 1.9, 0.4) + 0.004 * wave(k, 6.3, 1)),
    turn: shake * 0.01 * wave(k, 1.7, 2), size: 1 + shake * 0.006 * wave(k, 1.3, 0),
  });
  const measured = (frames: number, shake: number) => (_: string, piece: number): Float32Array => {
    const data = new Float32Array(MOTION_FRAMES * 4);
    for (let i = 0; i < MOTION_FRAMES; i++) {
      const k = piece * MOTION_FRAMES + i;
      if (k === 0 || k >= frames) continue;
      const m = between(pose(k - 1, shake), pose(k, shake), 1);
      data.set([m.dx, m.dy, m.turn, m.zoom], i * 4);
    }
    return data;
  };
  /** How far a corner of the shown picture lies outside of the source. */
  const outside = ({ warp, drift }: Correction) => Math.max(...[[-0.5, -0.5], [0.5, -0.5], [-0.5, 0.5], [0.5, 0.5]].flatMap(([x, y]) => [warp[0] * x + warp[1] * y + drift[0], warp[2] * x + warp[3] * y + drift[1]]).map((v) => Math.abs(v) - 0.5));
  /** Where the content that was in the middle of the first picture is shown. */
  const shownAt = (k: number, c: Correction, shake: number) => {
    const p = pose(k, shake);
    const [u, v] = [p.x * (9 / 16) - c.drift[0], p.y - c.drift[1]];
    const det = c.warp[0] * c.warp[3] - c.warp[1] * c.warp[2];
    return [(c.warp[3] * u - c.warp[1] * v) / det, (c.warp[0] * v - c.warp[2] * u) / det];
  };
  const jolts = (path: number[][]) => Math.sqrt(path.slice(2).reduce((sum, p, i) => sum + (p[0] - 2 * path[i + 1][0] + path[i][0]) ** 2 + (p[1] - 2 * path[i + 1][1] + path[i][1]) ** 2, 0) / path.length);

  test('the shake goes, the pan stays, and no border shows', () => {
    for (const [shake, steady, least] of [[1, 0.5, 25], [1, 1, 25], [2.5, 0.5, 6], [2.5, 1, 20]] as const) {
      const steadier = new Steadier(measured(FRAMES, shake));
      const [before, after]: number[][][] = [[], []];
      let zoom = 1;
      for (let k = 300; k < 700; k++) {
        const c = steadier.at({ steady }, media, k)!;
        assert.ok(outside(c) < 1e-9, `picture ${k} shows a border`);
        zoom = Math.max(zoom, c.zoom);
        const p = pose(k, shake);
        before.push([p.x * (9 / 16), p.y]);
        after.push(shownAt(k, c, shake));
      }
      const better = jolts(before) / jolts(after);
      assert.ok(better > least, `shake ${shake}, strength ${steady}: only ${better.toFixed(1)} times calmer`);
      assert.ok(zoom < steadyLimit({ steady }) + 0.02, `zoom ${zoom}`);
      if (shake === 1) assert.ok(Math.abs(after[399][0] - after[0][0] - (before[399][0] - before[0][0])) < 0.2, 'the pan is lost');
    }
  });

  test('a shot that is steady already stays as it is', () => {
    const steadier = new Steadier(measured(FRAMES, 0));
    for (const k of [0, 5, 400, 640, FRAMES - 1]) {
      const c = steadier.at({ steady: 0.5 }, media, k)!;
      assert.ok(Math.abs(c.zoom - 1) < 1e-6 && Math.abs(c.drift[0]) < 1e-6 && Math.abs(c.warp[0] - 1) < 1e-6, `picture ${k}: ${JSON.stringify(c)}`);
    }
  });

  test('needs exactly the parts it names, and nothing jumps between them', () => {
    const source = measured(FRAMES, 1);
    for (const clip of [{ steady: 0.5 }, { steady: 1, speed: 3 }, { steady: 0.2, speed: 0.25 }]) {
      const asked = new Set<number>();
      const named = piecesFor(clip, media, 500, 520);
      const steadier = new Steadier((id, n) => { asked.add(n); return named.includes(n) ? source(id, n) : null; });
      for (let k = 500; k <= 520; k++) assert.ok(steadier.at(clip, media, k), `picture ${k}`);
      assert.deepEqual([...asked].sort(), named.map(Number).sort());
    }
    const steadier = new Steadier(source);
    let before = steadier.at({ steady: 0.5 }, media, 470)!;
    for (let k = 471; k < 490; k++) {
      const now = steadier.at({ steady: 0.5 }, media, k)!;
      assert.ok(Math.abs(now.zoom - before.zoom) < 0.002 && Math.abs(now.drift[0] - before.drift[0]) < 0.02, `jump at ${k}`);
      before = now;
    }
  });

  test('waits for the measurement, then goes on', () => {
    let there = false;
    const source = measured(FRAMES, 1);
    const steadier = new Steadier((id, n) => (there ? source(id, n) : null));
    assert.equal(steadier.at({ steady: 0.5 }, media, 10), null);
    there = true;
    steadier.refresh();
    assert.ok(steadier.at({ steady: 0.5 }, media, 10));
  });

  test('very short files work, and other files are left alone', () => {
    for (const frames of [3, 4, 20]) {
      const short = { ...media, details: { ...media.details!, frames } };
      const steadier = new Steadier(measured(frames, 1));
      for (let k = 0; k < frames; k++) assert.ok(outside(steadier.at({ steady: 1 }, short, k)!) < 1e-9);
      assert.deepEqual(piecesFor({ steady: 1 }, short, 0, frames - 1), [0]);
    }
    assert.equal(isSteady({ steady: 0.5 }, { ...media, type: 'image' }), false);
    assert.equal(isSteady({ steady: 0 }, media), false);
    assert.equal(isSteady({}, media), false);
  });
});
