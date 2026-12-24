import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { B, DATA, M, MEDIA, TMP, clip, colors, finish, pcm, probe, proj, render, req, rms, setup, sleep, start, stop, up } from './helper.ts';

setup(['sync.mp4', 'a.mp4']);

test('export: size, rate, length, cuts, sync, gaps, volume', async () => {
  const m = M['sync.mp4']; // white and a beep in the first 0.1 s of every second
  const { f } = await render(proj({ clips: [clip('a', m, 0, 0.5, 2.5), clip('b', m, 3, 1, 3, { volume: 0.5 }), clip('c', m, 5, 4, 6, { speed: 2 })] }));
  const i = probe(f), v = i.streams.find((s: any) => s.codec_type === 'video'), a = i.streams.find((s: any) => s.codec_type === 'audio');
  assert.deepEqual([v.codec_name, v.width, v.height, v.r_frame_rate, v.avg_frame_rate, v.nb_read_packets, v.pix_fmt], ['h264', 640, 360, '30/1', '30/1', '180', 'yuv420p']); assert.equal(a.codec_name, 'aac');
  const lit = colors(f).map((c, n) => (c[0] > 128 ? n : -1)).filter((n) => n >= 0);
  assert.deepEqual(lit, [15, 45, 90, 120, 150, 165].flatMap((n) => (n >= 150 ? [n, n + 1] : [n, n + 1, n + 2]))); // speed 2 shows half as many frames
  const x = pcm(f), on = (t: number) => { for (let k = Math.round((t - 0.1) * 48000); k < (t + 0.1) * 48000; k++) if (Math.abs(x[k]) > 0.02) return k / 48000; return -1; };
  for (const t of [0.5, 1.5, 4]) assert.ok(Math.abs(on(t) - t) < 0.012, `beep at ${t}: ${on(t)}`);
  assert.ok(rms(x, 2.05, 2.95) < 0.001); const r = rms(x, 3.02, 3.08) / rms(x, 0.52, 0.58); assert.ok(Math.abs(r - 0.5) < 0.05, `volume ${r}`);
});

test('export: 29.97, joined pieces have even frame times', async () => {
  const { f } = await render(proj({ fps: 29.97, clips: [clip('a', M['a.mp4'], 0, 0, 12)] })); const v = probe(f).streams[0]; assert.equal(v.r_frame_rate, '30000/1001'); assert.equal(v.nb_read_packets, '360');
  const pts = execFileSync('ffprobe', ['-v', 'error', '-select_streams', 'v', '-show_entries', 'frame=pts_time', '-of', 'csv=p=0', f], { encoding: 'utf8' }).trim().split('\n').map(parseFloat);
  assert.equal(pts.length, 360); pts.forEach((p, i) => assert.ok(Math.abs(p - (i * 1001) / 30000) < 0.002, `frame ${i} at ${p}`));
});

test('export: picture placement, image, fades, title', async () => {
  const white = path.join(MEDIA, 'white.png'); execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'color=white:s=200x400', '-frames:v', '1', '-update', '1', white]); const w = (await up('white.png')).b;
  const { f } = await render(proj({ clips: [clip('i', w, 0, 0, 2, { fadeIn: 1, fadeOut: 0.5 })], titles: [{ id: 't', text: 'HHHH', start: 2.5, end: 3, x: 0.25, y: 0.5, size: 0.2, color: '#ff0000' }] }));
  const mid = colors(f, '100:100:270:130'), left = colors(f, '200:360:0:0'); assert.equal(mid.length, 90);
  assert.ok(mid[0][0] < 8 && Math.abs(mid[15][0] - 128) < 10 && mid[40][0] > 250 && Math.abs(mid[52][0] - 136) < 10, JSON.stringify([mid[0], mid[15], mid[40], mid[52]])); assert.ok(left[40][0] < 4);
  const b = spawnSync('ffmpeg', ['-v', 'error', '-ss', '2.7', '-i', f, '-frames:v', '1', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'], { maxBuffer: 1e9 }).stdout; let x0 = 1e9, x1 = 0, y0 = 1e9, y1 = 0;
  for (let y = 0; y < 360; y++) for (let x = 0; x < 640; x++) if (b[(y * 640 + x) * 3] > 120) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
  assert.ok(Math.abs((x0 + x1) / 2 - 160) < 3 && Math.abs((y0 + y1) / 2 - 180) < 3 && y1 - y0 > 45 && y1 - y0 < 75, `title at ${[x0, x1, y0, y1]}`); assert.ok(b[2] < 10);
});
