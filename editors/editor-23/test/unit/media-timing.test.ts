// The frame grid worked out from a video's timestamps (server/media/rate.ts).
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { frameTiming } from '../../server/media/rate.ts';
import type { Timing } from '../../server/media/rate.ts';

/** the same "random" jitter every run */
function noise(seed: number): () => number {
  let s = seed;
  return () => {
    s = (s * 48271) % 2147483647;
    return s / 2147483647 - 0.5;
  };
}

/** `n` frames at `fps`, each stamped up to `jitter` seconds early or late, in whole milliseconds */
function stamps(fps: number, n: number, jitter: number, o: { start?: number; seed?: number } = {}): number[] {
  const random = noise(o.seed ?? 7);
  return Array.from({ length: n }, (_, i) => Math.round(((o.start ?? 0) + i / fps + random() * 2 * jitter) * 1000) / 1000);
}

/** the grid step ffmpeg's fps filter (round=near) puts each frame on, as conform.ts asks for it */
function steps(t: number[], grid: Timing, start = 0): number[] {
  return t.map((v) => {
    let shift = 0;
    for (const [from, by] of grid.shift) if (grid.shift[0][0] === from || v >= from) shift = by;
    return Math.round((v - start - shift) * grid.fps);
  });
}

/** frames that share their step with the one before: never shown */
const lost = (s: number[]) => s.filter((v, i) => i > 0 && v <= s[i - 1]).length;

/** the average rate, as a container would report it */
const average = (t: number[]) => (t.length - 1) / (Math.max(...t) - Math.min(...t));

const grid = (t: number[], start = 0) => frameTiming(t, average(t), start);

describe('frame rate from jittery timestamps', () => {
  for (const [fps, jitters] of [[25, [2, 8, 16]], [30, [1, 2, 4, 8, 15]], [50, [2, 4, 8]], [60, [2, 4, 7]]] as const) {
    for (const ms of jitters) {
      test(`${fps} fps, stamps off by up to ${ms} ms: read as ${fps}, every frame on a step of its own`, () => {
        for (const seed of [3, 11, 5003]) {
          const t = stamps(fps, 450, ms / 1000, { seed });
          const g = grid(t);
          assert.equal(g.fps, fps, `seed ${seed}`);
          assert.equal(lost(steps(t, g)), 0, `seed ${seed}: ${JSON.stringify(g.shift)}`);
        }
      });
    }
  }

  test('the grid is moved off the boundary between two steps', () => {
    // every stamp half a step late, but for a little jitter: rounding alone would be a coin toss
    const t = stamps(30, 300, 0.003, { start: 0.0167 });
    const g = grid(t);
    assert.equal(g.fps, 30);
    assert.equal(lost(steps(t, g)), 0);
    assert.ok(Math.abs(Math.abs(g.shift[0][1]) - 0.0167) < 0.002, String(g.shift));
  });

  test('frames a busy recorder dropped do not lower the rate', () => {
    const t = stamps(30, 600, 0.004).filter((_, i) => i % 17 !== 5);
    const g = grid(t);
    assert.equal(g.fps, 30);
    assert.equal(lost(steps(t, g)), 0);
  });

  test('a pause that moves the grid by half a step', () => {
    const t = [...stamps(30, 150, 0.006), ...stamps(30, 150, 0.006, { start: 7.0167, seed: 99 })];
    const g = grid(t);
    assert.equal(g.fps, 30);
    assert.equal(lost(steps(t, g)), 0, JSON.stringify(g.shift));
  });

  test('uneven intervals of a camera take (23 to 44 ms) are 30 fps', () => {
    const random = noise(5);
    let at = 0;
    const t = Array.from({ length: 600 }, (_, i) => {
      at = i / 30 + random() * 0.0105 * 2;
      return Math.round(at * 1000) / 1000;
    });
    const g = grid(t);
    assert.equal(g.fps, 30);
    assert.equal(lost(steps(t, g)), 0);
  });

  test('exact rates stay exact and need no shift', () => {
    for (const fps of [24000 / 1001, 24, 25, 30000 / 1001, 30, 50, 60000 / 1001, 60, 120000 / 1001, 120, 240]) {
      const t = Array.from({ length: 1000 }, (_, i) => Math.round((i / fps) * 90000) / 90000);
      const g = grid(t);
      assert.ok(Math.abs(g.fps - fps) < 1e-9, `${fps} read as ${g.fps}`);
      assert.deepEqual(g.shift, [], `${fps}`);
    }
  });

  test('a start time of the file is taken into account', () => {
    const t = stamps(30, 300, 0.008, { start: 12.345 });
    const g = grid(t, 12.345);
    assert.equal(g.fps, 30);
    assert.equal(lost(steps(t, g, 12.345)), 0);
  });
});

describe('variable frame rates', () => {
  test('a recording that slows down keeps the pace it had while things moved', () => {
    const t = [...Array.from({ length: 45 }, (_, i) => i / 30), ...Array.from({ length: 30 }, (_, i) => 1.5 + i / 10)];
    assert.equal(grid(t).fps, 30);
  });

  test('a mostly still screen with short bursts of 60 fps motion is read as 60', () => {
    const t: number[] = [];
    let at = 0;
    for (let burst = 0; burst < 6; burst++) {
      for (let i = 0; i < 20; i++) t.push((at += 1 / 60));
      for (let i = 0; i < 40; i++) t.push((at += 0.5));
    }
    assert.equal(grid(t).fps, 60);
  });

  test('a rate that drifts from 30 to 20 keeps 30', () => {
    let at = 0;
    const t = Array.from({ length: 600 }, (_, i) => (at += 1 / (30 - (10 * i) / 600)));
    assert.equal(grid(t).fps, 30);
  });

  test('a couple of stamps very close together do not make it a high frame rate', () => {
    const t = stamps(30, 300, 0.001);
    t.push(t[100] + 0.002, t[200] + 0.002);
    assert.ok(grid(t).fps <= 60);
  });

  test('one or two frames do not make a rate up', () => {
    assert.equal(frameTiming([0], 30, 0).fps, 30);
    assert.equal(frameTiming([0, 0.04], 25, 0).fps, 25);
  });
});

/** how far from its own time the worst frame is shown */
const worst = (t: number[], g: Timing, start = 0) => Math.max(...steps(t, g, start).map((s, i) => Math.abs(s / g.fps - (t[i] - start))));

describe('slideshows and other slow videos', () => {
  test('pictures that change at any moment are shown within half a frame of it', () => {
    for (const t of [
      [0, 2.5, 3.2, 7.4, 8.1, 11.6],
      [0, 2.5, 4.2, 7.4, 9.1, 11.6, 14.9, 17.4, 19, 21.7, 24.6, 26.2],
      [0, 3.1, 5.9, 9.4, 12.2, 14.5, 17.9, 20.4, 23, 26.5, 29.1, 31.6],
      [0, 4.3, 9.7, 13.2, 18.4],
    ]) {
      const g = grid(t);
      assert.equal(g.fps, 30, JSON.stringify(t));
      assert.ok(worst(t, g) <= 1 / 60, `${worst(t, g)} s off`);
    }
  });

  test('a slideshow that begins after the sound does is not moved by a whole step', () => {
    const t = Array.from({ length: 8 }, (_, i) => 0.71 + i);
    const g = grid(t);
    assert.ok(worst(t, g) <= 1 / 60, `${g.rate}: ${worst(t, g)} s off`);
  });

  test('a steady slow rate keeps its own grid', () => {
    for (const fps of [1, 2, 5, 10, 15]) {
      const t = Array.from({ length: 40 }, (_, i) => i / fps);
      assert.equal(grid(t).fps, fps);
    }
    // a GIF counts in hundredths of a second: 15 a second is 7, 7 and 6 of them
    let at = 0;
    const fps = grid(Array.from({ length: 60 }, (_, i) => (i ? (at += i % 3 ? 0.07 : 0.06) : 0))).fps;
    assert.ok(Math.abs(fps - 15) < 0.05, String(fps));
  });
});

describe('rates that are easy to mistake', () => {
  test('a few seconds of an unevenly stamped 30 fps recording are not read as 29.97', () => {
    for (let seed = 1; seed <= 60; seed++) {
      for (const n of [30, 90]) assert.equal(grid(stamps(30, n, 0.005, { seed: seed * 977 })).rate, '30', `seed ${seed}, ${n} frames`);
    }
  });

  test('29.97 and 23.976 with exact stamps stay what they are, however short', () => {
    for (const [fps, rate] of [[30000 / 1001, '30000/1001'], [24000 / 1001, '24000/1001']] as const) {
      for (const n of [30, 90]) assert.equal(grid(Array.from({ length: n }, (_, i) => Math.round((i / fps) * 90000) / 90000)).rate, rate);
      // counted in whole milliseconds, as Matroska and WebM do
      assert.equal(grid(Array.from({ length: 300 }, (_, i) => Math.round((i / fps) * 1000) / 1000)).rate, rate);
    }
  });

  test('short bursts between pauses do not bend the rate', () => {
    const random = noise(21);
    const t = [0];
    let at = 0;
    for (let burst = 0; burst < 25; burst++) {
      at += 1.05 + random() * 1.4;
      for (let i = 0, n = 2 + Math.floor((random() + 0.5) * 5); i < n; i++) t.push(Math.round(((at += 1 / 30) + random() * 0.004) * 1000) / 1000);
    }
    assert.equal(grid(t).rate, '30');
  });

  test('30 frames a second going on to 60 without a pause: no picture of the fast part is lost', () => {
    const t = [...Array.from({ length: 120 }, (_, i) => i / 30), ...Array.from({ length: 60 }, (_, i) => 4 + i / 60)];
    const g = grid(t);
    assert.equal(g.fps, 60);
    assert.equal(lost(steps(t, g)), 0);
  });
});
