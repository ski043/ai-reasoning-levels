import { randomUUID } from 'node:crypto';
import { createWriteStream, existsSync, openSync, fsyncSync, closeSync } from 'node:fs';
import { mkdir, open, readdir, rename, rm, stat, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { Transform, type Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { DATA, media, mediaDir, type MediaRow } from './db.ts';
import { ffmpeg, FORMATS, inputArgs, normalizeFilters, run, type MediaMeta } from './ff.ts';

export class BadRequest extends Error {}
export const MAX_UPLOAD = 2 * 1024 ** 3;
const SR = 48000;

export function fsyncPath(p: string) { const fd = openSync(p, 'r'); try { fsyncSync(fd); } catch { /* not supported for this path */ } finally { closeSync(fd); } }

/** Stream an upload to disk, look inside it, and only then add it to the library. */
export async function ingestStream(body: Readable, name: string, extra: Partial<MediaMeta> = {}): Promise<MediaRow> {
  const id = randomUUID(), dir = join(DATA, 'tmp', id);
  await mkdir(dir, { recursive: true });
  try {
    let size = 0;
    const limit = new Transform({ transform(chunk, _e, cb) { size += chunk.length; if (size > MAX_UPLOAD) cb(new BadRequest('The file is larger than 2 GB.')); else cb(null, chunk); } });
    await pipeline(body, limit, createWriteStream(join(dir, 'original'), { highWaterMark: 1 << 20 }));
    if (!size) throw new BadRequest('The file is empty.');
    return await register(id, dir, name, size, extra);
  } catch (e) { await rm(dir, { recursive: true, force: true }); throw e; }
}
/** Same, for a file the server made itself. It is moved, not copied. */
export async function ingestFile(path: string, name: string, extra: Partial<MediaMeta> = {}): Promise<MediaRow> {
  const id = randomUUID(), dir = join(DATA, 'tmp', id);
  await mkdir(dir, { recursive: true });
  try { await rename(path, join(dir, 'original')); return await register(id, dir, name, (await stat(join(dir, 'original'))).size, extra); }
  catch (e) { await rm(dir, { recursive: true, force: true }); throw e; }
}
async function register(id: string, dir: string, name: string, size: number, extra: Partial<MediaMeta>): Promise<MediaRow> {
  const info = await inspect(dir, name);
  Object.assign(info.meta, extra, { size });
  // On disk first, then in the database: a crash can leave a stray folder, never a missing file.
  fsyncPath(join(dir, 'original'));
  if (existsSync(join(dir, 'image.png'))) fsyncPath(join(dir, 'image.png'));
  fsyncPath(dir);
  await rename(dir, mediaDir(id)); fsyncPath(join(DATA, 'media'));
  media.insert({ id, name, ...info });
  enqueue(id);
  return media.getAny(id)!;
}

const ratio = (s?: string) => { const [a, b] = String(s || '').split(/[/:]/).map(Number); return a > 0 && b > 0 ? a / b : 0; };
const UNUSABLE = 'This file is not a video, sound, or image that can be used. It may be damaged, or of an unknown kind.';
const MIME: Record<string, string> = { mov: 'video/mp4', matroska: 'video/webm', avi: 'video/x-msvideo', mp3: 'audio/mpeg', wav: 'audio/wav', flac: 'audio/flac', ogg: 'audio/ogg', aac: 'audio/aac', mpegts: 'video/mp2t', gif: 'image/gif', png_pipe: 'image/png', apng: 'image/png', jpeg_pipe: 'image/jpeg', webp_pipe: 'image/webp', bmp_pipe: 'image/bmp', tiff_pipe: 'image/tiff', aiff: 'audio/aiff' };

async function inspect(dir: string, name: string): Promise<Omit<MediaRow, 'id' | 'name' | 'createdAt' | 'deleted'>> {
  const path = join(dir, 'original');
  const fh = await open(path), head = Buffer.alloc(64); await fh.read(head, 0, 64, 0); await fh.close();
  const brand = head.toString('latin1', 4, 8) === 'ftyp' ? head.toString('latin1', 8, 40) : '';
  if (/^(heic|heix|heim|heis|mif1|msf1|avif|avis)/.test(brand) && !/^(isom|mp4|qt)/.test(brand)) return heif(dir, brand);

  const pr = await run('ffprobe', ['-v', 'error', '-show_format', '-show_streams', '-of', 'json', ...inputArgs(path)], { timeout: 60000 });
  let j: any; try { j = JSON.parse(pr.out.toString()); } catch { j = {}; }
  if (!j.format || !j.streams?.length) throw new BadRequest(UNUSABLE);
  const fmt: string = j.format.format_name, key = fmt.split(',')[0];
  const vids = j.streams.filter((s: any) => s.codec_type === 'video' && !s.disposition?.attached_pic && s.codec_name && s.codec_name !== 'unknown');
  const v = vids.find((s: any) => s.disposition?.default) || vids[0];
  const auds = j.streams.filter((s: any) => s.codec_type === 'audio' && Number(s.sample_rate) > 0 && s.codec_name && s.codec_name !== 'unknown');
  const a = auds.find((s: any) => s.disposition?.default) || auds[0];

  let isImage = /_pipe$/.test(fmt) || fmt === 'apng' || fmt === 'webp' || fmt === 'webp_anim';
  if (key === 'gif' && v) {
    const c = await run('ffprobe', ['-v', 'error', '-count_packets', '-select_streams', 'v:0', '-show_entries', 'stream=nb_read_packets', '-of', 'csv=p=0', ...inputArgs(path)], { timeout: 60000 });
    if (parseInt(c.out.toString()) <= 1) isImage = true;
  }
  if (isImage) return image(dir, path, MIME[key] || 'application/octet-stream');

  // Decode a little of every stream we want to use: headers alone prove nothing.
  const [frame, sound] = await Promise.all([
    v ? run('ffprobe', ['-v', 'error', '-select_streams', String(v.index), '-read_intervals', '%+#40', '-show_frames', '-of', 'json', ...inputArgs(path)], { timeout: 90000 }) : null,
    a ? ffmpeg(['-t', '20', ...inputArgs(path), '-map', `0:${a.index}`, '-t', '2', '-ac', '1', '-ar', '8000', '-f', 's16le', '-'], { timeout: 60000 }) : null,
  ]);
  let f: any; try { f = frame && JSON.parse(frame.out.toString()).frames?.find((x: any) => x.width > 0 && x.height > 0); } catch { /* no frame */ }
  const hasAudio = !!sound && sound.out.length > 0, hasVideo = !!f;
  if (!hasAudio && !hasVideo) throw new BadRequest(UNUSABLE);

  let duration = Number(j.format.duration) || 0;
  const meta: MediaMeta = { mime: MIME[key] || (hasVideo ? 'video/mp4' : 'audio/mpeg'), codec: (hasVideo ? v : a).codec_name };
  if (!hasVideo && /^video\//.test(meta.mime!)) meta.mime = meta.mime!.replace('video', 'audio');
  if (/quicktime|qt /.test(brand) && hasVideo) meta.mime = 'video/quicktime';
  if (hasAudio) meta.aIndex = a.index;
  if (!duration || (Number(j.format.start_time) > 0 && key === 'matroska' && !j.format.duration)) duration = await scanDuration(path);
  if (!(duration > 0)) duration = hasVideo ? 1 / (ratio(v.avg_frame_rate) || 25) : 0;
  if (!hasVideo) {
    // Sound is quick to decode completely, which also gives its true length.
    const n = await makePcm({ path, dir, aIndex: a.index });
    const exact = n / SR;
    if (!n) throw new BadRequest(UNUSABLE);
    if (Math.abs(exact - duration) > 0.08) duration = exact;
    return { type: 'audio', duration: round(duration), width: null, height: null, hasAudio: true, meta };
  }
  const rot = [...(v.side_data_list || []), ...(f.side_data_list || [])].map((s: any) => Number(s.rotation)).find((r) => Number.isFinite(r)) || 0;
  const sar = ratio(f.sample_aspect_ratio) || ratio(v.sample_aspect_ratio) || 1;
  let w = f.width, h = f.height;
  if (sar > 1.001) w = Math.round(w * sar); else if (sar < 0.999) h = Math.round(h / sar);
  if (Math.abs(Math.round(rot / 90)) % 2 === 1) [w, h] = [h, w];
  const trc = f.color_transfer || v.color_transfer, pri = f.color_primaries || v.color_primaries, mat = f.color_space || v.color_space;
  meta.vIndex = v.index; meta.fps = ratio(v.avg_frame_rate) || ratio(v.r_frame_rate) || 30;
  meta.hdr = trc === 'smpte2084' || trc === 'arib-std-b67'; meta.wide = !meta.hdr && pri === 'bt2020';
  meta.matrix = !mat || mat === 'unknown' || mat === 'reserved' ? (f.height >= 720 ? 'bt709' : 'bt601') : null;
  if (/^(rgb|bgr|gbr|argb|abgr|pal8|gray)/.test(f.pix_fmt || '')) meta.matrix = null;
  meta.interlaced = f.interlaced_frame === 1;
  meta.vDuration = Number(v.duration) || duration;
  return { type: 'video', duration: round(duration), width: w, height: h, hasAudio, meta };
}
const round = (d: number) => Math.round(d * 1e6) / 1e6;

async function scanDuration(path: string): Promise<number> {
  const r = await run('ffprobe', ['-v', 'error', '-show_entries', 'packet=pts_time,duration_time', '-of', 'csv=p=0', ...inputArgs(path)], { timeout: 600000, maxOut: 400e6 });
  let lo = Infinity, hi = 0;
  for (const l of r.out.toString().split('\n')) { const [p, d] = l.split(',').map(Number); if (Number.isFinite(p) && l) { lo = Math.min(lo, p); hi = Math.max(hi, p + (d || 0)); } }
  return hi > 0 ? hi - Math.max(0, Math.min(lo, hi)) * (lo > 1 ? 1 : 0) : 0;
}

async function image(dir: string, path: string, mime: string) {
  const png = join(dir, 'image.png');
  const r = await ffmpeg([...inputArgs(path), '-frames:v', '1', '-vf', `scale='min(iw,16384)':-1,format=rgba`, '-c:v', 'png', '-compression_level', '1', '-f', 'image2', '-update', '1', png], { timeout: 90000 });
  return imageDone(dir, r.code === 0, mime);
}
async function heif(dir: string, brand: string) {
  const png = join(dir, 'image.png'), src = join(dir, 'original'), named = join(dir, brand.startsWith('avi') ? 'in.avif' : 'in.heic');
  // Tiled iPhone pictures need the system decoder; ffmpeg handles the simple ones.
  await rename(src, named);
  let ok = (await run('sips', ['-s', 'format', 'png', named, '--out', png], { timeout: 60000 })).code === 0 && existsSync(png);
  if (!ok) ok = (await ffmpeg([...inputArgs(named), '-frames:v', '1', '-update', '1', png], { timeout: 60000 })).code === 0;
  await rename(named, src);
  return imageDone(dir, ok, brand.startsWith('avi') ? 'image/avif' : 'image/heic');
}
async function imageDone(dir: string, ok: boolean, mime: string) {
  const png = join(dir, 'image.png');
  if (!ok || !existsSync(png)) throw new BadRequest(UNUSABLE);
  const fh = await open(png), b = Buffer.alloc(24); await fh.read(b, 0, 24, 0); await fh.close();
  const width = b.readUInt32BE(16), height = b.readUInt32BE(20);
  if (!width || !height) throw new BadRequest(UNUSABLE);
  return { type: 'image' as const, duration: null, width, height, hasAudio: false, meta: { mime, still: true } as MediaMeta };
}

// ---------------------------------------------------------------------------
// Working files. All of them can be rebuilt from the original at any time.

async function atomically(dir: string, name: string, make: (tmp: string) => Promise<{ code: number; err: string }>) {
  const tmp = join(dir, `.${randomUUID().slice(0, 8)}.${name}`);
  try {
    const r = await make(tmp);
    if (r.code !== 0 || !existsSync(tmp)) throw new Error(r.err.trim().split('\n').pop() || 'ffmpeg failed');
    await rename(tmp, join(dir, name));
  } finally { await rm(tmp, { force: true }); }
}
async function makePcm(m: { path: string; dir: string; aIndex: number }): Promise<number> {
  await atomically(m.dir, 'pcm.s16', async (tmp) => {
    const r = await ffmpeg([...inputArgs(m.path), '-map', `0:${m.aIndex}`, '-af', `aresample=${SR}:async=1000:first_pts=0,aformat=sample_fmts=s16:channel_layouts=stereo`, '-f', 's16le', tmp]);
    return existsSync(tmp) && (await stat(tmp)).size > 0 ? { code: 0, err: '' } : r; // a damaged tail still leaves the good part
  });
  return Math.floor((await stat(join(m.dir, 'pcm.s16'))).size / 4);
}

const running = new Map<string, Promise<void>>();
function once(key: string, f: () => Promise<void>) {
  let p = running.get(key);
  if (!p) { p = f().finally(() => running.delete(key)); running.set(key, p); }
  return p;
}
/** Make sure the sound of a file is ready as PCM, and return its path. */
export async function ensurePcm(id: string, denoise = false): Promise<string> {
  const dir = mediaDir(id), raw = join(dir, 'pcm.s16'), m = media.getAny(id);
  if (!m || !m.hasAudio) throw new Error('This file has no sound.');
  if (!existsSync(raw)) await once('pcm' + id, async () => { await makePcm({ path: join(dir, 'original'), dir, aIndex: m.meta.aIndex! }); });
  if (!denoise) return raw;
  const dn = join(dir, 'pcm-dn.s16');
  if (!existsSync(dn)) await once('dn' + id, () => atomically(dir, 'pcm-dn.s16', (tmp) =>
    ffmpeg(['-f', 's16le', '-ar', String(SR), '-ch_layout', 'stereo', '-i', raw, '-af', 'highpass=f=70,afftdn=nr=18:nf=-38:tn=1', '-f', 's16le', tmp])));
  return dn;
}

async function makePeaks(m: MediaRow) {
  const pcm = await ensurePcm(m.id), fh = await open(pcm);
  const PER = SR / 100, size = (await fh.stat()).size, total = Math.ceil(size / 4 / PER), peaks = Buffer.alloc(total), buf = Buffer.alloc(PER * 4 * 200);
  let at = 0; const blocks: number[] = [];
  try {
    for (;;) {
      const { bytesRead } = await fh.read(buf, 0, buf.length, at * PER * 4); if (!bytesRead) break;
      const s = new Int16Array(buf.buffer, buf.byteOffset, bytesRead >> 1);
      for (let i = 0; i < s.length; i += PER * 2) {
        let pk = 0; const e = Math.min(s.length, i + PER * 2);
        for (let k = i; k < e; k++) { const x = s[k] < 0 ? -s[k] : s[k]; if (x > pk) pk = x; }
        if (at < total) peaks[at++] = Math.min(255, Math.round(Math.sqrt(pk / 32768) * 255)); // square root keeps quiet detail
      }
      for (let i = 0; i + 38400 <= s.length; i += 38400) { let sum = 0; for (let k = i; k < i + 38400; k++) sum += s[k] * s[k]; blocks.push(sum / 19200 / 32768 / 32768); }
    }
  } finally { await fh.close(); }
  await atomically(mediaDir(m.id), 'peaks.bin', async (tmp) => { await writeFile(tmp, peaks); return { code: 0, err: '' }; });
  const mean = (l: number[]) => l.reduce((a, b) => a + b, 0) / (l.length || 1), g1 = blocks.filter((x) => x > 1e-7), g2 = g1.filter((x) => x > mean(g1) / 10);
  media.setMeta(m.id, (x) => { x.loudness = g2.length ? Math.round((-0.691 + 10 * Math.log10(mean(g2))) * 10) / 10 : -70; x.samples = Math.floor(size / 4); });
}
async function makeThumbs(m: MediaRow) {
  const dir = mediaDir(m.id), src = join(dir, m.type === 'image' ? 'image.png' : 'original');
  const th = 90, tw = Math.max(24, Math.min(240, Math.round((th * m.width!) / m.height! / 2) * 2));
  if (m.type === 'image') {
    await atomically(dir, 'thumbs.jpg', (tmp) => ffmpeg(['-i', src, '-vf', `scale=${tw * 2}:${th * 2},format=rgba,premultiply=inplace=1,format=yuvj420p`, '-frames:v', '1', '-q:v', '4', '-f', 'mjpeg', tmp]));
    media.setMeta(m.id, (x) => { x.thumbs = { interval: 1, count: 1, cols: 1, tw, th }; }); return;
  }
  const dur = Math.min(m.duration!, m.meta.vDuration || Infinity), interval = Math.max(0.5, dur / 300), count = Math.max(1, Math.ceil(dur / interval)), cols = Math.min(10, count);
  const args = (skip: boolean) => [...(skip ? ['-skip_frame', 'nokey'] : []), ...inputArgs(src), '-map', `0:${m.meta.vIndex}`, '-vf',
    [`fps=1/${interval}:start_time=0:round=up`, ...normalizeFilters(m.meta, tw, th, false), `tile=${cols}x${Math.ceil(count / cols)}`].join(','), '-frames:v', '1', '-q:v', '5', '-f', 'mjpeg'];
  try { await atomically(dir, 'thumbs.jpg', (tmp) => ffmpeg([...args(dur > 40), tmp])); }
  catch { await atomically(dir, 'thumbs.jpg', (tmp) => ffmpeg([...args(false), tmp])); }
  media.setMeta(m.id, (x) => { x.thumbs = { interval, count, cols, tw, th }; });
}
/** A light copy with a keyframe every few frames, so the browser can jump anywhere at once. */
async function makeProxy(m: MediaRow) {
  const dir = mediaDir(m.id), s = Math.min(1, 720 / Math.min(m.width!, m.height!), 1600 / Math.max(m.width!, m.height!));
  const w = Math.max(2, Math.round((m.width! * s) / 2) * 2), h = Math.max(2, Math.round((m.height! * s) / 2) * 2), fps = m.meta.fps || 30;
  const vf = [m.meta.interlaced ? 'bwdif=mode=send_frame' : '', 'settb=1/90000', `setpts='if(eq(N,0),0,PTS)'`, fps > 61 ? 'fps=60' : '', ...normalizeFilters(m.meta, w, h, false)].filter(Boolean).join(',');
  await atomically(dir, 'proxy.mp4', (tmp) => ffmpeg([...inputArgs(join(dir, 'original')), '-map', `0:${m.meta.vIndex}`, '-an', '-sn', '-dn', '-vf', vf, '-fps_mode', 'vfr', '-enc_time_base', '1/90000',
    '-c:v', 'libx264', '-preset', 'veryfast', '-tune', 'fastdecode', '-crf', '21', '-bf', '0', '-g', String(Math.max(6, Math.round(Math.min(60, fps) / 3))), '-pix_fmt', 'yuv420p',
    '-color_primaries', 'bt709', '-color_trc', 'bt709', '-colorspace', 'bt709', '-color_range', 'tv', '-threads', '6', '-movflags', '+faststart', '-video_track_timescale', '90000', '-f', 'mp4', tmp]));
}

type Step = 'peaks' | 'thumbs' | 'proxy';
const FILE: Record<Step, string> = { peaks: 'peaks.bin', thumbs: 'thumbs.jpg', proxy: 'proxy.mp4' };
const quick: { id: string; step: Step }[] = [], slow: { id: string; step: Step }[] = [];
let quickBusy = 0, slowBusy = 0;
export function enqueue(id: string) {
  const m = media.getAny(id); if (!m || m.deleted) return;
  const need = (s: Step) => !existsSync(join(mediaDir(id), FILE[s])) && !(m.meta.failed && m.meta.failed[s]);
  if (m.hasAudio && need('peaks')) quick.push({ id, step: 'peaks' });
  if (m.type !== 'audio' && need('thumbs')) quick.push({ id, step: 'thumbs' });
  if (m.type === 'video' && need('proxy')) slow.push({ id, step: 'proxy' });
  pump();
}
function pump() {
  const go = (j: { id: string; step: Step }, done: () => void) => {
    const m = media.getAny(j.id);
    const w = !m || m.deleted ? Promise.resolve() : j.step === 'peaks' ? makePeaks(m) : j.step === 'thumbs' ? makeThumbs(m) : makeProxy(m);
    w.catch((e) => { if (!stopping) { console.error(`media ${j.id} ${j.step}: ${e.message}`); media.setMeta(j.id, (x) => { (x.failed ||= {})[j.step] = String(e.message).slice(0, 300); }); } }).finally(() => { done(); pump(); });
  };
  while (quickBusy < 3 && quick.length) { quickBusy++; go(quick.shift()!, () => quickBusy--); }
  while (slowBusy < 2 && slow.length) { slowBusy++; go(slow.shift()!, () => slowBusy--); }
}
let stopping = false;
export const stopMedia = () => { stopping = true; quick.length = slow.length = 0; };

export const libraryInfo = (m: MediaRow) => {
  const has = (f: string) => existsSync(join(mediaDir(m.id), f));
  return { size: m.meta.size, fps: m.meta.fps, codec: m.meta.codec, hdr: m.meta.hdr, loudness: m.meta.loudness, samples: m.meta.samples, thumbs: has('thumbs.jpg') ? m.meta.thumbs : undefined,
    peaks: has('peaks.bin') && m.meta.samples !== undefined, proxy: has('proxy.mp4'), failed: m.meta.failed, sound: m.meta.sound, createdAt: m.createdAt };
};

/** Remove files of deleted media once no unfinished export needs them. */
export async function collectGarbage() {
  for (const id of media.collectable()) { await rm(mediaDir(id), { recursive: true, force: true }); media.purge(id); }
}
export async function startMedia() {
  await rm(join(DATA, 'tmp'), { recursive: true, force: true }); await mkdir(join(DATA, 'tmp'), { recursive: true });
  const known = new Set(media.allIds());
  for (const d of await readdir(join(DATA, 'media'))) if (!known.has(d)) await rm(join(DATA, 'media', d), { recursive: true, force: true }); // stray folder of an upload that was never confirmed
  await collectGarbage();
  for (const m of media.list()) enqueue(m.id);
}

/** Freeze frame: one full-size picture as a new image. */
export async function grabFrame(m: MediaRow, t: number): Promise<MediaRow> {
  const out = join(DATA, 'tmp', randomUUID() + '.png'), s = Math.max(0, t - 1), src = join(mediaDir(m.id), 'original');
  const vf = [m.meta.interlaced ? 'bwdif=mode=send_frame' : '', 'settb=AVTB', `setpts=PTS-${Math.round((t - s) * 1e6) + 2000}`, 'fps=10:start_time=0:round=up', ...normalizeFilters(m.meta, m.width!, m.height!, true)].filter(Boolean).join(',');
  try {
    await ffmpeg(['-ss', s.toFixed(6), ...inputArgs(src), '-map', `0:${m.meta.vIndex}`, '-vf', vf, '-frames:v', '1', '-c:v', 'png', out], { timeout: 60000 });
    if (!existsSync(out)) await ffmpeg(['-sseof', '-1', ...inputArgs(src), '-map', `0:${m.meta.vIndex}`, '-vf', normalizeFilters(m.meta, m.width!, m.height!, true).join(','), '-update', '1', '-c:v', 'png', out], { timeout: 60000 });
    if (!existsSync(out)) throw new BadRequest('This frame could not be read.');
    return await ingestFile(out, `${m.name.replace(/\.[^.]*$/, '')} – frame.png`);
  } finally { await rm(out, { force: true }); }
}
/** Play a part backwards, as a new video. Works in short pieces, so memory stays small. */
export async function reversePart(m: MediaRow, a: number, b: number): Promise<MediaRow> {
  const dir = join(DATA, 'tmp', randomUUID()); await mkdir(dir, { recursive: true });
  try {
    const parts: string[] = [], n = Math.max(1, Math.ceil((b - a) / 2)), step = (b - a) / n, src = join(mediaDir(m.id), 'original'), fps = Math.min(60, m.meta.fps || 30);
    const s = Math.min(1, 2160 / Math.max(m.width!, m.height!)), w = Math.round((m.width! * s) / 2) * 2, h = Math.round((m.height! * s) / 2) * 2;
    for (let i = n - 1; i >= 0; i--) parts.push(`${i}`);
    const todo = [...parts];
    const one = async (i: string) => {
      const r = await ffmpeg(['-ss', (a + Number(i) * step).toFixed(6), '-t', step.toFixed(6), ...inputArgs(src), '-map', `0:${m.meta.vIndex}`, '-an', '-vf', [`fps=${fps}`, ...normalizeFilters(m.meta, w, h, false), 'reverse'].join(','),
        '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '16', '-bf', '0', '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709', '-video_track_timescale', '90000', join(dir, i + '.mp4')]);
      if (r.code) throw new Error('Reversing failed: ' + r.err.trim().split('\n').pop());
    };
    await Promise.all([1, 2, 3].map(async () => { while (todo.length) await one(todo.shift()!); }));
    await writeFile(join(dir, 'list.txt'), parts.map((p) => `file '${p}.mp4'`).join('\n'));
    const args = ['-f', 'concat', '-i', 'list.txt'];
    if (m.hasAudio) {
      const pcm = await ensurePcm(m.id), fh = await open(pcm), s0 = Math.round(a * SR), c = Math.round((b - a) * SR), buf = Buffer.alloc(c * 4); await fh.read(buf, 0, buf.length, s0 * 4); await fh.close();
      const x = new Int32Array(buf.buffer, buf.byteOffset, c); x.reverse(); await writeFile(join(dir, 'a.s16'), buf);
      args.push('-f', 's16le', '-ar', String(SR), '-ch_layout', 'stereo', '-i', 'a.s16', '-c:a', 'aac', '-b:a', '256k');
    }
    const r = await ffmpeg([...args, '-c:v', 'copy', '-movflags', '+faststart', 'out.mp4'], { cwd: dir });
    if (r.code) throw new Error('Reversing failed: ' + r.err.trim().split('\n').pop());
    return await ingestFile(join(dir, 'out.mp4'), `${m.name.replace(/\.[^.]*$/, '')} – reversed.mp4`);
  } finally { await rm(dir, { recursive: true, force: true }); }
}
void FORMATS;
