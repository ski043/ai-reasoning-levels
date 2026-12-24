import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { after, before, describe, test } from 'node:test';
import type { MediaItem, Project, Shape, Thing } from '../../shared/model/types.ts';
import { App, clipOf, MEDIA, sleep } from '../lib/app.ts';
import { ask, cardAt, cardMark, colours, followed, magenta, orange, spotIn } from '../lib/card.ts';
import { tool } from '../lib/look.ts';

/** Following something through a video: what the server finds, and what goes along with it in a finished video. */

const app = new App();
let video: MediaItem;
let photo: MediaItem;
let thing: Thing;
before(async () => {
  await app.start();
  [video, photo] = await Promise.all([app.upload('card.mp4'), app.upload('photo.jpg')]);
  thing = await followed(app, video.id);
});
after(() => app.stop());

const render = (name: string, project: Partial<Project>): Promise<string> => app.render({ clips: [clipOf(video.id, 'c', 0, 0, 6)], things: [thing], ...project }, path.join(app.dataDir, `${name}.mp4`));

describe('following', () => {
  test('a marked thing is found in all other pictures, forwards and backwards', async () => {
    for (const back of [false, true]) {
      const mark = cardMark(90);
      const rows = await ask(app, video.id, mark, 999, back);
      assert.equal(rows.length / 5, back ? 91 : 90);
      for (let i = 0; i * 5 < rows.length; i++) {
        const [x, y, size, turn, sure] = rows.subarray(i * 5, i * 5 + 5);
        const real = cardAt((back ? 90 - i : 90 + i) / 30);
        const off = Math.hypot((x - real.x) * 640, (y - real.y) * 360) / (real.h * 360);
        assert.ok(sure > 0.3 && off < 0.02, `picture ${back ? 90 - i : 90 + i}: ${(off * 100).toFixed(1)} % beside it, ${sure}`);
        assert.ok(Math.abs(size / (real.h / mark.h) - 1) < 0.03 && Math.abs(turn) < 0.03, `picture ${i}: size ${size}, turn ${turn}`);
      }
    }
  });

  test('it only answers for the pictures that were asked for', async () => {
    assert.equal((await ask(app, video.id, cardMark(100), 12)).length, 60);
    assert.equal((await ask(app, video.id, cardMark(100), 12, true)).length, 60);
    assert.equal((await ask(app, video.id, cardMark(179), 50)).length, 5);
    assert.equal((await ask(app, video.id, cardMark(0), 50, true)).length, 5);
  });

  test('it says so when the thing is gone, and finds it again when it comes back', async () => {
    const file = path.join(app.dataDir, 'cuts.mp4');
    // Half a second of something else in the middle, and a new scene at the end.
    await tool('ffmpeg', ['-y', '-i', path.join(MEDIA, 'card.mp4'), '-loop', '1', '-framerate', '30', '-t', '9', '-i', path.join(MEDIA, 'scene.ppm'), '-filter_complex',
      "[1:v]scale=640:360,setsar=1,format=yuv420p[b];[0:v]setsar=1[a];[b][a]overlay=enable='not(between(n,60,71))*lt(n,120)'", '-t', '7', '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '16', file]);
    const cuts = await app.upload(file);
    const rows = await ask(app, cuts.id, cardMark(20), 999);
    const sure = (frame: number) => rows[(frame - 20) * 5 + 4] ?? 0;
    const seen = (from: number, to: number) => { let n = 0; for (let f = from; f <= to; f++) if (sure(f) > 0) n++; return n / (to - from + 1); };
    assert.ok(seen(20, 58) === 1, 'before it is gone');
    assert.ok(seen(62, 71) < 0.35, `while it is gone: ${seen(62, 71)}`);
    assert.ok(seen(80, 118) > 0.95, `after it came back: ${seen(80, 118)}`);
    assert.ok(seen(124, 209) < 0.05, `in the new scene: ${seen(124, 209)}`);
  });

  test('useless questions are refused with a reason', async () => {
    const q = { x: '0.5', y: '0.5', w: '0.1', h: '0.1', from: '0', count: '10' };
    const url = (change: Record<string, string>, id = video.id) => `/api/media/${id}/follow?${new URLSearchParams({ ...q, ...change })}`;
    const wrong = [url({ x: 'left' }), url({ y: '7' }), url({ w: '0' }), url({ h: '-1' }), url({ from: '180' }), url({ from: '-1' }), url({ count: '0' }), url({}, photo.id), `/api/media/${video.id}/follow`];
    for (const where of wrong) {
      const { status, body } = await app.call<{ error: string }>('GET', where);
      assert.equal(status, 400, where);
      assert.ok(body.error.length > 10, where);
    }
    assert.equal((await app.call('GET', url({}, 'nothing'))).status, 404);
  });

  test('nothing goes on for somebody who left', async () => {
    const children = () => { try { return execFileSync('pgrep', ['-P', String(app.pid), 'ffmpeg']).toString().trim().split('\n').length; } catch { return 0; } };
    const mark = cardMark(0);
    const query = new URLSearchParams({ x: `${mark.x}`, y: `${mark.y}`, w: `${mark.w}`, h: `${mark.h}`, from: '0', count: '999' });
    for (let i = 0; i < 6; i++) {
      const stop = new AbortController();
      const reply = await fetch(`${app.url}/api/media/${video.id}/follow?${query}`, { signal: stop.signal }).catch(() => null);
      await reply?.body?.getReader().read();
      stop.abort();
    }
    for (let i = 0; i < 60 && children() > 0; i++) await sleep(50);
    assert.equal(children(), 0);
    assert.equal((await ask(app, video.id, mark, 5)).length, 25);
  });
});

describe('finished videos', () => {
  test('a shape goes along, also when the clip is cut, faster and smaller', async () => {
    const { x, y, h } = cardAt(2);
    // Above the card, one and a half times its height away from its middle.
    const shape = (more: Partial<Shape>): Shape => ({ id: 's', kind: 'rect', x, y: y - 1.1 * h, w: h * 0.5, h: h * 0.5, fill: '#ff00ff', stroke: null, start: 0, end: 6, follow: { thing: 'o1', at: [x, y, h * Math.sqrt(4 / 3), 0], grow: true }, ...more });
    const [plain, changed] = await Promise.all([
      render('shape', { shapes: [shape({})] }),
      render('cut', { shapes: [shape({ end: 4 })], clips: [clipOf(video.id, 'a', 0, 0, 2), clipOf(video.id, 'b', 2, 2, 6, { speed: 2, scale: 0.6, x: 0.35, y: 0.6 })] }),
    ]);
    const check = async (file: string, times: readonly number[]) => {
      const pictures = await colours(file);
      for (const t of times) {
        const [card, mark] = [spotIn(pictures, Math.round(t * 30), orange), spotIn(pictures, Math.round(t * 30), magenta)];
        assert.ok(Math.abs(mark.x - card.x) * 16 / 9 < 0.03 * card.h * 9, `${path.basename(file)} at ${t}: ${mark.x} beside ${card.x}`);
        assert.ok(Math.abs((card.y - mark.y) / card.h - 1.1) < 0.06, `${path.basename(file)} at ${t}: ${(card.y - mark.y) / card.h} above it`);
        assert.ok(Math.abs(mark.h / card.h - 0.5) < 0.05, `${path.basename(file)} at ${t}: size ${mark.h / card.h}`);
      }
    };
    await check(plain, [0.2, 1, 2.5, 4, 5.8]);
    await check(changed, [0.5, 1.9, 2.1, 3, 3.9]);
  });

  test('the camera keeps the thing in its place, and stays calm', async () => {
    const pictures = await colours(await render('camera', { clips: [{ ...clipOf(video.id, 'c', 0, 0, 6), crop: { l: 0.3, t: 0.3, r: 0.3, b: 0.3 }, hold: { thing: 'o1', x: 0.5, y: 0.5, calm: 0 } }] }));
    for (let f = 15; f < 165; f += 10) {
      const { x, y } = spotIn(pictures, f, orange);
      assert.ok(Math.abs(x - 0.5) < 0.06 && Math.abs(y - 0.5) < 0.09, `picture ${f}: ${x.toFixed(3)}, ${y.toFixed(3)}`);
    }
  });

  test('something hidden stays hidden while it moves and grows', async () => {
    const { x, y, h } = cardAt(1);
    const effect = { id: 'f', type: 'pixelate', p: { amount: 0.5 }, area: { shape: 'rect' as const, x, y, w: h * (4 / 3) * 1.15, h: h * 1.15 }, follow: { thing: 'o1', at: [x, y, h * Math.sqrt(4 / 3), 0] as [number, number, number, number], grow: true, turn: true } };
    const [open, hidden] = await Promise.all([render('open', {}), render('hidden', { clips: [{ ...clipOf(video.id, 'c', 0, 0, 6), effects: [effect] }] })]).then((files) => Promise.all(files.map((f) => colours(f))));
    for (const t of [0.1, 1.5, 3, 4.5, 5.9]) {
      const f = Math.round(t * 30);
      const c = cardAt(f / 30);
      /** Mean difference between two pictures, in the card and beside it. */
      let [inside, n, beside, m] = [0, 0, 0, 0];
      for (let py = 0; py < 360; py++) for (let px = 0; px < 640; px++) {
        const [dx, dy] = [Math.abs(px / 640 - c.x) / ((c.h * 4 / 3 * 9) / 16), Math.abs(py / 360 - c.y) / c.h];
        const i = (py * 640 + px) * 3;
        const e = Math.abs(open.frames[f][i] - hidden.frames[f][i]) + Math.abs(open.frames[f][i + 1] - hidden.frames[f][i + 1]);
        if (dx < 0.5 && dy < 0.5) { inside += e; n++; } else if (dx > 0.75 || dy > 0.75) { beside += e; m++; }
      }
      assert.ok(inside / n > 12, `at ${t} the card is not hidden: ${inside / n}`);
      assert.ok(beside / m < 3, `at ${t} something else changed: ${beside / m}`);
    }
  });
});
