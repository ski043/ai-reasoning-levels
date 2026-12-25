// Built-in sounds and colour mattes, checked through ffprobe and by reading the files.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, rmSync } from 'node:fs';
import path from 'node:path';
import { after, describe, test } from 'node:test';
import { ROOT } from '../../server/config.ts';
import { generateAsset, parseColor } from '../../server/media/generate.ts';
import type { GenerateSpec } from '../../server/types.ts';
import { SFX } from '../../shared/sfx.ts';

const dir = path.join(ROOT, '.work', 'extras', 'test-generate');
mkdirSync(dir, { recursive: true });
after(() => rmSync(dir, { recursive: true, force: true }));

const probe = (file: string) =>
  JSON.parse(execFileSync('ffprobe', ['-v', 'error', '-show_streams', '-show_format', '-of', 'json', file]).toString());

/** left and right samples of a 16-bit WAV made by the generator */
function samples(file: string): [Int16Array, Int16Array] {
  const b = readFileSync(file);
  assert.equal(b.toString('ascii', 0, 4), 'RIFF');
  assert.equal(b.toString('ascii', 36, 40), 'data');
  const n = b.readUInt32LE(40) / 4;
  assert.equal(b.length, 44 + n * 4);
  const l = new Int16Array(n), r = new Int16Array(n);
  for (let i = 0; i < n; i++) {
    l[i] = b.readInt16LE(44 + i * 4);
    r[i] = b.readInt16LE(46 + i * 4);
  }
  return [l, r];
}

const db = (v: number) => 20 * Math.log10(v / 32768 + 1e-12);

describe('sound effects and music', () => {
  for (const sound of SFX) {
    test(`${sound.id}: clean 48 kHz stereo WAV`, async () => {
      const made = await generateAsset({ kind: 'sfx', sound: sound.id }, dir);
      assert.ok(made.name.endsWith('.wav') && made.name.length > 4);
      const info = probe(made.path);
      assert.equal(info.streams[0].codec_name, 'pcm_s16le');
      assert.equal(info.streams[0].sample_rate, '48000');
      assert.equal(info.streams[0].channels, 2);
      const duration = Number(info.format.duration);
      const music = sound.group === 'Music';
      if (music) assert.equal(duration, 30);
      else assert.ok(duration > 0.05 && duration < 4, `${duration} s`);

      const [l, r] = samples(made.path);
      let peak = 0, sum = 0, difference = 0, jump = 0, offset = 0;
      for (let i = 0; i < l.length; i++) {
        peak = Math.max(peak, Math.abs(l[i]), Math.abs(r[i]));
        sum += l[i] * l[i] + r[i] * r[i];
        offset += l[i];
        difference = Math.max(difference, Math.abs(l[i] - r[i]));
        if (i) jump = Math.max(jump, Math.abs(l[i] - l[i - 1]));
      }
      assert.ok(db(peak) <= -1.5 && db(peak) >= -9, `peak ${db(peak).toFixed(1)} dB`);
      assert.ok(db(Math.sqrt(sum / (2 * l.length))) > -32, 'too quiet');
      assert.ok(Math.abs(offset / l.length) < 40, 'offset');
      assert.ok(difference > 100, 'both channels are identical');
      // no hard edges at either end
      for (const i of [0, 1, l.length - 2, l.length - 1]) {
        assert.ok(Math.abs(l[i]) < 200 && Math.abs(r[i]) < 200, `sample ${i} is ${l[i]}, ${r[i]}`);
      }
      // tonal material must not contain jumps (noisy effects legitimately do)
      if (['ambient-pad', 'ding', 'notification', 'boom'].includes(sound.id)) assert.ok(jump < 9000, `jump of ${jump}`);
    });
  }

  test('the same sound is the same file every time', async () => {
    const a = await generateAsset({ kind: 'sfx', sound: 'glitch' }, dir);
    const b = await generateAsset({ kind: 'sfx', sound: 'glitch' }, dir);
    assert.notEqual(a.path, b.path);
    assert.ok(readFileSync(a.path).equals(readFileSync(b.path)));
  });

  test('the server keeps answering while a music bed is made', async () => {
    let longest = 0;
    let last = performance.now();
    const timer = setInterval(() => {
      const now = performance.now();
      longest = Math.max(longest, now - last);
      last = now;
    }, 10);
    await generateAsset({ kind: 'sfx', sound: 'upbeat' }, dir);
    clearInterval(timer);
    // generous: other programs may be keeping the machine busy
    assert.ok(longest < 400, `the event loop stood still for ${longest.toFixed(0)} ms`);
  });
});

/** RGBA pixels of a picture, through ffmpeg */
function pixels(file: string): { at(x: number, y: number): number[]; width: number; height: number } {
  const { width, height } = probe(file).streams[0];
  const data = execFileSync('ffmpeg', ['-v', 'error', '-i', file, '-f', 'rawvideo', '-pix_fmt', 'rgba', '-'], { maxBuffer: 1 << 28 });
  return { width, height, at: (x, y) => [...data.subarray((y * width + x) * 4, (y * width + x) * 4 + 4)] };
}

const close = (actual: number[], expected: number[], tolerance = 2) =>
  assert.ok(actual.every((v, i) => Math.abs(v - expected[i]) <= tolerance), `${actual} is not ${expected}`);

describe('colour mattes', () => {
  const make = async (spec: Omit<Extract<GenerateSpec, { kind: 'color' }>, 'kind'>) => {
    const made = await generateAsset({ kind: 'color', ...spec }, dir);
    assert.ok(made.name.endsWith('.png'));
    return pixels(made.path);
  };

  test('a solid colour is exact, at any size', async () => {
    for (const [width, height] of [[1920, 1080], [1080, 1920], [17, 16]]) {
      const p = await make({ color: '#1e90ff', width, height });
      assert.deepEqual([p.width, p.height], [width, height]);
      for (const [x, y] of [[0, 0], [width - 1, height - 1], [width >> 1, height >> 1]]) assert.deepEqual(p.at(x, y), [30, 144, 255, 255]);
    }
  });

  test('gradients run like CSS gradients', async () => {
    const down = await make({ color: '#ff0000', color2: '#0000ff', width: 200, height: 100 });
    close(down.at(100, 0), [255, 0, 0, 255], 3);
    close(down.at(100, 99), [0, 0, 255, 255], 3);
    close(down.at(0, 50), down.at(199, 50));
    const right = await make({ color: '#ff0000', color2: '#0000ff', angle: 90, width: 200, height: 100 });
    close(right.at(0, 50), [255, 0, 0, 255], 3);
    close(right.at(199, 50), [0, 0, 255, 255], 3);
    close(right.at(100, 0), [127, 0, 128, 255]);
  });

  test('fading to transparent keeps the colour', async () => {
    const p = await make({ color: '#0ac81e', color2: 'transparent', width: 32, height: 256 });
    close(p.at(5, 128), [10, 200, 30, 127], 3);
    close(p.at(5, 255), [10, 200, 30, 0], 3);
  });

  test('a large frame', async () => {
    const p = await make({ color: '#112233', color2: '#445566', width: 3840, height: 2160 });
    close(p.at(0, 0), [17, 34, 51, 255]);
    close(p.at(3839, 2159), [68, 85, 102, 255]);
  });

  test('colour notations', () => {
    assert.deepEqual(parseColor('#FFF'), [255, 255, 255, 255]);
    assert.deepEqual(parseColor('#11223344'), [17, 34, 51, 68]);
    assert.deepEqual(parseColor('rgb(1, 2, 3)'), [1, 2, 3, 255]);
    assert.deepEqual(parseColor('rgba(1,2,3,0.5)'), [1, 2, 3, 128]);
  });

  test('nonsense is refused with a message and status 400', async () => {
    const bad: unknown[] = [
      null,
      { kind: 'video' },
      { kind: 'sfx', sound: '../../etc/passwd' },
      { kind: 'sfx', sound: 'constructor' },
      { kind: 'color', color: 'rainbow', width: 100, height: 100 },
      { kind: 'color', color: '#fff', width: 0, height: 100 },
      { kind: 'color', color: '#fff', width: 100, height: 100000 },
      { kind: 'color', color: '#fff', width: 99.5, height: 100 },
      { kind: 'color', color: '#fff', width: '100', height: 100 },
      { kind: 'color', color: '#fff', angle: Infinity, width: 100, height: 100 },
    ];
    for (const spec of bad) {
      await assert.rejects(generateAsset(spec as GenerateSpec, dir), (e: Error & { status?: number }) => e.status === 400 && e.message.length > 5, JSON.stringify(spec));
    }
  });
});
