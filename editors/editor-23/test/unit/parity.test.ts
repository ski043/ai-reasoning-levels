// The preview (WebGL2 in headless Chrome) and the export (CPU in Node) must draw the same
// pictures. Every feature of the plan specification is rendered by both and compared.
// Differences are written to .work/parity/<case>.png as CPU | GL | difference x 8.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import { stripTypeScriptTypes } from 'node:module';
import path from 'node:path';
import { createCanvas, GlobalFonts, ImageData } from '@napi-rs/canvas';
import { chromium } from 'playwright-core';
import type { Browser, Page } from 'playwright-core';
import { buildFramePlan } from '../../shared/plan.ts';
import type { MediaLayer } from '../../shared/plan.ts';
import { FONTS } from '../../shared/fonts.ts';
import { layoutText, setServerText } from '../../shared/raster.ts';
import type { Ctx } from '../../shared/raster.ts';
import { ANIM_TYPES, BLEND_MODES, SHAPE_TYPES, TRANSITION_TYPES } from '../../shared/types.ts';
import type { Clip, MediaInfo, ProjectData, Shape, Title } from '../../shared/types.ts';
import { conformRate, proxyArgs, rgbaDecodeArgs } from '../../server/media/conform.ts';
import type { MediaMeta } from '../../server/media/conform.ts';
import { CpuCompositor } from '../../server/render/cpu/compositor.ts';
import { FULL, nextPictureId, premultiply } from '../../server/render/cpu/picture.ts';
import type { Picture } from '../../server/render/cpu/picture.ts';

const ROOT = path.resolve(import.meta.dirname, '../..');
const OUT = path.join(ROOT, '.work/parity');
const W = 640, H = 360;

for (const f of FONTS) GlobalFonts.registerFromPath(path.join(ROOT, 'assets/fonts', f.file), f.family);
// as in server/render/segment.ts
setServerText({ createCanvas, embolden: 0.2 });

// ---------------------------------------------------------------- synthetic pictures

interface Source { width: number; height: number; data: Uint8Array }

function paint(width: number, height: number, draw: (x: number, y: number) => [number, number, number, number]): Source {
  const data = new Uint8Array(width * height * 4);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) data.set(draw(x, y), (y * width + x) * 4);
  return { width, height, data };
}

const SOURCES: Record<string, Source> = {
  // gradients, rings and fine lines: shows any sampling or rounding difference
  va: paint(480, 270, (x, y) => {
    const ring = Math.floor(Math.hypot(x - 200, y - 130) / 17) % 2;
    const line = x % 23 === 0 || y % 29 === 0;
    return line ? [255, 255, 255, 255] : [(x * 255) / 479, (y * 255) / 269, ring ? 220 : 40, 255];
  }),
  vb: paint(480, 270, (x, y) => {
    const check = (Math.floor(x / 32) + Math.floor(y / 32)) % 2;
    return [check ? 200 : 30, 255 - (x * 200) / 479, (y * 255) / 269, 255];
  }),
  // green screen with a subject that has a greenish fringe
  gs: paint(480, 270, (x, y) => {
    const d = Math.hypot(x - 240, y - 150);
    if (d < 70) return [210, 60 + (x % 60), 90, 255];
    if (d < 80) return [110, 190, 60, 255];
    return [20 + (y % 7), 200 + (x % 11), 40, 255];
  }),
  img: paint(320, 240, (x, y) => {
    const d = Math.hypot(x - 160, y - 120);
    const alpha = d < 80 ? 255 : d < 140 ? Math.round(((140 - d) / 60) * 255) : 0;
    return x < 40 && y < 40 ? [255, 255, 0, 255] : [250, (x * 255) / 319, 30, alpha];
  }),
  // detail at every pixel, for effects whose size is given in project pixels
  tex: paint(1280, 720, (x, y) => {
    const n = (a: number, b: number) => ((Math.imul(a * 73856093 ^ b * 19349663, 83492791) >>> 8) & 255);
    const v = 60 + n(x >> 3, y >> 3) * 0.3 + n(x >> 1, y >> 1) * 0.2;
    return [v, v * 0.9, 255 - v, 255];
  }),
  // portrait picture for backdrops
  tall: paint(270, 480, (x, y) => [(y * 255) / 479, 90, (x * 255) / 269, 255]),
};

const media = (id: string, type: 'video' | 'image'): MediaInfo => ({
  id, type, duration: type === 'video' ? 10 : null, width: SOURCES[id].width, height: SOURCES[id].height, fps: type === 'video' ? 30 : null, hasAudio: false,
});
const MEDIA: Record<string, MediaInfo> = {
  va: media('va', 'video'), vb: media('vb', 'video'), gs: media('gs', 'video'), img: media('img', 'image'), tall: media('tall', 'video'), tex: media('tex', 'video'),
};

// ---------------------------------------------------------------- cases

const clip = (mediaId: string, extra: Partial<Clip> = {}): Clip => ({ id: `c-${mediaId}`, mediaId, start: 0, in: 0, out: 4, volume: 1, fadeIn: 0, fadeOut: 0, ...extra });
const project = (extra: Partial<ProjectData> = {}): ProjectData => ({ name: 'p', width: W, height: H, fps: 30, clips: [], audio: [], titles: [], ...extra });
const title = (extra: Partial<Title> = {}): Title => ({ id: 't', text: 'Parity check 123', start: 0, end: 4, x: 0.5, y: 0.5, size: 0.12, color: '#ffffff', ...extra });
const overlay = (mediaId: string, extra: Partial<Clip> = {}, track = 1) => ({ ...clip(mediaId, { id: `o-${mediaId}-${track}`, ...extra }), track });

interface Case {
  name: string;
  project: ProjectData;
  time: number;
  width?: number;
  height?: number;
  /** text is rasterised by two different font engines */
  text?: boolean;
  /** small dense glyphs: the two engines differ along far more edges */
  dense?: boolean;
}

const cases: Case[] = [];
const add = (name: string, p: ProjectData, time = 1.0, extra: Partial<Case> = {}) => cases.push({ name, project: p, time, ...extra });
const onVideo = (extra: Partial<Clip>, id = 'va') => project({ clips: [clip(id, extra)] });

add('video', onVideo({}));
add('video-odd-size', onVideo({}), 1, { width: 321, height: 181 });
add('background-gap', project({ background: '#3a5f8c' }));
add('fit-cover-crop', onVideo({ transform: { fit: 'cover', crop: { left: 0.13, top: 0.07, right: 0.21, bottom: 0.11 } } }, 'tall'));
add('fit-stretch', onVideo({ transform: { fit: 'stretch' } }, 'tall'));
add('scaled-moved', onVideo({ transform: { scale: 0.63, x: 0.37, y: 0.58 } }));
add('keyframed', onVideo({ keyframes: { scale: [{ t: 0, v: 1 }, { t: 3, v: 1.7 }], x: [{ t: 0, v: 0.4 }, { t: 3, v: 0.6 }] } }), 1.37);
add('rotated', onVideo({ transform: { scale: 0.6, rotation: 17 } }));
add('rotated-90', onVideo({ transform: { scale: 0.6, rotation: 90 } }));
add('rotated-border', onVideo({ transform: { scale: 0.55, rotation: -31 }, border: { width: 0.02, color: '#ffd83d' } }));
add('flip', onVideo({ transform: { flipH: true, flipV: true } }));
add('mirror', onVideo({ effects: { mirror: true } }));
add('pixelate', onVideo({ effects: { pixelate: 0.5 } }));
add('glitch', onVideo({ effects: { glitch: 0.8 } }), 1.1);
add('chromatic', onVideo({ effects: { chromatic: 0.7 } }));
add('sharpen', onVideo({ effects: { sharpen: 0.8 } }));
add('sharpen-chromatic', onVideo({ effects: { sharpen: 0.5, chromatic: 0.4 } }));
add('vignette', onVideo({ effects: { vignette: 0.9 } }));
add('grain', onVideo({ effects: { grain: 0.8 } }), 1.2);
add('blur-small', onVideo({ effects: { blur: 0.08 } }));
add('blur-medium', onVideo({ effects: { blur: 0.3 } }));
add('blur-large', onVideo({ effects: { blur: 1 } }));
add('grade-look', onVideo({ look: { id: 'cinematic', strength: 0.9 } }));
add('grade-manual', onVideo({ color: { exposure: 0.3, contrast: 0.2, saturation: -0.4, vibrance: 0.3, temperature: -0.3, tint: 0.2, highlights: 0.3, shadows: -0.2, fade: 0.2, hue: 40 } }));
add('grade-noir-image', onVideo({ look: { id: 'noir', strength: 1 } }, 'img'));
add('chroma-key', project({ clips: [clip('va')], overlays: [overlay('gs', { chroma: { color: '#14c828', similarity: 0.35, smoothness: 0.3, spill: 0.8 } })] }));
add('mask-rounded', project({ background: '#202020', clips: [clip('va', { transform: { scale: 0.7 }, mask: { type: 'rounded', radius: 0.2 } })] }));
add('mask-ellipse', project({ clips: [clip('va', { transform: { scale: 0.8 }, mask: { type: 'ellipse' } })] }));
add('mask-feather', project({ clips: [clip('va'), ], overlays: [overlay('vb', { transform: { scale: 0.5, x: 0.7, y: 0.6 }, mask: { type: 'ellipse', feather: 0.2 } })] }));
add('mask-rounded-feather-rotated', onVideo({ transform: { scale: 0.6, rotation: 12 }, mask: { type: 'rounded', radius: 0.3, feather: 0.08 } }));
add('border-shadow', project({
  background: '#888888',
  clips: [],
  overlays: [overlay('va', { transform: { scale: 0.45, x: 0.3, y: 0.4 }, mask: { type: 'rounded', radius: 0.1 }, border: { width: 0.015, color: '#ff3366' }, shadow: { blur: 0.05, dx: 0.03, dy: 0.04, color: '#000000', opacity: 0.8 } }),
    overlay('vb', { transform: { scale: 0.35, x: 0.72, y: 0.62, opacity: 0.8 }, shadow: { blur: 0, dx: -0.03, dy: 0.03, color: '#1020ff', opacity: 0.6 } }, 2)],
}));
add('image-alpha', project({ clips: [clip('va')], overlays: [overlay('img', { transform: { scale: 0.8 } })] }));
add('image-alpha-scaled-opacity', project({ clips: [clip('vb')], overlays: [overlay('img', { transform: { scale: 0.57, x: 0.33, y: 0.41, opacity: 0.6, rotation: 8 } })] }));
add('image-alpha-blur', project({ clips: [clip('vb')], overlays: [overlay('img', { effects: { blur: 0.25 } })] }));
for (const blend of BLEND_MODES) {
  add(`blend-${blend}`, project({ clips: [clip('va')], overlays: [overlay('vb', { blend, transform: { scale: 0.75, opacity: 0.85 } })] }));
}
add('backdrop-blur', project({ clips: [clip('tall', { backdrop: { type: 'blur', amount: 0.6 } })] }));
add('backdrop-blur-graded', project({ clips: [clip('tall', { backdrop: { type: 'blur' }, look: { id: 'warm', strength: 1 } })] }));
add('backdrop-color', project({ clips: [clip('tall', { backdrop: { type: 'color', color: '#7733aa' } })] }));
add('fade-from-black', onVideo({ fadeIn: 2 }), 0.7);
add('overlay-fade', project({ clips: [clip('va')], overlays: [overlay('vb', { fadeOut: 3, transform: { scale: 0.5 } })] }), 2.5);
for (const type of ANIM_TYPES) {
  add(`clip-anim-${type}`, project({ background: '#202830', clips: [clip('va', { animIn: { type, duration: 1 } })] }), 0.4);
}
add('clip-anim-out-wipe-shadow', project({ clips: [clip('vb')], overlays: [overlay('va', { out: 2, transform: { scale: 0.5 }, animOut: { type: 'wipe', duration: 1 }, shadow: { blur: 0.04, dx: 0.05, dy: 0.05, color: '#000000', opacity: 1 } })] }), 1.4);

// effects stacked on one layer: the export takes different loops for different combinations
add('stack-framed', project({
  background: '#31425f',
  clips: [clip('va', { transform: { scale: 0.86, flipH: true }, effects: { vignette: 0.7, grain: 0.5 }, mask: { type: 'rounded', radius: 0.09 }, border: { width: 0.012, color: '#ffffff' }, shadow: { blur: 0.04, dx: 0.01, dy: 0.02, color: '#000000', opacity: 0.7 } })],
}), 1.2);
add('stack-mirror-glitch', onVideo({ effects: { glitch: 0.9, mirror: true, vignette: 0.6 } }), 1.3);
add('stack-pixelate-blend', project({ clips: [clip('va')], overlays: [overlay('vb', { blend: 'screen', effects: { pixelate: 0.4, grain: 0.6 }, transform: { scale: 0.7, x: 0.4, opacity: 0.75 } })] }), 1.1);
add('stack-sharpen-key', project({ clips: [clip('va')], overlays: [overlay('gs', { transform: { flipH: true, flipV: true, scale: 0.9 }, effects: { sharpen: 0.4, vignette: 0.4 }, color: { exposure: 0.2, saturation: 0.4 }, chroma: { color: '#14c828', similarity: 0.35, smoothness: 0.3, spill: 0.8 } })] }));
add('stack-alpha-image', project({ clips: [clip('vb')], overlays: [overlay('img', { blend: 'multiply', effects: { vignette: 0.8, sharpen: 0.3 }, transform: { scale: 0.9, opacity: 0.65 } })] }));
add('stack-shadow-ellipse', project({ background: '#888888', clips: [clip('va', { transform: { scale: 0.6 }, mask: { type: 'ellipse', feather: 0.15 }, shadow: { blur: 0.06, dx: 0.04, dy: 0.04, color: '#000000', opacity: 0.9 } })] }));
add('stack-shadow-soft-corner', project({ background: '#888888', clips: [clip('va', { transform: { scale: 0.6 }, mask: { type: 'rounded', radius: 0.4, feather: 0.1 }, shadow: { blur: 0.02, dx: 0, dy: 0, color: '#000000', opacity: 1 } })] }));
add('stack-rotated-wipe', project({ background: '#202830', clips: [clip('va', { transform: { rotation: 7, flipV: true }, animIn: { type: 'wipe', duration: 2 } })] }), 0.9);

// transitions: two adjacent clips, sampled inside the window
for (const type of TRANSITION_TYPES) {
  for (const p of [0.18, 0.5, 0.81]) {
    add(`transition-${type}-${Math.round(p * 100)}`, project({
      clips: [clip('va', { id: 'a', out: 2 }), clip('vb', { id: 'b', start: 2, out: 2, transition: { type, duration: 1 } })],
    }), 1.5 + p);
  }
}

// a preview smaller than the project: effect sizes are those of the project
const large = (effects: Clip['effects']) => project({ width: 1280, height: 720, clips: [clip('tex', { effects })] });
add('small-preview-sharpen', large({ sharpen: 0.9 }));
add('small-preview-pixelate-grain', large({ pixelate: 0.4, grain: 0.7 }), 1.2);

// text and shapes
add('title-plain', project({ clips: [clip('va')], titles: [title()] }), 1, { text: true });
add('title-styled', project({
  clips: [clip('vb')],
  titles: [title({ font: 'Montserrat-800', size: 0.14, stroke: { color: '#000000', width: 0.08 }, shadow: { color: '#000000', blur: 0.2, x: 0.05, y: 0.08, opacity: 0.8 } }),
    title({ id: 't2', text: 'boxed line\nsecond line', y: 0.8, size: 0.07, font: 'Lora-500', box: { color: '#102060', opacity: 0.8, padding: 0.35, radius: 0.3 }, letterSpacing: 0.05, align: 'left' })],
}), 1, { text: true });
add('title-rotated-scaled', project({ clips: [clip('va')], titles: [title({ rotation: -14, uppercase: true, keyframes: { scale: [{ t: 0, v: 1 }, { t: 2, v: 1.6 }] } })] }), 0.9, { text: true });
for (const type of ['typewriter', 'pop', 'blur', 'wipe', 'slideUp'] as const) {
  add(`title-anim-${type}`, project({ clips: [clip('va')], titles: [title({ animIn: { type, duration: 1.5 } })] }), 0.6, { text: true });
}
add('captions-highlight', project({
  clips: [clip('va')],
  captions: [{ id: 'k', start: 0, end: 3, text: 'these words are highlighted one by one', words: 'these words are highlighted one by one'.split(' ').map((text, i) => ({ text, start: i * 0.4, end: i * 0.4 + 0.4 })) }],
}), 1.3, { text: true });
add('shapes', project({
  clips: [clip('vb')],
  shapes: SHAPE_TYPES.map((type, i): Shape => ({
    id: `s${i}`, type, start: 0, end: 4, x: 0.14 + (i % 4) * 0.24, y: 0.3 + Math.floor(i / 4) * 0.4, w: 0.18, h: type === 'line' ? 0.02 : 0.22,
    fill: '#ff8800', stroke: '#112233', strokeWidth: 0.012, radius: 0.2, rotation: i * 11, opacity: 0.9,
  })),
}), 2.2);
// scripts and pictures the bundled fonts lack, and text that has to be broken without spaces
const SCRIPTS: Record<string, string> = {
  chinese: '这是一个很长的中文标题，没有任何空格，必须自动换行才能放进画面里。',
  japanese: 'こんにちは世界。これは自動改行のテストです！',
  arabic: 'مرحبا بالعالم هذا عنوان طويل لاختبار التفاف السطر',
  hebrew: 'שלום עולם, זו כותרת ארוכה לבדיקת גלישת שורות 2024!',
  hindi: 'नमस्ते दुनिया यह एक परीक्षण है',
  thai: 'สวัสดีชาวโลกนี่คือการทดสอบการตัดบรรทัดอัตโนมัติสำหรับข้อความภาษาไทย',
  korean: '안녕하세요 세계 여러분',
  url: 'https://www.example.com/a-very-long-address/that/never/ends?with=parameters&and=more_of_them',
  emoji: 'Like 👍 and subscribe 🎉 ✔ ❤ 👨‍👩‍👧 🇩🇪 ➤',
};
for (const [name, text] of Object.entries(SCRIPTS)) {
  add(`script-${name}`, project({ clips: [clip('vb')], titles: [title({ text, size: 0.09, stroke: { color: '#000000', width: 0.06 }, shadow: { color: '#000000', blur: 0.1, x: 0.04, y: 0.06, opacity: 0.7 } })] }), 1, { text: true, dense: true });
}
for (const [name, text] of [['hebrew', 'שלום עולם iPhone 15 זה מבחן'], ['latin', 'emoji 🎉 in a caption 👍 here']] as const) {
  add(`captions-highlight-${name}`, project({
    clips: [clip('va')],
    captions: [{ id: 'k', start: 0, end: 3, text, words: text.split(' ').map((w, i) => ({ text: w, start: i * 0.4, end: i * 0.4 + 0.4 })) }],
  }), 1.3, { text: true });
}
add('everything', project({
  background: '#101820',
  clips: [clip('tall', { backdrop: { type: 'blur', amount: 0.4 }, look: { id: 'vivid', strength: 0.7 }, effects: { vignette: 0.4 } })],
  overlays: [overlay('gs', { transform: { scale: 0.45, x: 0.76, y: 0.66 }, chroma: { color: '#14c828', similarity: 0.35, smoothness: 0.3, spill: 0.6 } }),
    overlay('img', { transform: { scale: 0.3, x: 0.14, y: 0.2 }, animIn: { type: 'spin', duration: 2 } }, 2)],
  shapes: [{ id: 's', type: 'progress', start: 0, end: 4, x: 0.5, y: 0.95, w: 0.9, h: 0.03, fill: '#35d0a0' }],
  titles: [title({ y: 0.12, size: 0.09 })],
}), 1.2, { text: true });

// punch-in: only a part of the (cropped) picture, in the same place and size
add('punch', onVideo({ punch: { zoom: 1.4, x: 0.3, y: 0.62 } }));
add('punch-edge-cover-crop', onVideo({ punch: { zoom: 2.5, x: 1, y: 0 }, transform: { fit: 'cover', crop: { left: 0.1, top: 0.05, right: 0.2, bottom: 0.1 } } }, 'tall'));
add('punch-keyframed-rotated-blur', onVideo({ punch: { zoom: 1.8, x: 0.4, y: 0.4 }, effects: { blur: 0.2 }, keyframes: { scale: [{ t: 0, v: 0.6 }, { t: 3, v: 1 }], rotation: [{ t: 0, v: 0 }, { t: 3, v: 20 }] } }), 1.3);
add('punch-backdrop', project({ clips: [clip('tall', { punch: { zoom: 1.3, x: 0.5, y: 0.3 }, backdrop: { type: 'blur', amount: 0.5 } })] }));
add('punch-overlay-masked', project({ clips: [clip('vb')], overlays: [overlay('va', { punch: { zoom: 2, x: 0.7, y: 0.7 }, transform: { scale: 0.5, x: 0.7, y: 0.35 }, mask: { type: 'ellipse' }, border: { width: 0.012, color: '#ffffff' } })] }));
add('punch-transition-zoom', project({ clips: [clip('va', { id: 'a', out: 2 }), clip('vb', { id: 'b', start: 2, out: 2, punch: { zoom: 1.5, x: 0.2, y: 0.8 }, transition: { type: 'slideLeft', duration: 1 } })] }), 2.1);

// the watermark: on top of everything, titles and transitions included
add('watermark', project({ clips: [clip('va')], watermark: { mediaId: 'img', x: 0.86, y: 0.16, scale: 0.2, opacity: 0.75 } }));
add('watermark-over-title-transition', project({
  clips: [clip('va', { id: 'a', out: 2 }), clip('vb', { id: 'b', start: 2, out: 2, transition: { type: 'dissolve', duration: 1 } })],
  titles: [title({ y: 0.5, size: 0.2 })],
  watermark: { mediaId: 'img', x: 0.5, y: 0.5, scale: 0.4, opacity: 1 },
}), 2.0, { text: true });
add('watermark-beyond-edge', project({ clips: [clip('vb')], watermark: { mediaId: 'img', x: 1, y: 0, scale: 0.33, opacity: 1 } }), 1, { width: 321, height: 181 });

// ---------------------------------------------------------------- the two renderers

const cpu = new CpuCompositor((w, h) => createCanvas(w, h));
const measure = createCanvas(16, 16).getContext('2d') as unknown as Ctx;

const pictures = new Map<string, Picture>();
function cpuPicture(layer: MediaLayer): Picture {
  let p = pictures.get(layer.mediaId);
  if (!p) {
    const s = SOURCES[layer.mediaId];
    const data = Uint8Array.from(s.data);
    const opaque = layer.mediaType === 'video';
    if (!opaque) premultiply(data);
    p = { data, width: s.width, height: s.height, region: FULL, opaque, graded: false, id: nextPictureId() };
    pictures.set(layer.mediaId, p);
  }
  return p;
}

function cpuRender(c: Case): Uint8Array {
  const width = c.width ?? W, height = c.height ?? H;
  const plan = buildFramePlan(c.project, MEDIA, c.time, width, height, measure);
  const out = new Uint8Array(width * height * 4);
  cpu.render(plan, cpuPicture, out);
  return out;
}

const HARNESS = `<!doctype html><meta charset="utf-8"><body style="margin:0;background:#000">
<canvas id="c"></canvas>
<script type="module">
import { buildFramePlan } from '/shared/plan.ts';
import { FONTS } from '/shared/fonts.ts';
import { layoutText } from '/shared/raster.ts';
import { GlCompositor } from '/web/src/engine/gl/compositor.ts';

window.setup = async (media, sizes) => {
  await Promise.all(FONTS.map(async (f) => {
    const face = new FontFace(f.family, 'url(/assets/fonts/' + f.file + ')', { weight: '1 1000' });
    await face.load();
    document.fonts.add(face);
  }));
  const pictures = {};
  for (const [id, [w, h]] of Object.entries(sizes)) {
    const bytes = await (await fetch('/picture/' + id)).arrayBuffer();
    pictures[id] = new ImageData(new Uint8ClampedArray(bytes), w, h);
  }
  const canvas = document.getElementById('c');
  const compositor = new GlCompositor(canvas);
  const measure = document.createElement('canvas').getContext('2d');
  const sources = { get: (l) => ({ source: pictures[l.mediaId], width: pictures[l.mediaId].width, height: pictures[l.mediaId].height, stamp: l.mediaId }) };
  const gl = () => canvas.getContext('webgl2');
  const read = (w, h) => {
    const g = gl();
    const flipped = new Uint8Array(w * h * 4);
    g.bindFramebuffer(g.FRAMEBUFFER, null);
    g.readPixels(0, 0, w, h, g.RGBA, g.UNSIGNED_BYTE, flipped);
    const out = new Uint8Array(w * h * 4);
    for (let y = 0; y < h; y++) out.set(flipped.subarray((h - 1 - y) * w * 4, (h - y) * w * 4), y * w * 4);
    let s = '';
    for (let i = 0; i < out.length; i += 32768) s += String.fromCharCode.apply(null, out.subarray(i, i + 32768));
    return btoa(s);
  };
  window.renderCase = (c) => {
    const plan = buildFramePlan(c.project, media, c.time, c.width, c.height, measure);
    compositor.render(plan, sources);
    const error = gl().getError();
    if (error) throw new Error('GL error ' + error);
    return read(c.width, c.height);
  };
  window.compositor = compositor;
  window.sources = sources;
  window.measure = measure;
  window.layout = (text, style, px, maxWidth) => layoutText(measure, text, style, px, maxWidth);
  window.read = read;
  window.plan = (p, t, w, h) => buildFramePlan(p, media, t, w, h, measure);
};
window.loaded = true;
</script>`;

function serve(extra: Map<string, Buffer>): Promise<{ url: string; close: () => void }> {
  const server = http.createServer((req, res) => {
    const url = new URL(req.url!, 'http://x').pathname;
    try {
      if (url === '/') return void res.writeHead(200, { 'content-type': 'text/html' }).end(HARNESS);
      const given = extra.get(url);
      if (given) return void res.writeHead(200, { 'content-type': 'application/octet-stream' }).end(given);
      if (url.startsWith('/picture/')) return void res.writeHead(200).end(Buffer.from(SOURCES[url.slice(9)].data));
      if (/^\/(shared|web\/src\/engine\/gl)\/[\w./-]+\.ts$/.test(url) && !url.includes('..')) {
        const code = stripTypeScriptTypes(readFileSync(path.join(ROOT, url), 'utf8'));
        return void res.writeHead(200, { 'content-type': 'text/javascript' }).end(code);
      }
      if (/^\/assets\/fonts\/[\w.-]+\.ttf$/.test(url)) return void res.writeHead(200, { 'content-type': 'font/ttf' }).end(readFileSync(path.join(ROOT, url)));
      res.writeHead(404).end();
    } catch (e) {
      res.writeHead(500).end(String(e));
    }
  });
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address() as { port: number };
      resolve({ url: `http://127.0.0.1:${port}/`, close: () => server.close() });
    });
  });
}

// ---------------------------------------------------------------- comparison

interface Difference { mean: number; over8: number; over40: number; max: number }

function compare(a: Uint8Array, b: Uint8Array): Difference {
  let sum = 0, over8 = 0, over40 = 0, max = 0;
  for (let i = 0; i < a.length; i += 4) {
    const d0 = Math.abs(a[i] - b[i]), d1 = Math.abs(a[i + 1] - b[i + 1]), d2 = Math.abs(a[i + 2] - b[i + 2]);
    const d = Math.max(d0, d1, d2);
    sum += d0 + d1 + d2;
    if (d > 8) over8++;
    if (d > 40) over40++;
    if (d > max) max = d;
  }
  const pixels = a.length / 4;
  return { mean: sum / (pixels * 3), over8: over8 / pixels, over40: over40 / pixels, max };
}

function writeDiff(name: string, a: Uint8Array, b: Uint8Array, w: number, h: number): string {
  const canvas = createCanvas(w * 3, h);
  const ctx = canvas.getContext('2d');
  const put = (data: Uint8Array, x: number) => {
    const rgba = new Uint8ClampedArray(data.length);
    for (let i = 0; i < data.length; i += 4) rgba.set([data[i], data[i + 1], data[i + 2], 255], i);
    ctx.putImageData(new ImageData(rgba, w, h), x, 0);
  };
  put(a, 0);
  put(b, w);
  const d = new Uint8Array(a.length);
  for (let i = 0; i < a.length; i += 4) for (let c = 0; c < 3; c++) d[i + c] = Math.min(255, Math.abs(a[i + c] - b[i + c]) * 8);
  put(d, 2 * w);
  const file = path.join(OUT, `${name}.png`);
  writeFileSync(file, canvas.toBuffer('image/png'));
  return file;
}

// ---------------------------------------------------------------- tests

let browser: Browser;
let page: Page;
let server: { url: string; close: () => void };
const extraFiles = new Map<string, Buffer>();

test.before(async () => {
  rmSync(OUT, { recursive: true, force: true });
  mkdirSync(OUT, { recursive: true });
  server = await serve(extraFiles);
  browser = await chromium.launch({ channel: 'chrome', args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] });
  page = await browser.newPage();
  page.on('pageerror', (e) => console.error('page:', e.message));
  page.on('console', (m) => (m.type() === 'error' || m.type() === 'warning') && console.error('console:', m.text()));
  await page.goto(server.url);
  await page.waitForFunction('window.loaded');
  const sizes = Object.fromEntries(Object.entries(SOURCES).map(([id, s]) => [id, [s.width, s.height]]));
  await page.evaluate(([m, s]) => (window as any).setup(m, s), [MEDIA, sizes] as const);
});

test.after(async () => {
  await browser?.close();
  server?.close();
});

async function glRender(c: Case): Promise<Uint8Array> {
  const encoded = (await page.evaluate((x) => (window as any).renderCase(x), { project: c.project, time: c.time, width: c.width ?? W, height: c.height ?? H })) as string;
  return new Uint8Array(Buffer.from(encoded, 'base64'));
}

test('preview and export draw every feature alike', async () => {
  const report: string[] = [];
  const failures: string[] = [];
  for (const c of cases) {
    const a = cpuRender(c);
    const b = await glRender(c);
    const d = compare(a, b);
    // text is shaped by FreeType on the server and CoreText in Chrome: only glyph edges may differ
    const ok = c.dense ? d.mean < 3.6 && d.over40 < 0.03 : c.text ? d.mean < 1.6 && d.over40 < 0.012 : d.mean < 0.9 && d.over8 < 0.004;
    report.push(`${ok ? 'ok  ' : 'FAIL'} ${c.name.padEnd(34)} mean ${d.mean.toFixed(3)}  >8 ${(d.over8 * 100).toFixed(3)}%  >40 ${(d.over40 * 100).toFixed(3)}%  max ${d.max}`);
    if (!ok) failures.push(`${c.name}: ${writeDiff(c.name, a, b, c.width ?? W, c.height ?? H)}`);
    else if (process.env.PARITY_KEEP) writeDiff(c.name, a, b, c.width ?? W, c.height ?? H);
  }
  writeFileSync(path.join(OUT, 'report.txt'), report.join('\n') + '\n');
  assert.deepEqual(failures, [], `\n${report.filter((l) => l.startsWith('FAIL')).join('\n')}`);
});

test('both canvases break lines and place words alike in every script', async () => {
  const wrong: string[] = [];
  for (const font of ['Inter-800', 'Anton-400', 'Pacifico-400', 'Montserrat-500']) {
    for (const [name, text] of [...Object.entries(SCRIPTS), ['mixed', 'Trip to 東京 2024 — مع iPhone 15 and שלום']]) {
      for (const [px, maxWidth] of [[36, 320], [90, 1000], [150, 1800]]) {
        const style = title({ font, text });
        const a = layoutText(measure, text, style, px, maxWidth);
        const b = (await page.evaluate(([t, s, p, m]) => (window as any).layout(t, s, p, m), [text, style, px, maxWidth] as const)) as typeof a;
        const same = a.lines.map((l) => l.text).join('|') === b.lines.map((l) => l.text).join('|')
          && Math.abs(a.capHeight - b.capHeight) < 0.01
          && a.lines.every((l, i) => Math.abs(l.width - b.lines[i].width) < px * 0.06
            && l.words.every((w, j) => w.index === b.lines[i].words[j].index && Math.abs(w.x - b.lines[i].words[j].x) < px * 0.06));
        if (!same) wrong.push(`${font} ${name} ${px}: ${a.lines.map((l) => `${l.text} (${l.width.toFixed(1)})`).join('|')} / ${b.lines.map((l) => `${l.text} (${l.width.toFixed(1)})`).join('|')}`);
        assert.ok(a.width <= maxWidth * 1.01 + 1, `${name} overflows: ${a.width} > ${maxWidth}`);
      }
    }
  }
  assert.deepEqual(wrong, []);
});

test('sharpen, grain and pixelate in a small preview are as strong as in the export seen small', () => {
  const sized = (effects: Clip['effects'], width: number) => cpuRender({ name: 'x', project: large(effects), time: 1.2, width, height: (width * 9) / 16 });
  const half = (a: Uint8Array) => {
    const out = new Float64Array(640 * 360);
    for (let y = 0; y < 360; y++) for (let x = 0; x < 640; x++) {
      const at = (dx: number, dy: number) => a[((y * 2 + dy) * 1280 + x * 2 + dx) * 4];
      out[y * 640 + x] = (at(0, 0) + at(1, 0) + at(0, 1) + at(1, 1)) / 4;
    }
    return out;
  };
  const effectOf = (name: string, effects: Clip['effects']) => {
    const exported = half(sized(effects, 1280)), plainExport = half(sized({}, 1280));
    const preview = sized(effects, 640), plain = sized({}, 640);
    let e = 0, p = 0;
    for (let i = 0; i < exported.length; i++) {
      e += Math.abs(exported[i] - plainExport[i]);
      p += Math.abs(preview[i * 4] - plain[i * 4]);
    }
    assert.ok(p / e > 0.6 && p / e < 1.6, `${name}: the preview shows ${(p / e).toFixed(2)} times the effect of the export`);
  };
  effectOf('sharpen', { sharpen: 0.9 });
  effectOf('grain', { grain: 0.8 });
  effectOf('pixelate', { pixelate: 0.5 });
});

test('every case draws something (the comparison is not of two black frames)', () => {
  const flat = cases.filter((c) => {
    if (c.name.startsWith('transition-fadeBlack-50') || c.name.startsWith('transition-fadeWhite-50')) return false;
    const a = cpuRender(c);
    let min = 255, max = 0;
    for (let i = 0; i < a.length; i += 4) {
      min = Math.min(min, a[i]);
      max = Math.max(max, a[i]);
    }
    return max - min < 8;
  }).map((c) => c.name);
  assert.deepEqual(flat, ['background-gap']);
});

test('a decoded H.264 frame looks the same through WebCodecs and through the export decode', async () => {
  const dir = path.join(OUT, 'video');
  mkdirSync(dir, { recursive: true });
  const source = path.join(dir, 'source.mp4');
  execFileSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc2=s=640x360:r=30:d=1', '-pix_fmt', 'yuv420p', '-c:v', 'libx264', '-crf', '12', source]);
  const meta: MediaMeta = { startTime: 0, duration: 1, audio: null, video: { index: 0, codec: 'h264', width: 640, height: 360, rate: conformRate(30).rate, fps: 30, matrix: 'bt709', fullRange: false, hdr: null, hasAlpha: false } };
  const proxy = path.join(dir, 'proxy.mp4');
  execFileSync('ffmpeg', proxyArgs(source, meta, proxy));
  const annexb = execFileSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-i', proxy, '-c', 'copy', '-bsf:v', 'h264_mp4toannexb', '-f', 'h264', '-'], { maxBuffer: 1 << 26 });
  extraFiles.set('/proxy.h264', annexb);
  // the export decodes the proxy here too, so both sides start from the same stream
  const frame = 7;
  const rgba = execFileSync('ffmpeg', rgbaDecodeArgs(proxy, meta, { startFrame: frame, width: 640, height: 360, frames: 1 }), { maxBuffer: 1 << 26 });
  const p = project({ clips: [clip('va', { transform: { fit: 'stretch' } })] });
  const plan = buildFramePlan(p, MEDIA, frame / 30, W, H, measure);
  const expected = new Uint8Array(W * H * 4);
  cpu.render(plan, () => ({ data: new Uint8Array(rgba), width: 640, height: 360, region: FULL, opaque: true, graded: false, id: nextPictureId() }), expected);

  const encoded = (await page.evaluate(async ([p, t, n]) => {
    const w = window as any;
    const bytes = new Uint8Array(await (await fetch('/proxy.h264')).arrayBuffer());
    // split the elementary stream into one chunk per picture
    const starts: number[] = [];
    for (let i = 0; i + 3 < bytes.length; i++) {
      if (bytes[i] === 0 && bytes[i + 1] === 0 && bytes[i + 2] === 1) {
        starts.push(i > 0 && bytes[i - 1] === 0 ? i - 1 : i);
        i += 2;
      }
    }
    const units: { data: Uint8Array; key: boolean }[] = [];
    let begin = 0, key = false;
    starts.forEach((s, i) => {
      const type = bytes[s + (bytes[s + 2] === 1 ? 3 : 4)] & 31;
      if (type === 5) key = true;
      if (type === 1 || type === 5) {
        const end = starts[i + 1] ?? bytes.length;
        units.push({ data: bytes.subarray(begin, end), key });
        begin = end;
        key = false;
      }
    });
    const frames: VideoFrame[] = [];
    const decoder = new VideoDecoder({ output: (f) => frames.push(f), error: (e) => console.error(e.message) });
    decoder.configure({ codec: 'avc1.64001f', optimizeForLatency: true });
    units.forEach((u, i) => decoder.decode(new EncodedVideoChunk({ type: u.key ? 'key' : 'delta', timestamp: i * 33333, data: u.data })));
    await decoder.flush();
    const picture = frames[n as number];
    const plan = w.plan(p, t, 640, 360);
    w.compositor.render(plan, { get: () => ({ source: picture, width: picture.displayWidth, height: picture.displayHeight, stamp: 'frame' + n }) });
    const out = w.read(640, 360);
    frames.forEach((f) => f.close());
    return out;
  }, [p, frame / 30, frame] as const)) as string;
  const actual = new Uint8Array(Buffer.from(encoded, 'base64'));
  const d = compare(expected, actual);
  if (d.mean >= 2) writeDiff('video-webcodecs', expected, actual, W, H);
  assert.ok(d.mean < 2 && d.over40 < 0.01, `WebCodecs vs ffmpeg decode: ${JSON.stringify(d)}`);
});

test('the preview recovers from a lost graphics context', async () => {
  const c = cases.find((x) => x.name === 'everything')!;
  const before = await glRender(c);
  await page.evaluate(async () => {
    const canvas = document.getElementById('c') as HTMLCanvasElement;
    const ext = canvas.getContext('webgl2')!.getExtension('WEBGL_lose_context')!;
    const lost = new Promise((r) => canvas.addEventListener('webglcontextlost', r, { once: true }));
    ext.loseContext();
    await lost;
    (window as any).ext = ext;
  });
  // drawing while lost does nothing and must not throw
  await page.evaluate((x) => {
    const w = window as any;
    w.compositor.render(w.plan(x.project, x.time, 640, 360), w.sources);
  }, { project: c.project, time: c.time });
  await page.evaluate(async () => {
    const canvas = document.getElementById('c') as HTMLCanvasElement;
    const restored = new Promise((r) => canvas.addEventListener('webglcontextrestored', r, { once: true }));
    (window as any).ext.restoreContext();
    await restored;
  });
  const after = await glRender(c);
  assert.ok(compare(before, after).mean < 0.01, 'same picture after the context came back');
});

test('the preview keeps 60 fps with several layers at 1080p', async () => {
  const p = project({
    width: 1920, height: 1080,
    clips: [clip('tall', { backdrop: { type: 'blur' }, look: { id: 'cinematic', strength: 1 }, effects: { sharpen: 0.3, vignette: 0.4, grain: 0.2 } })],
    overlays: [overlay('gs', { transform: { scale: 0.4, x: 0.8, y: 0.7 }, chroma: { color: '#14c828', similarity: 0.35, smoothness: 0.3, spill: 0.6 }, shadow: { blur: 0.02, dx: 0.01, dy: 0.01, color: '#000000', opacity: 0.6 } }),
      overlay('vb', { transform: { scale: 0.3, x: 0.2, y: 0.25 }, blend: 'screen', mask: { type: 'rounded', radius: 0.1 } }, 2)],
    titles: [title({ y: 0.85, size: 0.08 })],
  });
  const result = (await page.evaluate((p) => {
    const w = window as any;
    const canvas = document.getElementById('c') as HTMLCanvasElement;
    const gl = canvas.getContext('webgl2')!;
    const info = gl.getExtension('WEBGL_debug_renderer_info');
    const sources = { get: (l: any) => ({ ...w.sources.get(l), stamp: l.mediaId + frame }) };
    let frame = 0;
    const pixel = new Uint8Array(4);
    const run = (count: number) => {
      const t0 = performance.now();
      for (let i = 0; i < count; i++) {
        frame++;
        // a new stamp every frame: all sources are uploaded again, like playing video
        w.compositor.render(w.plan(p, 0.5 + (frame % 60) / 30, 1920, 1080), sources);
      }
      gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
      return (performance.now() - t0) / count;
    };
    run(10);
    return { ms: run(90), renderer: info ? gl.getParameter(info.UNMASKED_RENDERER_WEBGL) : 'unknown' };
  }, p)) as { ms: number; renderer: string };
  console.log(`preview compositor: ${result.ms.toFixed(2)} ms per 1080p frame on ${result.renderer}`);
  if (!/swiftshader|llvmpipe|software/i.test(result.renderer)) assert.ok(result.ms < 16.7, `${result.ms} ms per frame`);
});
