/**
 * Files made from an upload: preview video, thumbnails, sound and waveform.
 * Everything is written to a temporary name first, so a crash never leaves half a file.
 */
import { existsSync, createReadStream, readFileSync } from 'node:fs';
import { rename, writeFile, rm, stat } from 'node:fs/promises';
import { randomBytes } from 'node:crypto';
import { join } from 'node:path';
import { MEDIA_DIR } from './config.ts';
import { ffmpeg } from './ffmpeg.ts';
import type { MediaRecord } from './db.ts';

export const mediaDir = (id: string) => join(MEDIA_DIR, id);
export const originalPath = (m: MediaRecord) => join(mediaDir(m.id), `original${m.info.ext}`);
const PCM_BYTES = 48000 * 4;

const tmpName = (path: string) => `${path}.${randomBytes(4).toString('hex')}.tmp`;

const inflight = new Map<string, Promise<string>>();
/** Builds `path` once, even if several callers ask at the same time. */
function make(path: string, build: (tmp: string) => Promise<void>): Promise<string> {
  if (existsSync(path)) return Promise.resolve(path);
  let p = inflight.get(path);
  if (!p) {
    p = (async () => {
      const tmp = tmpName(path);
      try {
        await build(tmp);
        await rename(tmp, path);
      } finally {
        await rm(tmp, { force: true });
      }
      return path;
    })().finally(() => inflight.delete(path));
    inflight.set(path, p);
  }
  return p;
}

/** A lookup table that maps HDR (HLG or PQ, BT.2020) to normal BT.709 video. */
function hdrLut(kind: 'pq' | 'hlg'): Promise<string> {
  const path = join(MEDIA_DIR, `tonemap-${kind}.cube`);
  return make(path, async (tmp) => {
    const N = 33;
    const lines = [`LUT_3D_SIZE ${N}`];
    const toLinear = (v: number) => {
      if (kind === 'hlg') {
        const a = 0.17883277, b = 0.28466892, c = 0.55991073;
        const s = v <= 0.5 ? (v * v) / 3 : (Math.exp((v - c) / a) + b) / 12;
        return 1000 * Math.pow(s, 1.2); // nits on a 1000 nit display
      }
      const m1 = 0.1593017578125, m2 = 78.84375, c1 = 0.8359375, c2 = 18.8515625, c3 = 18.6875;
      const p = Math.pow(v, 1 / m2);
      return 10000 * Math.pow(Math.max(p - c1, 0) / (c2 - c3 * p), 1 / m1);
    };
    for (let b = 0; b < N; b++) {
      for (let g = 0; g < N; g++) {
        for (let r = 0; r < N; r++) {
          const lr = toLinear(r / (N - 1)) / 203, lg = toLinear(g / (N - 1)) / 203, lb = toLinear(b / (N - 1)) / 203;
          let R = 1.6605 * lr - 0.5876 * lg - 0.0728 * lb;
          let G = -0.1246 * lr + 1.1329 * lg - 0.0083 * lb;
          let B = -0.0182 * lr - 0.1006 * lg + 1.1187 * lb;
          const max = Math.max(R, G, B, 1e-6);
          // soft shoulder for highlights
          const knee = 0.75;
          const mapped = max <= knee ? max : knee + (1 - knee) * (1 - Math.exp(-(max - knee) / (1 - knee)));
          const k = mapped / max;
          const enc = (x: number) => Math.pow(Math.min(1, Math.max(0, x * k)), 1 / 2.4).toFixed(5);
          lines.push(`${enc(R)} ${enc(G)} ${enc(B)}`);
        }
      }
    }
    await writeFile(tmp, lines.join('\n') + '\n');
  });
}

/**
 * The filters that turn an original into frames on its frame grid. Preview and
 * export use the same chain, so frame number N is the same picture in both.
 */
export async function videoFilter(m: MediaRecord, w: number, h: number): Promise<string> {
  const f = [`fps=${m.fps}:start_time=0`];
  if (m.info.hdr) {
    const lut = await hdrLut(m.info.hdr);
    f.push(`scale=${w}:${h}:in_color_matrix=bt2020`, 'format=gbrp10le', `lut3d=file='${lut.replace(/([\\':])/g, '\\$1')}'`);
  } else f.push(`scale=${w}:${h}:out_color_matrix=bt709:out_range=tv`);
  f.push('setsar=1');
  return f.join(',');
}

export function proxySize(w: number, h: number): [number, number] {
  const k = Math.min(1, 1280 / Math.max(w, h));
  return [Math.max(2, Math.round((w * k) / 2) * 2), Math.max(2, Math.round((h * k) / 2) * 2)];
}

function progressParser(duration: number, on: (p: number) => void) {
  return (chunk: string) => {
    const m = [...chunk.matchAll(/out_time_us=(\d+)/g)].pop();
    if (m) on(Math.min(1, Number(m[1]) / 1e6 / duration));
  };
}

/** Byte offsets of the frames in an Annex B stream written with access unit delimiters. */
function indexH264(buf: Buffer) {
  const offsets: number[] = [];
  const keys: number[] = [];
  let codec = 'avc1.64001f';
  let i = buf.indexOf('000001', 0, 'hex');
  while (i >= 0 && i + 3 < buf.length) {
    const type = buf[i + 3] & 0x1f;
    const begin = i > 0 && buf[i - 1] === 0 ? i - 1 : i;
    if (type === 9) offsets.push(begin);
    else if (type === 5) { if (keys[keys.length - 1] !== offsets.length - 1) keys.push(offsets.length - 1); }
    else if (type === 7) codec = 'avc1.' + [buf[i + 4], buf[i + 5], buf[i + 6]].map((b) => b.toString(16).padStart(2, '0')).join('');
    i = buf.indexOf('000001', i + 3, 'hex');
  }
  offsets.push(buf.length);
  return { offsets, keys, codec };
}

export function makeProxy(m: MediaRecord, onProgress: (p: number) => void = () => {}): Promise<string> {
  const path = join(mediaDir(m.id), 'proxy.h264');
  return make(path, async (tmp) => {
    const [w, h] = proxySize(m.width!, m.height!);
    await ffmpeg([
      '-i', originalPath(m), '-map', '0:V:0', '-an', '-sn',
      '-vf', `${await videoFilter(m, w, h)},format=yuv420p`,
      '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '22', '-g', '12', '-bf', '0',
      '-x264-params', 'aud=1:repeat-headers=1:scenecut=0',
      '-color_primaries', 'bt709', '-color_trc', 'bt709', '-colorspace', 'bt709', '-color_range', 'tv',
      '-progress', 'pipe:1', '-f', 'h264', tmp,
    ], progressParser(m.duration!, onProgress));
    const idx = indexH264(readFileSync(tmp));
    if (idx.offsets.length < 2) throw new Error('The video has no readable frames.');
    const indexTmp = tmpName(path);
    await writeFile(indexTmp, JSON.stringify({ width: w, height: h, fps: m.fps, ...idx }));
    await rename(indexTmp, join(mediaDir(m.id), 'proxy.json'));
  });
}

export async function makeThumbs(m: MediaRecord): Promise<void> {
  const dir = mediaDir(m.id);
  const tw = 160;
  const th = Math.max(2, Math.min(320, Math.round((tw * m.height!) / m.width! / 2) * 2));
  let interval = 1, count = 1;
  if (m.type === 'video') {
    interval = Math.max(0.5, m.duration! / 160);
    count = Math.max(1, Math.ceil(m.duration! / interval));
  }
  const cols = 10, rows = Math.ceil(count / cols);
  await make(join(dir, 'thumbs.jpg'), async (tmp) => {
    const input = m.type === 'video'
      ? ['-f', 'h264', '-framerate', String(m.fps), '-i', join(dir, 'proxy.h264')]
      : ['-i', join(dir, 'image.png')];
    const select = m.type === 'video' ? `fps=${(1 / interval).toFixed(8)}:round=up:start_time=0,` : '';
    await ffmpeg([...input, '-vf', `${select}scale=${tw}:${th},tile=${cols}x${rows}`, '-frames:v', '1', '-q:v', '4', '-f', 'mjpeg', tmp]);
    await writeFile(join(dir, 'thumbs.json'), JSON.stringify({ tw, th, cols, rows, count, interval }));
  });
}

export function makeImage(m: MediaRecord, orientation: number): Promise<string> {
  return make(join(mediaDir(m.id), 'image.png'), async (tmp) => {
    const k = Math.min(1, 4096 / Math.max(m.width!, m.height!));
    const w = Math.max(1, Math.round(m.width! * k)), h = Math.max(1, Math.round(m.height! * k));
    const turn: Record<number, string> = { 2: 'hflip,', 3: 'hflip,vflip,', 4: 'vflip,', 5: 'transpose=0,', 6: 'transpose=1,', 7: 'transpose=3,', 8: 'transpose=2,' };
    const png = ['-frames:v', '1', '-c:v', 'png', '-f', 'image2', '-update', '1'];
    if (m.info.grid) {
      const whole = `${tmp}.whole.tmp`;
      try {
        await ffmpeg(['-i', originalPath(m), ...png, whole]);
        await ffmpeg(['-f', 'png_pipe', '-i', whole, '-vf', `scale=${w}:${h},format=rgba`, ...png, tmp]);
      } finally {
        await rm(whole, { force: true });
      }
      return;
    }
    await ffmpeg(['-noautorotate', '-i', originalPath(m), '-vf', `${turn[orientation] ?? autoTurn(m)}scale=${w}:${h},format=rgba`, ...png, tmp]);
  });
}
/** Rotation recorded in the container (HEIC and similar). */
function autoTurn(m: MediaRecord): string {
  return m.info.rotation === 90 ? 'transpose=2,' : m.info.rotation === 270 ? 'transpose=1,' : m.info.rotation === 180 ? 'hflip,vflip,' : '';
}

export function makePcm(m: MediaRecord): Promise<string> {
  return make(join(mediaDir(m.id), 'audio.pcm'), async (tmp) => {
    const layout = m.info.channels === 1 ? 'pan=stereo|c0=c0|c1=c0,' : '';
    await ffmpeg(['-i', originalPath(m), '-map', '0:a:0', '-vn', '-sn',
      '-af', `${layout}aresample=48000:async=1:first_pts=0,aformat=sample_fmts=s16:channel_layouts=stereo`,
      '-f', 's16le', tmp]);
  });
}

export const VARIANT_RE = /^s(\d+(?:\.\d+)?)-d([01])-e([01])$/;

/** The sound after speed change (pitch kept), noise removal and voice enhancement. */
export async function makeVariant(m: MediaRecord, variant: string): Promise<string> {
  const base = await makePcm(m);
  const match = VARIANT_RE.exec(variant);
  if (!match) throw new Error('Unknown sound version.');
  let speed = Number(match[1]);
  const denoise = match[2] === '1', enhance = match[3] === '1';
  if (speed === 1 && !denoise && !enhance) return base;
  if (!(speed >= 0.05 && speed <= 20)) throw new Error('Unsupported speed.');
  return make(join(mediaDir(m.id), `audio-${variant}.pcm`), async (tmp) => {
    const filters: string[] = [];
    if (denoise) filters.push('highpass=f=70', 'afftdn=nr=20:nf=-35:tn=1');
    if (enhance) filters.push('highpass=f=90', 'equalizer=f=250:t=q:w=1:g=-2', 'equalizer=f=3200:t=q:w=1:g=3.5',
      'acompressor=threshold=0.09:ratio=3.5:attack=8:release=180:makeup=2.5', 'alimiter=limit=0.93:level=false');
    while (speed > 2) { filters.push('atempo=2'); speed /= 2; }
    while (speed < 0.5) { filters.push('atempo=0.5'); speed /= 0.5; }
    if (speed !== 1) filters.push(`atempo=${speed}`);
    await ffmpeg(['-f', 's16le', '-ar', '48000', '-ac', '2', '-i', base, '-af', filters.join(',') || 'anull', '-ar', '48000', '-ac', '2', '-f', 's16le', tmp]);
  });
}

/** Loudest sample of every 10 ms, one byte each. */
export async function makePeaks(m: MediaRecord, variant: string): Promise<string> {
  const pcm = await makeVariant(m, variant);
  return make(pcm.replace(/\.pcm$/, '.peaks'), async (tmp) => {
    const size = (await stat(pcm)).size;
    const out = new Uint8Array(Math.ceil(size / (PCM_BYTES / 100)));
    let n = 0, count = 0, max = 0;
    for await (const chunk of createReadStream(pcm, { highWaterMark: 1 << 18 })) {
      const s = new Int16Array(chunk.buffer, chunk.byteOffset, chunk.length >> 1);
      for (let i = 0; i < s.length; i++) {
        const v = s[i] < 0 ? -s[i] : s[i];
        if (v > max) max = v;
        if (++count === 960) { out[n++] = Math.min(255, max >> 7); count = 0; max = 0; }
      }
    }
    if (count) out[n++] = Math.min(255, max >> 7);
    await writeFile(tmp, out.subarray(0, n));
  });
}
