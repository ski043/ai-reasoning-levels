import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import type { MediaInfo } from '../shared/model.ts';
import { buildHdrLut, lutToCube } from '../shared/color.ts';
import { Queue, SAFE, cwd, run } from './ff.ts';
import type { Db } from './db.ts';

/** What the server has to know about a file to decode it. */
export interface Tech { v: number | null; a: number | null; matrix: string; range: 'tv' | 'pc'; hdr: 'hlg' | 'pq' | null; alpha: boolean; decoder: string | null; mime: string }
export class UserError extends Error { status: number; constructor(m: string, status = 400) { super(m); this.status = status; } }

export async function fsync(file: string) { const h = await fsp.open(file, 'r+'); try { await h.sync(); } finally { await h.close(); } }
export async function moveSafe(from: string, to: string) { await fsync(from); await fsp.rename(from, to); await fsyncDir(path.dirname(to)); }
async function fsyncDir(dir: string) { try { const d = await fsp.open(dir, 'r'); try { await d.sync(); } finally { await d.close(); } } catch { /* not possible on every file system */ } }

const MIME: [RegExp, string][] = [[/^matroska/, 'video/x-matroska'], [/^avi/, 'video/x-msvideo'], [/^mpegts/, 'video/mp2t'], [/^mpeg/, 'video/mpeg'], [/^ogg/, 'audio/ogg'], [/^mp3/, 'audio/mpeg'], [/^wav|^w64/, 'audio/wav'], [/^flac/, 'audio/flac'], [/^aac/, 'audio/aac'], [/^aiff/, 'audio/aiff'], [/^gif/, 'image/gif'], [/^a?png/, 'image/png'], [/^jpeg_pipe/, 'image/jpeg'], [/^webp/, 'image/webp'], [/^bmp/, 'image/bmp'], [/^tiff/, 'image/tiff'], [/^flv/, 'video/x-flv']];

/** The start of a filter chain that gives upright RGB pictures at w × h, or YUV BT.709 when `yuv` is set. */
export function pictureChain(t: Tech, w: number, h: number, yuv = false): string {
  const inp = `in_color_matrix=${t.matrix}:in_range=${t.range}`, size = `scale=${w}:${h}:flags=bicubic+accurate_rnd+full_chroma_int:${inp}`;
  if (t.hdr) return `${size}:out_range=pc,format=gbrp16le,lut3d=file=hdr-${t.hdr}.cube:interp=tetrahedral${yuv ? ',scale=out_color_matrix=bt709:out_range=tv,format=yuv420p' : ''},setsar=1`;
  return yuv ? `${size}:out_color_matrix=bt709:out_range=tv,setsar=1` : `${size}:out_range=pc,setsar=1`;
}
export const inputArgs = (t: Tech, file: string) => [...SAFE, ...(t.decoder ? ['-c:v', t.decoder] : []), '-i', file];

export class MediaStore {
  dir: string; tmp: string; luts: string; db: Db; onChange: (m: MediaInfo) => void = () => {};
  private cache = new Map<string, { info: MediaInfo; tech: Tech; deleted: boolean }>();
  private heavy = new Queue(3); private light = new Queue(4); private probing = new Queue(6);
  private sounds = new Map<string, Promise<void>>(); private aborts = new Map<string, AbortController>();

  constructor(db: Db, data: string) {
    this.db = db; this.dir = path.join(data, 'media'); this.tmp = path.join(data, 'tmp'); this.luts = path.join(data, 'luts');
    fs.mkdirSync(this.dir, { recursive: true });
    fs.rmSync(this.tmp, { recursive: true, force: true }); fs.mkdirSync(this.tmp, { recursive: true }); fs.rmSync(this.luts, { recursive: true, force: true }); fs.mkdirSync(this.luts, { recursive: true }); cwd.dir = this.luts;
    for (const k of ['hlg', 'pq'] as const) fs.writeFileSync(path.join(this.luts, `hdr-${k}.cube`), lutToCube(buildHdrLut(k, 49), 49));
    for (const r of db.all('SELECT id, info, tech, deleted FROM media')) this.cache.set(r.id, { info: JSON.parse(r.info), tech: JSON.parse(r.tech), deleted: !!r.deleted });
    // Folders that never made it into the database belong to uploads that were cut off.
    for (const d of fs.readdirSync(this.dir)) if (!this.cache.has(d)) fs.rmSync(path.join(this.dir, d), { recursive: true, force: true });
  }
  resume() { for (const [id, c] of this.cache) if (!c.deleted) this.derive(id); }

  file(id: string, name: string) { return path.join(this.dir, id, name); }
  info = (id: string): MediaInfo | undefined => { const c = this.cache.get(id); return c && !c.deleted ? c.info : undefined; };
  /** Also finds deleted media that an unfinished export still needs. */
  raw(id: string) { const c = this.cache.get(id); return c && { info: c.info, tech: c.tech, dir: path.join(this.dir, id) }; }
  tech(id: string) { return this.cache.get(id)?.tech; }
  list(): MediaInfo[] { return this.db.all('SELECT id FROM media WHERE deleted = 0 ORDER BY seq').map((r) => this.cache.get(r.id)!.info); }
  private patch(id: string, p: Partial<MediaInfo>, persist = true) {
    const c = this.cache.get(id); if (!c) return;
    c.info = { ...c.info, ...p }; if (persist) this.db.run('UPDATE media SET info = ? WHERE id = ?', JSON.stringify(c.info), id);
    if (!c.deleted) this.onChange(c.info);
  }
  rename(id: string, name: string) { this.patch(id, { name }); }

  /** Checks an uploaded temporary file and takes it into the library. */
  async ingest(tmpFile: string, name: string): Promise<MediaInfo> {
    const id = randomUUID(), work = path.join(this.tmp, id);
    await fsp.mkdir(work);
    try {
      const { info, tech } = await this.probing.add(() => this.examine(tmpFile, work, name));
      const full: MediaInfo = { id, ...info, size: (await fsp.stat(tmpFile)).size, createdAt: Date.now() };
      await moveSafe(tmpFile, path.join(work, 'original'));
      await fsp.rename(work, path.join(this.dir, id)); await fsyncDir(this.dir);
      this.db.run('INSERT INTO media (id, info, tech, created_at) VALUES (?, ?, ?, ?)', id, JSON.stringify(full), JSON.stringify(tech), full.createdAt!);
      this.cache.set(id, { info: full, tech, deleted: false });
      this.onChange(full); this.derive(id);
      return full;
    } catch (e) { await fsp.rm(work, { recursive: true, force: true }); await fsp.rm(tmpFile, { force: true }); throw e; }
  }

  private async examine(file: string, work: string, name: string): Promise<{ info: Omit<MediaInfo, 'id'>; tech: Tech }> {
    const bad = (why: string) => new UserError(`"${name}" cannot be used: ${why}`);
    if ((await fsp.stat(file)).size === 0) throw bad('the file is empty.');
    let j: any;
    try { j = JSON.parse((await run('ffprobe', ['-v', 'error', ...SAFE, '-show_format', '-show_streams', '-show_stream_groups', '-of', 'json', file], { timeout: 60000 })).out); }
    catch { throw bad('it is not a video, sound, or image, or the file is damaged.'); }
    const fmt = j.format ?? {}, streams: any[] = j.streams ?? [], fname: string = fmt.format_name ?? '';
    const vs = streams.filter((s) => s.codec_type === 'video' && !s.disposition?.attached_pic && s.codec_name && s.width);
    const as = streams.filter((s) => s.codec_type === 'audio' && s.codec_name && s.codec_name !== 'none');
    if (!vs.length && !as.length) throw bad('it has no picture and no sound.');
    if (j.stream_groups?.some((g: any) => g.type === 'Tile Grid')) { // phone HEIC pictures come in tiles, ffmpeg joins (and turns) them
      const flat = path.join(work, 'flat.png');
      try { await run('ffmpeg', ['-nostdin', '-v', 'error', ...SAFE, '-i', file, '-frames:v', '1', '-update', '1', '-y', flat], { timeout: 120000 }); } catch { throw bad('its picture cannot be read.'); }
      const r = await this.examine(flat, work, name); await fsp.rm(flat, { force: true }); r.tech.mime = 'image/heic'; return r;
    }
    const v = vs.find((s) => s.disposition?.default) ?? vs[0];
    const brand = String(fmt.tags?.major_brand ?? '').trim();
    const stillFormat = /_pipe$/.test(fname) || ['heic', 'heix', 'mif1', 'avif', 'msf1', 'heim', 'heis'].includes(brand);

    // Read through all packets: headers can be missing, or promise more than a cut-off file has.
    const ends = new Map<number, { n: number; min: number; max: number }>();
    if (!stillFormat) {
      await run('ffprobe', ['-v', 'error', ...SAFE, '-show_entries', 'packet=stream_index,pts_time,duration_time', '-of', 'csv=p=0', file], {
        timeout: 600000, onLine: (l) => {
          const [i, p, d] = l.split(','), t = parseFloat(p); if (Number.isNaN(t)) { const e = ends.get(+i); if (e) e.n++; else ends.set(+i, { n: 1, min: Infinity, max: -Infinity }); return; }
          const e = ends.get(+i) ?? { n: 0, min: Infinity, max: -Infinity }; e.n++; e.min = Math.min(e.min, t); e.max = Math.max(e.max, t + (parseFloat(d) || 0)); ends.set(+i, e);
        },
      }).catch(() => {});
    }
    const start = parseFloat(fmt.start_time) || 0;
    const endOf = (s: any) => { const e = s && ends.get(s.index); return e && Number.isFinite(e.max) ? e.max - start : 0; };

    // Sound: use the first stream that can really be decoded.
    let a: any = null;
    for (const s of as) {
      if (!stillFormat && !ends.get(s.index)?.n) continue;
      let bytes = 0;
      await run('ffmpeg', ['-nostdin', '-v', 'error', ...SAFE, '-i', file, '-map', `0:${s.index}`, '-t', '2', '-f', 's16le', 'pipe:1'], { timeout: 60000, stdout: (b) => { bytes += b.length; } }).catch(() => {});
      if (bytes > 0) { a = s; break; }
    }

    const tech: Tech = { v: null, a: a?.index ?? null, matrix: 'bt709', range: 'tv', hdr: null, alpha: false, decoder: null, mime: 'application/octet-stream' };
    tech.mime = MIME.find(([r]) => r.test(fname))?.[1] ?? 'application/octet-stream';
    if (/^mov/.test(fname)) tech.mime = brand === 'avif' ? 'image/avif' : stillFormat ? 'image/heic' : v ? (brand === 'qt' ? 'video/quicktime' : 'video/mp4') : 'audio/mp4';
    if (/webm/.test(fname) && ['vp8', 'vp9', 'av1', undefined].includes(v?.codec_name) && ['opus', 'vorbis', undefined].includes(a?.codec_name)) tech.mime = v ? 'video/webm' : 'audio/webm';
    if (fname === 'ogg' && v) tech.mime = 'video/ogg';

    let shown: { w: number; h: number } | null = null, isStill = false;
    if (v) {
      tech.v = v.index;
      const px = String(v.pix_fmt ?? ''), H = v.height;
      const mats: Record<string, string> = { bt709: 'bt709', smpte170m: 'smpte170m', bt470bg: 'bt470bg', bt2020nc: 'bt2020', bt2020c: 'bt2020', smpte240m: 'smpte240m', fcc: 'fcc' };
      tech.matrix = mats[v.color_space] ?? (stillFormat || H < 720 ? 'smpte170m' : 'bt709');
      tech.range = v.color_range === 'pc' || px.startsWith('yuvj') ? 'pc' : 'tv';
      tech.hdr = v.color_transfer === 'arib-std-b67' ? 'hlg' : v.color_transfer === 'smpte2084' ? 'pq' : null;
      const vpAlpha = String(v.tags?.alpha_mode ?? v.tags?.ALPHA_MODE ?? '') === '1' && ['vp8', 'vp9'].includes(v.codec_name);
      if (vpAlpha) tech.decoder = v.codec_name === 'vp9' ? 'libvpx-vp9' : 'libvpx';
      tech.alpha = vpAlpha || /^(yuva|ya\d|rgba|bgra|argb|abgr|gbrap|pal8)/.test(px);
      isStill = stillFormat || (ends.get(v.index)?.n === 1 && !a);
      const max = isStill ? 3840 : 640;
      const rng = tech.range, chain = (tech.hdr ? pictureChain(tech, 0, 0).replace('scale=0:0', `scale='min(${max},iw)':-2`) : `scale='trunc(iw*max(sar,1)/2)*2':'trunc(ih/min(sar,1)/2)*2',scale=w=${max}:h=${max}:force_original_aspect_ratio=decrease:in_range=${rng}:in_color_matrix=${tech.matrix}`);
      const keepA = isStill && tech.alpha, picture = path.join(work, isStill ? (keepA ? 'picture.png' : 'picture.jpg') : 'poster.jpg');
      const map = ['-map', `0:${v.index}`];
      const vf = `showinfo,${isStill && tech.hdr === null ? `scale=w='min(${max},iw)':h='min(${max},ih)':force_original_aspect_ratio=decrease:in_range=${rng}:in_color_matrix=${tech.matrix}:out_range=pc` : chain}${keepA ? ',format=rgba' : ''}`;
      try {
        const r = await run('ffmpeg', ['-nostdin', '-v', 'info', ...SAFE, ...(tech.decoder ? ['-c:v', tech.decoder] : []), '-i', file, ...map, '-an', '-vf', vf, '-frames:v', '1', ...(keepA ? [] : ['-q:v', isStill ? '2' : '4', '-pix_fmt', isStill ? 'yuvj444p' : 'yuvj420p']), '-update', '1', '-y', picture], { timeout: 120000 });
        const m = / s:(\d+)x(\d+) /.exec(r.err), sar = / sar:(\d+)\/(\d+) /.exec(r.err);
        if (m && fs.existsSync(picture)) {
          shown = { w: +m[1], h: +m[2] };
          const k = sar && +sar[1] > 0 && +sar[2] > 0 ? +sar[1] / +sar[2] : 1; if (k > 0.1 && k < 10) { if (k > 1) shown.w = Math.round(shown.w * k); else if (k < 1) shown.h = Math.round(shown.h / k); }
        }
      } catch { /* no picture could be decoded */ }
      if (!shown) { if (!a) throw bad('its picture cannot be read. The file may be damaged or use an unknown format.'); tech.v = null; }
    }

    const base = { name, hasAudio: !!a, codec: v?.codec_name ?? a?.codec_name };
    if (shown && isStill) return { tech, info: { ...base, type: 'image', duration: null, width: shown.w, height: shown.h, hasAudio: false, hasAlpha: tech.alpha, proxy: { state: 'none', progress: 1 }, sound: 'none' } };

    const header = parseFloat(fmt.duration) || 0, scanned = Math.max(shown ? endOf(v) : 0, endOf(a));
    let duration = header > 0 && (scanned <= 0 || Math.abs(header - scanned) < 0.3) ? header : scanned;
    if (header > 0 && scanned > header && /^mov/.test(fname)) duration = header; // edit lists can hide the end of a stream
    if (!(duration > 0.001)) throw bad('it has no length.');
    duration = Math.round(duration * 1e6) / 1e6;
    if (!shown) return { tech, info: { ...base, type: 'audio', duration, width: null, height: null, codec: a.codec_name, proxy: { state: 'none', progress: 1 }, sound: 'pending' } };
    const rate = (s: string) => { const [x, y] = String(s ?? '').split('/').map(Number); return x && y ? x / y : 0; };
    const e = ends.get(v.index), avg = e && e.n > 1 && e.max > e.min ? e.n / (e.max - e.min) : 0, r = rate(v.avg_frame_rate) || avg || rate(v.r_frame_rate) || 30;
    const playable = !tech.alpha && (/^mov|webm/.test(fname)) && ['h264', 'hevc', 'vp8', 'vp9', 'av1'].includes(v.codec_name) && !/422|444/.test(String(v.pix_fmt));
    return { tech, info: { ...base, type: 'video', duration, width: shown.w, height: shown.h, fps: Math.round(Math.min(r, 1000) * 1000) / 1000, hasAlpha: tech.alpha, hdr: !!tech.hdr, playable, thumbs: null, proxy: { state: 'pending', progress: 0 }, sound: a ? 'pending' : 'none' } };
  }

  /** Makes everything the editor needs for a file in the background; picks up where it stopped after a restart. */
  private derive(id: string) {
    const m = this.info(id); if (!m) return;
    const ac = this.aborts.get(id) ?? new AbortController(); this.aborts.set(id, ac);
    const quiet = (what: string) => (e: Error) => { if (!ac.signal.aborted) console.error(`[media ${id}] ${what}:`, e.message); };
    if (m.hasAudio && m.sound !== 'ready') this.ensureSound(id).catch(quiet('sound'));
    if (m.type === 'video') {
      if (!m.thumbs) this.light.add(() => this.makeThumbs(id, false, ac.signal), 1).catch(quiet('thumbnails'));
      if (m.proxy?.state !== 'ready') this.heavy.add(() => this.makeProxy(id, ac.signal), m.duration! / 60).catch((e) => { quiet('preview copy')(e); if (!ac.signal.aborted) this.patch(id, { proxy: { state: 'failed', progress: 0 } }); });
    }
  }

  ensureSound(id: string): Promise<void> {
    if (fs.existsSync(this.file(id, 'sound.pcm')) && this.cache.get(id)?.info.sound === 'ready') return Promise.resolve();
    let p = this.sounds.get(id);
    if (!p) { p = this.light.add(() => this.makeSound(id), 0).finally(() => this.sounds.delete(id)); this.sounds.set(id, p); }
    return p;
  }

  private async makeSound(id: string) {
    const c = this.cache.get(id)!, t = c.tech, tmp = path.join(this.tmp, `${id}.pcm`), peaks = path.join(this.tmp, `${id}.peaks`);
    const src = this.file(id, 'original'), max = Math.ceil((c.info.duration ?? 0) * 48000) * 4 + 4;
    try {
      // Sound that starts late or has holes is filled with silence, so it stays in step with the picture.
      await run('ffmpeg', ['-nostdin', '-v', 'error', ...SAFE, '-i', src, '-map', `0:${t.a}`, '-vn', '-af', 'aresample=48000:async=1000:first_pts=0', '-ac', '2', '-ar', '48000', '-f', 's16le', '-fs', String(max), '-y', tmp]).catch((e) => { if (!fs.existsSync(tmp) || !fs.statSync(tmp).size) throw e; });
      const BIN = 480, bins: number[] = []; let pk = 0, sq = 0, n = 0, rest: Buffer | null = null;
      for await (let b of fs.createReadStream(tmp, { highWaterMark: 1 << 20 }) as AsyncIterable<Buffer>) {
        if (rest) { b = Buffer.concat([rest, b]); rest = null; }
        const k = b.length >> 2; if (b.length & 3) rest = b.subarray(k * 4);
        for (let i = 0; i < k; i++) {
          const l = b.readInt16LE(i * 4) / 32768, r = b.readInt16LE(i * 4 + 2) / 32768, m = Math.max(Math.abs(l), Math.abs(r));
          if (m > pk) pk = m; sq += (l * l + r * r) / 2;
          if (++n === BIN) { bins.push(Math.round(Math.sqrt(pk) * 255), Math.round(Math.sqrt(Math.sqrt(sq / BIN)) * 255)); pk = sq = n = 0; }
        }
      }
      if (n) bins.push(Math.round(Math.sqrt(pk) * 255), Math.round(Math.sqrt(Math.sqrt(sq / n)) * 255));
      await fsp.writeFile(peaks, Uint8Array.from(bins));
      let loudness: number | null = null;
      try { const r = await run('ffmpeg', ['-nostdin', '-v', 'info', '-f', 's16le', '-ar', '48000', '-ac', '2', '-i', tmp, '-af', 'ebur128=framelog=quiet', '-f', 'null', '-']); const m = /I:\s+(-?[\d.]+) LUFS(?![\s\S]*I:\s+-?[\d.]+ LUFS)/.exec(r.err); if (m && +m[1] > -69) loudness = +m[1]; } catch {}
      if (!this.cache.has(id)) return;
      await fsp.rename(peaks, this.file(id, 'peaks.bin')); await moveSafe(tmp, this.file(id, 'sound.pcm'));
      this.patch(id, { sound: 'ready', loudness });
    } catch (e) { await fsp.rm(tmp, { force: true }); this.patch(id, { sound: 'failed' }); throw e; }
  }

  private cleaning = new Map<string, Promise<void>>();
  /** A second copy of the sound with steady background noise removed. */
  async ensureClean(id: string) {
    const out = this.file(id, 'clean.pcm'); if (fs.existsSync(out)) return;
    let p = this.cleaning.get(id);
    if (!p) {
      p = (async () => {
        await this.ensureSound(id); const tmp = path.join(this.tmp, `${id}.clean`), raw = ['-f', 's16le', '-ar', '48000', '-ac', '2'];
        // afftdn delays the sound by half of its window, 1200 samples at 48 kHz. That is cut away again.
        await run('ffmpeg', ['-nostdin', '-v', 'error', ...raw, '-i', this.file(id, 'sound.pcm'), '-af', 'apad=pad_len=1200,highpass=f=70,afftdn=nr=18:nf=-42:tn=1,atrim=start_sample=1200,asetpts=N/SR/TB', ...raw, '-y', tmp]);
        await moveSafe(tmp, out);
      })().finally(() => this.cleaning.delete(id));
      this.cleaning.set(id, p);
    }
    return p;
  }

  private async makeThumbs(id: string, final: boolean, signal: AbortSignal) {
    const { info: m, tech: t } = this.cache.get(id)!, dur = m.duration!;
    const interval = Math.max(0.5, Math.ceil((dur / 400) * 10) / 10), count = Math.max(1, Math.ceil(dur / interval)), cols = 20, rows = Math.ceil(count / cols);
    const h = 90, w = Math.max(24, Math.min(240, Math.round((h * m.width!) / m.height! / 2) * 2)), tmp = path.join(this.tmp, `${id}.thumbs${final ? 2 : 1}.jpg`);
    const pick = `fps=1/${interval}:round=up:start_time=0`, alpha = t.alpha && final;
    const vf = final ? `${alpha ? 'crop=iw:ih/2:0:0,' : ''}${pick},scale=${w}:${h},tpad=stop=-1:stop_mode=clone,trim=end_frame=${count},tile=${cols}x${rows}` : `${pick},${pictureChain(t, w, h)},format=yuvj420p,tpad=stop=-1:stop_mode=clone,trim=end_frame=${count},tile=${cols}x${rows}`;
    const input = final ? ['-i', this.file(id, 'proxy.mp4')] : ['-skip_frame', 'nokey', ...inputArgs(t, this.file(id, 'original')), '-map', `0:${t.v}`];
    await run('ffmpeg', ['-nostdin', '-v', 'error', ...input, '-an', '-vf', vf, '-frames:v', '1', '-q:v', '5', '-pix_fmt', 'yuvj420p', '-update', '1', '-y', tmp], { signal, low: true });
    if (!fs.existsSync(tmp) || !this.info(id)) return;
    if (!final && this.info(id)!.thumbs?.rev === 2) return void fsp.rm(tmp, { force: true });
    await fsp.rename(tmp, this.file(id, 'thumbs.jpg'));
    this.patch(id, { thumbs: { interval, count, cols, w, h, rev: final ? 2 : 1 } });
  }

  /** A light H.264 copy with many keyframes: every browser can play it and jump in it at once. */
  private async makeProxy(id: string, signal: AbortSignal) {
    if (!this.info(id)) return;
    const { info: m, tech: t } = this.cache.get(id)!, tmp = path.join(this.tmp, `${id}.proxy.mp4`);
    this.patch(id, { proxy: { state: 'running', progress: 0 } }, false);
    const k = Math.min(1, 1280 / Math.max(m.width!, m.height!)), w = Math.max(2, Math.round((m.width! * k) / 2) * 2), h = Math.max(2, Math.round((m.height! * k) / 2) * 2);
    const fps = m.fps ?? 30, limit = fps > 61 ? 'fps=60:round=up,' : '', gop = Math.max(4, Math.min(30, Math.round(Math.min(fps, 60) / 2)));
    const filter = t.alpha
      ? `[0:${t.v}]${limit}settb=1/90000,split[c][k];[c]${pictureChain(t, w, h, true)},format=yuv420p[c1];[k]format=rgba,alphaextract,scale=${w}:${h}:out_range=tv,setsar=1,format=yuv420p[k1];[c1][k1]vstack,setparams=color_primaries=bt709:color_trc=bt709:colorspace=bt709:range=tv[v]`
      : `[0:${t.v}]${limit}settb=1/90000,${pictureChain(t, w, h, true)},format=yuv420p,setparams=color_primaries=bt709:color_trc=bt709:colorspace=bt709:range=tv[v]`;
    let last = 0;
    await run('ffmpeg', ['-nostdin', '-v', 'error', '-progress', 'pipe:1', ...inputArgs(t, this.file(id, 'original')), '-filter_complex', filter, '-map', '[v]', '-an', '-fps_mode', 'vfr', '-enc_time_base', '1:90000',
      '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '21', '-profile:v', 'high', '-bf', '0', '-g', String(gop), '-keyint_min', String(gop), '-sc_threshold', '0', '-pix_fmt', 'yuv420p',
      '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709', '-color_range', 'tv', '-video_track_timescale', '90000', '-movflags', '+faststart', '-y', tmp], {
      signal, low: true, onLine: (l) => {
        const x = /^out_time_us=(\d+)/.exec(l); if (!x) return; const p = Math.min(0.99, +x[1] / 1e6 / m.duration!);
        if (p - last > 0.02) { last = p; this.patch(id, { proxy: { state: 'running', progress: p } }, false); }
      },
    });
    await this.writeIndex(tmp, path.join(this.tmp, `${id}.idx`), signal);
    if (!this.info(id)) return void fsp.rm(tmp, { force: true });
    await fsp.rename(path.join(this.tmp, `${id}.idx`), this.file(id, 'proxy.idx')); await moveSafe(tmp, this.file(id, 'proxy.mp4'));
    this.patch(id, { proxy: { state: 'ready', progress: 1 } });
    this.light.add(() => this.makeThumbs(id, true, signal), 2).catch(() => {});
  }

  /** Sample table for the browser's frame-exact player: u32 header length, JSON header, then f64 times, u32 offsets, u32 sizes and u8 key flags. */
  private async writeIndex(mp4: string, out: string, signal: AbortSignal) {
    const pts: number[] = [], pos: number[] = [], size: number[] = [], key: number[] = [];
    await run('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'packet=pts_time,size,pos,flags', '-of', 'compact=p=0', mp4], {
      signal, onLine: (l) => { const o: any = Object.fromEntries(l.split('|').map((x) => x.split('='))); if (!o.size) return; pts.push(+o.pts_time); size.push(+o.size); pos.push(+o.pos); key.push(o.flags?.startsWith('K') ? 1 : 0); },
    });
    if (!pts.length) throw new Error('the preview copy has no frames');
    const fh = await fsp.open(mp4, 'r'), head = Buffer.alloc(Math.min((await fh.stat()).size, 64 << 20)); await fh.read(head, 0, head.length, 0); await fh.close();
    const i = head.indexOf('avcC'), len = head.readUInt32BE(i - 4), avcc = head.subarray(i + 4, i - 4 + len);
    const hex = (n: number) => n.toString(16).padStart(2, '0');
    const n = pts.length, hdr = Buffer.from(JSON.stringify({ codec: `avc1.${hex(avcc[1])}${hex(avcc[2])}${hex(avcc[3])}`, description: avcc.toString('base64'), n }));
    const pad = (8 - ((4 + hdr.length) % 8)) % 8, h2 = Buffer.concat([hdr, Buffer.alloc(pad, 32)]), l4 = Buffer.alloc(4); l4.writeUInt32LE(h2.length);
    await fsp.writeFile(out, Buffer.concat([l4, h2, Buffer.from(Float64Array.from(pts).buffer), Buffer.from(Uint32Array.from(pos).buffer), Buffer.from(Uint32Array.from(size).buffer), Buffer.from(Uint8Array.from(key).buffer)]));
  }

  /** Takes one picture of a video as a new image, for freeze frames. */
  async still(id: string, t: number): Promise<MediaInfo> {
    const m = this.info(id), tech = this.tech(id); if (!m || !tech) throw new UserError('This media does not exist.', 404);
    if (m.type !== 'video') throw new UserError('Only videos have single frames to take.');
    const tmp = path.join(this.tmp, `${randomUUID()}.png`), at = Math.max(0, Math.min(t, m.duration! - 0.001)), seek = Math.max(0, at - 2);
    const vf = `settb=1/1000000,setpts=PTS-${Math.round((at - seek) * 1e6) + 500},fps=30:round=up:start_time=0,${pictureChain(tech, m.width!, m.height!)},format=${tech.alpha ? 'rgba' : 'rgb24'}`;
    const go = (s: number) => run('ffmpeg', ['-nostdin', '-v', 'error', '-ss', String(s), ...inputArgs(tech, this.file(id, 'original')), '-map', `0:${tech.v}`, '-vf', s === seek ? vf : pictureChain(tech, m.width!, m.height!), '-frames:v', '1', '-update', '1', '-y', tmp]);
    await go(seek); if (!fs.existsSync(tmp)) await go(0);
    if (!fs.existsSync(tmp)) throw new UserError('This frame could not be read.');
    return this.ingest(tmp, `${m.name.replace(/\.[^.]+$/, '')} ${at.toFixed(2)}s.png`);
  }

  /** Files stay on disk as long as an unfinished export needs them. */
  remove(id: string, busy: Set<string>) {
    const c = this.cache.get(id)!; c.deleted = true; this.aborts.get(id)?.abort(); this.aborts.delete(id);
    this.db.run('UPDATE media SET deleted = 1 WHERE id = ?', id);
    this.collect(busy);
  }
  collect(busy: Set<string>) {
    for (const [id, c] of this.cache) if (c.deleted && !busy.has(id)) {
      fs.rmSync(path.join(this.dir, id), { recursive: true, force: true });
      this.db.run('DELETE FROM media WHERE id = ?', id); this.cache.delete(id);
    }
  }
}
