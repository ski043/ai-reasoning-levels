import assert from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';
import path from 'node:path';
import { after, before, describe, test } from 'node:test';
import type { Clip, MediaItem } from '../../shared/model/types.ts';
import { MOTION_FRAMES } from '../../shared/render/steady.ts';
import { Tracker } from '../../server/media/tracker.ts';
import { App, clipOf } from '../lib/app.ts';
import { grayFrames } from '../lib/look.ts';

/** The stabiliser: measuring a file, and what a finished video looks like. */

const app = new App();
let shaky: MediaItem;
before(async () => {
  await app.start();
  shaky = await app.upload('shaky.mp4');
});
after(() => app.stop());

const [width, height] = [384, 216];
/** How much the speed of the picture changes from one picture to the next. That is what the eye sees as shaking. */
async function jolts(file: string): Promise<number> {
  const tracker = new Tracker(width, height);
  const moves = (await grayFrames(file, width, height)).frames.map((f) => tracker.next(f)).slice(1);
  return Math.sqrt(moves.slice(1).reduce((sum, m, i) => sum + (m.dx - moves[i].dx) ** 2 + (m.dy - moves[i].dy) ** 2, 0) / moves.length) * height;
}
const film = (name: string, extra: Partial<Clip>): Promise<string> =>
  app.render({ clips: [{ ...clipOf(shaky.id, 'c', 0, 1, 7), ...extra }] }, path.join(app.dataDir, `${name}.mp4`));

describe('stabiliser', () => {
  test('the movement of a video is measured in parts', async () => {
    const parts = await Promise.all([0, 1, 0].map((n) => app.bytes(`/api/media/${shaky.id}/motion/${n}`)));
    for (const p of parts) assert.deepEqual([p.status, p.data.length], [200, MOTION_FRAMES * 16]);
    const values = new Float32Array(new Uint8Array(parts[0].data).buffer);
    assert.deepEqual([...values.subarray(0, 4)], [0, 0, 0, 0]);
    // The hand shakes by one or two hundredths of the height, and turns a little.
    const largest = (k: number) => Math.max(...Array.from({ length: MOTION_FRAMES }, (_, i) => Math.abs(values[i * 4 + k])));
    assert.ok(largest(0) > 0.004 && largest(0) < 0.03 && largest(2) > 0.001 && largest(2) < 0.01, `${largest(0)} ${largest(2)}`);
    // After the last picture nothing moves.
    const end = new Float32Array(new Uint8Array(parts[1].data).buffer);
    assert.ok(end.subarray((300 - MOTION_FRAMES) * 4).every((v) => v === 0));
  });

  test('only videos can be measured, and only parts that exist', async () => {
    const photo = await app.upload('photo.jpg');
    for (const url of [`${shaky.id}/motion/2`, `${shaky.id}/motion/-1`, `${shaky.id}/motion/x`, `${photo.id}/motion/0`, 'nothing/motion/0']) {
      const { status, body } = await app.call<{ error: string }>('GET', `/api/media/${url}`);
      assert.equal(status, 404, url);
      assert.ok(body.error, url);
    }
  });

  test('the finished video is calm, at every speed and also backwards', async () => {
    const [plain, half, full, fast, back] = await Promise.all([film('plain', {}), film('half', { steady: 0.5 }), film('full', { steady: 1 }), film('fast', { steady: 0.5, speed: 2 }), film('back', { steady: 0.5, reverse: true })]);
    const shake = await jolts(plain);
    assert.ok(shake > 1, `the test file has to shake: ${shake}`);
    for (const [name, file, times] of [['half', half, 15], ['full', full, 15], ['back', back, 15], ['fast', fast, 15]] as const) {
      const left = await jolts(file);
      assert.ok(left < shake / times, `${name}: ${left.toFixed(3)} of ${shake.toFixed(3)}`);
    }
  });

  test('a frozen picture is framed like the shot', async () => {
    const file = await film('for the still', { steady: 0.7 });
    const at = (await app.call<MediaItem>('POST', `/api/media/${shaky.id}/still`, { time: 1 + 80 / 30 + 0.001, steady: 0.7 })).body;
    const still = path.join(app.dataDir, 'still.png');
    await writeFile(still, (await app.bytes(`/api/media/${at.id}/file`)).data);
    const [shown, frozen] = [(await grayFrames(file, width, height)).frames, (await grayFrames(still, width, height)).frames[0]];
    const tracker = new Tracker(width, height);
    tracker.next(frozen);
    const { dx, dy, turn, zoom } = tracker.next(shown[80]);
    assert.ok(Math.hypot(dx, dy) * height < 0.1 && Math.abs(turn) < 1e-3 && Math.abs(zoom) < 1e-3, `${(dx * height).toFixed(3)} ${(dy * height).toFixed(3)} px, ${turn}, ${zoom}`);
    for (const steady of [2, -1, 'much']) assert.equal((await app.call('POST', `/api/media/${shaky.id}/still`, { time: 1, steady })).status, 400);
  });
});
