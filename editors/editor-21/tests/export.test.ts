// The exported file against the project, frame by frame and sample by sample.

import assert from 'node:assert/strict';
import path from 'node:path';
import { after, before, describe, test } from 'node:test';
import {
  type Server,
  barcodeVideo,
  beeps,
  cleanup,
  clip,
  dataDir,
  decodeAudio,
  decodeFrames,
  download,
  ffmpeg,
  fixture,
  onsets,
  pixel,
  probe,
  project,
  readBarcode,
  rms,
  solid,
  startServer,
  waitExport,
} from './helpers.ts';

describe('export', () => {
  let server: Server;
  let data: string;
  const media: Record<string, any> = {};
  const sources: Record<string, string> = {};

  before(async () => {
    data = dataDir('export');
    server = await startServer(data);
    sources.cfr30 = barcodeVideo('cfr30.mp4', '30', 300);
    sources.ntsc = barcodeVideo('ntsc.mp4', '30000/1001', 300);
    sources.pal = barcodeVideo('pal.mp4', '25', 250);
    // Irregular timestamps and a long pause, as phones produce in poor light.
    sources.vfr = fixture('vfr.mkv', (out) => {
      ffmpeg('-i', barcodeVideo('cfr30.mp4', '30', 300), '-vf', "settb=1/1000,setpts='N*33+mod(N*7,29)+if(gt(N,45),700,0)'", '-fps_mode', 'passthrough', '-c:v', 'libx264', '-crf', '12', out);
    });
    sources.offset = fixture('offset.ts', (out) => ffmpeg('-i', barcodeVideo('pal.mp4', '25', 250), '-c', 'copy', '-output_ts_offset', '7', out));
    sources.av = fixture('av.mp4', (out) => ffmpeg('-i', barcodeVideo('cfr30.mp4', '30', 300), '-i', beeps('beeps.wav', 10), '-c:v', 'copy', '-c:a', 'aac', '-shortest', out));
    sources.beeps = beeps('beeps.wav', 10);
    sources.white = solid('white.png', 'white', '384x216');
    sources.red = solid('red.png', 'red', '200x100');
    for (const [key, file] of Object.entries(sources)) {
      const r = await server.upload(file);
      assert.equal(r.status, 201, `${key}: ${JSON.stringify(r.body)}`);
      media[key] = r.body;
    }
  });
  after(async () => {
    await server.stop('SIGTERM');
    cleanup(data);
  });

  async function render(body: unknown, name: string) {
    const p = await server.api('POST', '/api/projects', body);
    assert.equal(p.status, 201, JSON.stringify(p.body));
    const e = await server.api('POST', `/api/projects/${p.body.id}/exports`);
    assert.equal(e.status, 202);
    const done = await waitExport(server, e.body.id);
    assert.equal(done.status, 'done', `${done.error}\n${server.log()}`);
    return download(server, `/api/exports/${e.body.id}/file`, path.join(data, `${name}.mp4`));
  }

  test('every frame of every cut is the right source frame', async () => {
    const clips = [
      clip('a', media.cfr30.id, 0, 1.0, 2.5),
      clip('b', media.ntsc.id, 1.5, 0.5, 2.0),
      clip('c', media.pal.id, 3.0, 2.0, 3.2),
      clip('d', media.vfr.id, 4.5, 1.0, 3.4),
      clip('e', media.offset.id, 6.9, 0.4, 1.4),
      // A jump cut in the same file, then going backwards in it.
      clip('f', media.cfr30.id, 7.9, 6.0, 6.5),
      clip('g', media.cfr30.id, 8.4, 0.2, 0.7),
    ];
    const file = await render(project('cuts', 384, 216, 30, { clips }), 'cuts');
    const info = probe(file);
    const v = info.streams.find((s: any) => s.codec_type === 'video');
    const a = info.streams.find((s: any) => s.codec_type === 'audio');
    assert.equal(v.codec_name, 'h264');
    assert.equal(a.codec_name, 'aac');
    assert.equal(v.r_frame_rate, '30/1');
    assert.equal(Number(v.nb_read_frames), 267);

    // What each source shows at each point of its own frame grid, read by ffmpeg.
    const grid: Record<string, (number | null)[]> = {};
    for (const key of ['cfr30', 'ntsc', 'pal', 'vfr', 'offset']) {
      const m = media[key];
      const rate = m.fps ?? [30, 1];
      const raw = ffmpeg('-i', sources[key]!, '-map', '0:v:0', '-vf', `fps=fps=${rate[0]}/${rate[1]}:start_time=0`, '-fps_mode', 'passthrough', '-pix_fmt', 'rgb24', '-f', 'rawvideo', '-');
      const size = 384 * 216 * 3;
      grid[key] = [];
      for (let i = 0; i + size <= raw.length; i += size) grid[key].push(readBarcode({ width: 384, height: 216, data: raw.subarray(i, i + size) }));
    }
    const { frames, width, height } = decodeFrames(file);
    const wrong: string[] = [];
    let inexact = 0;
    for (let k = 0; k < frames.length; k++) {
      const t = k / 30;
      const c = clips.find((c) => t >= c.start - 1e-6 && t < c.start + (c.out - c.in) - 1e-6);
      const got = readBarcode({ width, height, data: frames[k]! });
      if (!c) {
        if (got !== 0) wrong.push(`${k}: expected black, got ${got}`);
        continue;
      }
      const key = Object.keys(media).find((n) => media[n].id === c.mediaId)!;
      const rate = media[key].fps[0] / media[key].fps[1];
      const j = Math.floor((c.in + t - c.start) * rate + 1e-3);
      const want = grid[key]![j]!;
      if (got === null || Math.abs(got - want) > 1) wrong.push(`${k} (${key}): expected ${want}, got ${got}`);
      else if (got !== want) inexact++;
    }
    assert.deepEqual(wrong, []);
    assert.equal(inexact, 0, 'frames off by one');
  });

  test('preview and export agree when picture and sound start at different times', async () => {
    // Camera files: the first picture comes a moment after the first sound.
    const late = fixture('late.ts', (out) =>
      ffmpeg('-itsoffset', '0.045', '-i', barcodeVideo('cfr30.mp4', '30', 300), '-i', beeps('beeps.wav', 10), '-map', '0:v', '-map', '1:a', '-c:v', 'copy', '-c:a', 'aac', '-t', '6', '-output_ts_offset', '3', out),
    );
    const uploaded = await server.upload(late);
    assert.equal(uploaded.status, 201, JSON.stringify(uploaded.body));
    const file = await render(project('late', 384, 216, 30, { clips: [clip('a', uploaded.body.id, 0, 1, 3)] }), 'late');
    // The proxy is what the editor's preview draws; the export needs it complete too.
    const proxy = decodeFrames(path.join(data, 'media', uploaded.body.id, 'proxy.h264'));
    const read = (frames: Buffer[]) => frames.map((f) => readBarcode({ width: 384, height: 216, data: f }));
    assert.deepEqual(read(decodeFrames(file).frames), read(proxy.frames).slice(30, 90));
    // Picture and sound keep the offset the file has (the AAC encoder adds to the 45 ms).
    const info = probe(late);
    const lag = Number(info.streams.find((s: any) => s.codec_type === 'video').start_time) - Number(info.format.start_time);
    assert.ok(lag > 0.02, `the fixture's picture starts late (${lag})`);
    assert.equal(read(proxy.frames)[30], 30 - Math.round(lag * 30));
  });

  test('sound lands where the timeline says', async () => {
    const file = await render(
      project('sound', 320, 180, 30, {
        clips: [clip('v', media.av.id, 7.0, 1.5, 3.5)],
        audio: [clip('a', media.beeps.id, 0.25, 0.3, 3.8), clip('b', media.beeps.id, 4.0, 2.9, 5.2)],
      }),
      'sound',
    );
    const want = [0.95, 1.95, 2.95, 4.1, 5.1, 6.1, 7.5, 8.5];
    const got = onsets(decodeAudio(file));
    assert.equal(got.length, want.length, `onsets at ${got.map((t) => t.toFixed(3))}`);
    got.forEach((t, i) => assert.ok(Math.abs(t - want[i]!) < 0.005, `beep ${i} at ${t.toFixed(4)}, expected ${want[i]}`));
    assert.ok(Math.abs(Number(probe(file).format.duration) - 9) < 0.04);
  });

  test('volume and fades of sound', async () => {
    const tone = fixture('tone.wav', (out) => ffmpeg('-f', 'lavfi', '-i', "aevalsrc='0.25*sin(2*PI*440*t)':s=48000:d=4", out));
    const r = await server.upload(tone);
    const file = await render(
      project('volume', 320, 180, 30, {
        audio: [
          clip('one', r.body.id, 0, 0, 1),
          clip('half', r.body.id, 1, 0, 1, { volume: 0.5 }),
          clip('double', r.body.id, 2, 0, 1, { volume: 2 }),
          clip('off', r.body.id, 3, 0, 1, { volume: 0 }),
          clip('fade', r.body.id, 4, 0, 4, { fadeIn: 1, fadeOut: 1 }),
          // Two at once add up.
          clip('x', r.body.id, 8, 0, 1),
          clip('y', r.body.id, 8, 0, 1),
        ],
      }),
      'volume',
    );
    const s = decodeAudio(file);
    const base = rms(s, 0.2, 0.8);
    assert.ok(Math.abs(base - 0.25 / Math.SQRT2) < 0.006, `base ${base}`);
    assert.ok(Math.abs(rms(s, 1.2, 1.8) / base - 0.5) < 0.03);
    assert.ok(Math.abs(rms(s, 2.2, 2.8) / base - 2) < 0.08);
    assert.ok(rms(s, 3.2, 3.8) < 0.003);
    assert.ok(Math.abs(rms(s, 4.45, 4.55) / base - 0.5) < 0.06, 'half way into the fade in');
    assert.ok(Math.abs(rms(s, 5.5, 6.5) / base - 1) < 0.03);
    assert.ok(Math.abs(rms(s, 7.45, 7.55) / base - 0.5) < 0.06, 'half way out of the fade out');
    assert.ok(Math.abs(rms(s, 8.2, 8.8) / base - 2) < 0.08);
  });

  test('colours survive: video, image and background', async () => {
    // Colour bars with known values, as a video and as a still.
    const bars = ['0xC83C1E', '0x1EC850', '0x2846D2', '0x808080', '0xFFFFFF', '0x000000'];
    const chart = fixture('chart.png', (out) => {
      const inputs = bars.flatMap((c) => ['-f', 'lavfi', '-i', `color=c=${c}:s=64x216,format=rgb24`]);
      ffmpeg(...inputs, '-filter_complex', `hstack=inputs=${bars.length}`, '-frames:v', '1', out);
    });
    const moving = fixture('chart.mp4', (out) =>
      ffmpeg('-loop', '1', '-framerate', '30', '-i', chart, '-t', '1', '-vf', 'scale=out_color_matrix=bt709:out_range=tv,format=yuv420p,setparams=colorspace=bt709:color_primaries=bt709:color_trc=bt709:range=tv', '-c:v', 'libx264', '-crf', '8', out),
    );
    const still = (await server.upload(chart)).body;
    const video = (await server.upload(moving)).body;
    const file = await render(project('colour', 384, 216, 30, { clips: [clip('v', video.id, 0, 0, 1), clip('i', still.id, 1, 0, 1)] }), 'colour');
    const { frames, width, height } = decodeFrames(file);
    for (const [k, label] of [[10, 'video'], [45, 'image']] as const) {
      bars.forEach((hex, i) => {
        const want = [1, 3, 5].map((n) => parseInt(hex.slice(2)[n - 1]! + hex.slice(2)[n]!, 16));
        const got = pixel({ width, height, data: frames[k]! }, i * 64 + 32, 108);
        got.forEach((v, c) => assert.ok(Math.abs(v - want[c]!) <= 4, `${label} ${hex}: got ${got}`));
      });
    }
  });

  test('pictures: fit, gap, picture fades and titles', async () => {
    const file = await render(
      project('pictures', 384, 216, 30, {
        clips: [clip('w', media.white.id, 0, 0, 3, { fadeIn: 1, fadeOut: 1 }), clip('r', media.red.id, 3.5, 0, 1)],
        titles: [{ id: 't', text: '████', start: 1, end: 2, x: 0.25, y: 0.3, size: 0.2, color: '#0000ff' }],
      }),
      'pictures',
    );
    const { frames, width, height } = decodeFrames(file);
    assert.equal(frames.length, 135);
    const at = (k: number, x: number, y: number) => pixel({ width, height, data: frames[k]! }, x, y);
    assert.ok(at(0, 100, 150)[0] < 8, 'fade in starts black');
    assert.ok(Math.abs(at(15, 100, 150)[0] - 128) < 8, `half faded in: ${at(15, 100, 150)}`);
    assert.ok(at(30, 300, 150)[0] > 248);
    assert.ok(Math.abs(at(75, 100, 150)[0] - 128) < 8, 'half faded out');
    assert.ok(at(100, 192, 108)[0] < 8, 'gap is black');
    // 200x100 on 384x216: 384x192, so 12 black lines above and below.
    assert.ok(at(110, 192, 108)[0] > 230 && at(110, 192, 108)[1] < 30, 'image is shown');
    assert.ok(at(110, 192, 5)[0] < 30, 'bar above');
    assert.ok(at(110, 192, 16)[0] > 230, 'image reaches up to line 12');
    assert.ok(at(110, 2, 108)[0] > 230, 'image fills the width');

    const titled: number[] = [];
    let box = [1e9, 1e9, -1e9, -1e9];
    for (let k = 0; k < 90; k++) {
      let found = 0;
      for (let y = 0; y < height; y += 2) {
        for (let x = 0; x < width; x += 2) {
          const [r, g, b] = at(k, x, y);
          if (b > 90 && r < b * 0.4 && g < b * 0.4) {
            found++;
            if (k === 45) box = [Math.min(box[0]!, x), Math.min(box[1]!, y), Math.max(box[2]!, x), Math.max(box[3]!, y)];
          }
        }
      }
      if (found > 20) titled.push(k);
    }
    assert.deepEqual([titled[0], titled.at(-1), titled.length], [30, 59, 30], 'title is on screen exactly from 1 s to 2 s');
    assert.ok(Math.abs((box[0]! + box[2]!) / 2 - 0.25 * width) < 4, `title centre x: ${box}`);
    assert.ok(Math.abs((box[1]! + box[3]!) / 2 - 0.3 * height) < 4, `title centre y: ${box}`);
  });
});
