import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { B, DATA, M, MEDIA, TMP, clip, colors, finish, pcm, probe, proj, render, req, rms, setup, sleep, start, stop, up } from './helper.ts';

setup(['a.mp4', 'phone.mov', 'hdr.mov', 'alpha.webm', 'music.mp3', 'voice.wav']);

test('export: everything at once', async () => {
  const o = { color: { exposure: 20, saturation: -30 }, look: { id: 'ember', amount: 80 }, fx: { blur: 10, vignette: 50, grain: 30, glow: 20, rgb: 20 } };
  const { f } = await render(proj({
    width: 1080, height: 1920,
    clips: [clip('a', M['a.mp4'], 0, 1, 3, { fit: 'blur', ...o }), clip('b', M['phone.mov'], 2, 1, 3, { transition: { type: 'whip', duration: 0.6 }, reverse: true }), clip('c', M['hdr.mov'], 4, 0, 1, { fit: 'fill', transition: { type: 'blur', duration: 0.5 } })],
    overlays: [clip('o', M['alpha.webm'], 0.5, 0, 3, { scale: 0.4, x: 0.2, y: -0.3, mask: 'rounded', shadow: 0.5, border: { width: 0.004, color: '#ffffff' }, kf: { x: [{ t: 0, v: -0.3 }, { t: 1, v: 0.3 }] } })],
    audio: [clip('m', M['music.mp3'], 0, 0, 5, { duck: 80, audioFx: { low: 4, leveler: 50, echo: 20 } }), clip('v', M['voice.wav'], 1, 0, 3, { audioFx: { denoise: true }, speed: 1.5 })],
    graphics: [{ id: 'g', kind: 'mosaic', start: 0, end: 2, x: 0.5, y: 0.5, w: 0.3, h: 0.2, color: '#fff', amount: 0.5 }, { id: 'h', kind: 'emoji', text: '🔥', start: 0, end: 5, x: 0.2, y: 0.2, w: 0.2, h: 0.1, color: '#fff', animIn: { type: 'pop', duration: 0.4 } }],
    captions: { style: { font: 'montserrat', weight: 900, size: 0.05, color: '#ffffff', highlight: '#ffd23f', y: 0.8, upper: true, mode: 'pop', bg: '#000', bgOpacity: 0, stroke: 0.1, strokeColor: '#000', width: 0.8 }, items: [{ id: 'q', start: 0, end: 4, text: 'words that light up one after another' }] },
  }));
  assert.equal(probe(f).streams[0].nb_read_packets, '150'); if (process.env.KEEP) fs.copyFileSync(f, process.env.KEEP);
});
