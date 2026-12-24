import { closeSync, createReadStream, existsSync, mkdirSync, openSync, readSync, readdirSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Media } from '../shared/types.ts';
import { hdrLut, cubeText } from '../shared/color.ts';
import { db, dir, newId, syncDir, syncFile, tx } from './db.ts';
import { audioChain, ffmpeg, input, look, run, SAFE, TAGS, type VideoMeta } from './ff.ts';

export class Unusable extends Error {}
export interface Info {
  status: 'working' | 'ready' | 'failed'; progress: number; proxy: boolean; peaks: boolean; poster: boolean;
  strip?: { interval: number; count: number; cols: number; w: number; h: number };
}
interface Row { id: string; name: string; type: Media['type']; duration: number | null; width: number | null; height: number | null; hasAudio: number; meta: string; info: string; size: number; mime: string; created: number; deleted: number }

const Q = {
  get: db.prepare('SELECT * FROM media WHERE id=? AND deleted=0'),
  any: db.prepare('SELECT * FROM media WHERE id=?'),
  list: db.prepare('SELECT * FROM media WHERE deleted=0 ORDER BY seq'),
  add: db.prepare('INSERT INTO media(id,name,type,duration,width,height,hasAudio,meta,info,size,mime,created) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)'),
  info: db.prepare('UPDATE media SET info=? WHERE id=?'),
  used: db.prepare('SELECT 1 FROM uses WHERE mediaId=? LIMIT 1'),
  del: db.prepare('UPDATE media SET deleted=1 WHERE id=?'),
};
export const mediaFile = (id: string) => join(dir.media, id);
export const derived = (id: string, name = '') => join(dir.derived, id, name);
export const toMedia = (r: Row): Media => ({ id: r.id, name: r.name, type: r.type, duration: r.duration, width: r.width, height: r.height, hasAudio: !!r.hasAudio });
export const getRow = (id: string) => Q.get.get(id) as unknown as Row | undefined;
export const anyRow = (id: string) => Q.any.get(id) as unknown as Row | undefined;
export const listRows = () => Q.list.all() as unknown as Row[];

export const hdrFile = (t: string) => join(dir.derived, `hdr-${t || 'hlg'}-1.cube`);
for (const t of ['hlg', 'pq'] as const) if (!existsSync(hdrFile(t))) writeFileSync(hdrFile(t), cubeText(hdrLut(t), 49));

const BANNED = /^(hls|dash|concat|concatf|tty|ansi|imf|sdp|rtsp|rtp|lavfi|srt|ass|webvtt|subviewer\d?|microdvd|lrc|mpl2|vplayer|jacosub|sami|realtext|stl|pjs|aqtitle|ffmetadata|bin|xbin|idf|adf|rawvideo|data)$/;
const IMAGE_CODECS = /^(png|mjpeg|webp|bmp|tiff|jpeg2000|jpegls|jpegxl|psd|targa|pcx|sgi|qoi|exr|dds|hdr|ppm|pgm|pbm|pam|pgmyuv|phm|pfm|sunrast|xbm|xpm|xwd|gif|apng|ljpeg|dpx|fits)$/;
const MATRIX: Record<string, string> = { bt709: 'bt709', smpte170m: 'smpte170m', bt470bg: 'bt470bg', bt2020nc: 'bt2020', bt2020c: 'bt2020', smpte240m: 'smpte240m', fcc: 'fcc' };
const MIME: Record<string, string> = {
  mp4: 'video/mp4', m4v: 'video/mp4', mov: 'video/quicktime', webm: 'video/webm', mkv: 'video/x-matroska', avi: 'video/x-msvideo', mpg: 'video/mpeg', mpeg: 'video/mpeg', ts: 'video/mp2t', mts: 'video/mp2t', '3gp': 'video/3gpp',
  mp3: 'audio/mpeg', wav: 'audio/wav', m4a: 'audio/mp4', aac: 'audio/aac', flac: 'audio/flac', ogg: 'audio/ogg', opus: 'audio/ogg', aif: 'audio/aiff', aiff: 'audio/aiff',
  png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', gif: 'image/gif', bmp: 'image/bmp', tif: 'image/tiff', tiff: 'image/tiff', heic: 'image/heic', heif: 'image/heif', avif: 'image/avif', svg: 'image/svg+xml',
};
function mimeOf(name: string, type: string, format: string): string {
  const m = MIME[name.split('.').pop()!.toLowerCase()];
  if (m && (m.startsWith(type) || (type === 'video' && m === 'image/gif'))) return m;
  if (type === 'video') return /matroska|webm/.test(format) ? 'video/webm' : /mp4/.test(format) ? 'video/mp4' : 'application/octet-stream';
  if (type === 'audio') return /mp3/.test(format) ? 'audio/mpeg' : /wav/.test(format) ? 'audio/wav' : /mp4/.test(format) ? 'audio/mp4' : /ogg/.test(format) ? 'audio/ogg' : 'application/octet-stream';
  return /png/.test(format) ? 'image/png' : /jpeg|image2/.test(format) ? 'image/jpeg' : /webp/.test(format) ? 'image/webp' : 'application/octet-stream';
}

/** Reads the packet times of a stream: the only honest answer to "how long is this file". */
async function scan(path: string, stream: string) {
  let first = Infinity, last = -Infinity, end = -Infinity, n = 0, rest = '';
  const line = (l: string) => {
    const [a, b] = l.split(','); const t = parseFloat(a); if (!Number.isFinite(t)) return;
    n++; if (t < first) first = t; if (t > last) last = t; const e = t + (parseFloat(b) || 0); if (e > end) end = e;
  };
  await run('ffprobe', ['-v', 'error', ...SAFE, '-select_streams', stream, '-show_entries', 'packet=pts_time,duration_time', '-of', 'csv=p=0', 'file:' + path], {
    onOut: (b) => { const s = (rest + b.toString('latin1')).split('\n'); rest = s.pop()!; s.forEach(line); },
  }).catch(() => {});
  line(rest);
  return { first, last, end, n };
}

async function probe(path: string, name: string) {
  const fd = openSync(path, 'r'), head = Buffer.alloc(2048); const got = readSync(fd, head, 0, 2048, 0); closeSync(fd);
  const text = head.subarray(0, got).toString('utf8');
  if (/^\uFEFF?\s*(<\?xml[\s\S]*)?(<!--[\s\S]*-->\s*)?(<!DOCTYPE svg[\s\S]*)?<svg[\s>]/i.test(text)) return { svg: true as const };
  let j: any;
  try { j = JSON.parse((await run('ffprobe', ['-v', 'error', ...SAFE, '-show_format', '-show_streams', '-show_stream_groups', '-of', 'json', 'file:' + path], { timeout: 60000 })).out); }
  catch { throw new Unusable(`“${name}” is not a video, sound or image that can be read. The file may be damaged.`); }
  const format: string = j.format?.format_name ?? '';
  if (!format || format.split(',').some((f) => BANNED.test(f))) throw new Unusable(`“${name}” is not a video, sound or image.`);
  const streams: any[] = j.streams ?? [];
  const v = streams.find((s) => s.codec_type === 'video' && !s.disposition?.attached_pic && s.codec_name && s.codec_name !== 'unknown');
  const a = streams.find((s) => s.codec_type === 'audio' && s.codec_name && s.codec_name !== 'unknown' && +s.sample_rate > 0 && s.channels > 0);
  const brand = String(j.format?.tags?.major_brand ?? '').trim();
  const grid = (j.stream_groups ?? []).find((g: any) => g.type === 'Tile Grid');
  return { svg: false as const, j, format, v, a, brand, grid, score: +(j.format?.probe_score ?? 0) };
}

const ALPHA = /^(rgba|bgra|argb|abgr|gbrap|ya\d|yuva|pal8|rgba64|bgra64)/;

/** Checks a finished upload and stores it. */
export async function ingest(tmp: string, name: string): Promise<Media> {
  const id = newId(), work = join(dir.tmp, id);
  mkdirSync(work);
  try {
    const size = statSync(tmp).size;
    if (!size) throw new Unusable('The file is empty.');
    const p = await probe(tmp, name);
    let m: Omit<Media, 'id' | 'name'>, meta: Partial<VideoMeta> & { image?: string } = {}, format = '';
    const image = async (alpha: boolean) => {
      const f = alpha ? 'image.png' : 'image.jpg'; let from = tmp;
      if (!p.svg && p.grid) { // a photo made of tiles is put together first; ffmpeg cannot do that and scale in one go
        from = join(work, 'whole.png'); await ffmpeg([...input(tmp), '-frames:v', '1', '-update', '1', from], { timeout: 120000 });
      }
      await ffmpeg([...input(from), '-frames:v', '1', '-vf', "scale='min(iw,6000)':'min(ih,6000)':force_original_aspect_ratio=decrease:flags=bicubic+accurate_rnd+full_chroma_int,setsar=1" + (alpha ? ',format=rgba' : ',format=yuvj444p'), '-update', '1', ...(alpha ? [] : ['-q:v', '2']), join(work, f)], { timeout: 120000 }); if (from !== tmp) rmSync(from);
      return f;
    };
    const bad = () => new Unusable(`“${name}” is damaged and cannot be used.`);
    if (p.svg) {
      const r = await run(process.execPath, [join(import.meta.dirname, 'svg.ts'), tmp, join(work, 'image.png')], { timeout: 30000 }).catch(() => { throw bad(); });
      const d = JSON.parse(r.out);
      m = { type: 'image', duration: null, width: d.w, height: d.h, hasAudio: false }; meta = { image: 'image.png' }; format = 'svg';
    } else {
      format = p.format;
      const still = /^(heic|heix|heim|heis|mif1|avif)$/.test(p.brand) || !!p.grid;
      let isImage = still;
      const imagey = p.v && !p.a && (/image2|_pipe|gif|apng|webp|ico/.test(format)) && IMAGE_CODECS.test(p.v.codec_name);
      let sc: Awaited<ReturnType<typeof scan>> | undefined;
      if (!isImage && imagey) { sc = await scan(tmp, 'v:0'); isImage = sc.n <= 1; }
      if (isImage) {
        const file = await image(!still && ALPHA.test(p.v?.pix_fmt ?? '')).catch(() => { throw bad(); });
        const q = JSON.parse((await run('ffprobe', ['-v', 'error', '-show_entries', 'stream=width,height', '-of', 'json', join(work, file)])).out).streams[0];
        // the stored picture may be smaller than the file: report the file's own size
        let w = q.width, h = q.height; const sw = p.grid ? 0 : +p.v.width, sh = p.grid ? 0 : +p.v.height;
        if (Math.max(sw, sh) > 6000) { if (sw >= sh === w >= h) { w = sw; h = sh; } else { w = sh; h = sw; } }
        m = { type: 'image', duration: null, width: w, height: h, hasAudio: false }; meta = { image: file };
      } else {
        const total = Number.isFinite(+p.j.format.duration) ? +p.j.format.duration : 0, begin = +p.j.format.start_time || 0;
        const works = async (s: string, need: number) => {
          let n = 0; await ffmpeg([...input(tmp), '-map', '0:' + s, '-t', '2', ...(s[0] === 'v' ? ['-frames:v', '3', '-f', 'rawvideo', '-vf', 'scale=16:16', '-pix_fmt', 'gray'] : ['-f', 's16le', '-ac', '1', '-ar', '8000']), '-'], { onOut: (b) => { n += b.length; }, timeout: 60000 }).catch(() => {});
          return n >= need;
        };
        const v = p.v && (await works('v:0', 256)) ? p.v : undefined;
        const a = p.a && (await works('a:0', 2)) ? p.a : undefined;
        if (!v && !a) throw bad();
        if (!v && p.score <= 25) { // random bytes are easily taken for sound
          let err = ''; await ffmpeg([...input(tmp), '-t', '5', '-f', 'null', '-']).then((r) => { err = r.err; }, () => { err = 'x'; });
          if (err) throw new Unusable(`“${name}” is not a video, sound or image.`);
        }
        const [sv, sa] = await Promise.all([v ? (sc ?? scan(tmp, 'v:0')) : undefined, a ? scan(tmp, 'a:0') : undefined]);
        let end = -Infinity;
        if (sv?.n) end = Math.max(end, sv.end > sv.last ? sv.end : sv.last + 1 / 30);
        if (sa?.n) end = Math.max(end, sa.end);
        const real = Number.isFinite(end) ? end - begin : total;
        let duration = total > 0 && Math.abs(real - total) < 0.3 ? total : real;
        duration = Math.round(duration * 1e6) / 1e6;
        if (!(duration > 0)) throw bad();
        if (v) {
          const rot = Math.abs(Math.round((v.side_data_list ?? []).find((s: any) => s.rotation != null)?.rotation ?? 0)) % 180;
          const [n, d] = String(v.sample_aspect_ratio ?? '1:1').split(':').map(Number), sar = n > 0 && d > 0 ? n / d : 1;
          let w = Math.max(1, Math.round(v.width * sar)), h = v.height;
          if (rot === 90) [w, h] = [h, w];
          const tr = v.color_transfer, fps = sv && sv.n > 1 ? (sv.n - 1) / (sv.last - sv.first) : 30;
          meta = {
            w, h, codec: v.codec_name, matrix: MATRIX[v.color_space] ?? (Math.min(v.width, v.height) >= 700 ? 'bt709' : 'smpte170m'),
            hdr: tr === 'arib-std-b67' ? 'hlg' : tr === 'smpte2084' ? 'pq' : '', interlaced: /^(tt|bb|tb|bt)$/.test(v.field_order ?? ''),
            fps: Number.isFinite(fps) ? fps : 30, alpha: false,
          };
          m = { type: 'video', duration, width: w, height: h, hasAudio: !!a };
        } else m = { type: 'audio', duration, width: null, height: null, hasAudio: true };
      }
    }
    syncFile(tmp);
    renameSync(work, derived(id));
    renameSync(tmp, mediaFile(id)); syncDir(dir.media);
    const info: Info = { status: 'working', progress: 0, proxy: false, peaks: false, poster: false };
    Q.add.run(id, name, m.type, m.duration, m.width, m.height, m.hasAudio ? 1 : 0, JSON.stringify(meta), JSON.stringify(info), size, mimeOf(name, m.type, format), Date.now());
    void prepare(id);
    return { id, name, ...m };
  } catch (e) { rmSync(work, { recursive: true, force: true }); throw e; }
}

// ---- things made from a file so that editing is fast: preview copy, picture strip, waveform
class Gate {
  n = 0; q: (() => void)[] = []; max: number;
  constructor(max: number) { this.max = max; }
  async run<T>(f: () => Promise<T>): Promise<T> {
    if (this.n >= this.max) await new Promise<void>((r) => this.q.push(r)); else this.n++;
    try { return await f(); } finally { const w = this.q.shift(); if (w) w(); else this.n--; }
  }
}
const quick = new Gate(4), heavy = new Gate(2);
const infos = new Map<string, Info>();
export const infoOf = (r: Row): Info => infos.get(r.id) ?? JSON.parse(r.info);
const aborts = new Map<string, AbortController>();

async function prepare(id: string) {
  const r = anyRow(id); if (!r || r.deleted) return;
  const info: Info = { ...infoOf(r), status: 'working' }; infos.set(id, info);
  const save = () => Q.info.run(JSON.stringify(info), id);
  const ac = new AbortController(); aborts.set(id, ac); const signal = ac.signal;
  const src = mediaFile(id), meta = JSON.parse(r.meta) as VideoMeta & { image?: string };
  mkdirSync(derived(id), { recursive: true });
  try {
    const thumb = (file: string, from: string[], vf: string) => ffmpeg([...from, '-frames:v', '1', '-vf', vf, '-q:v', '4', '-update', '1', file], { signal });
    if (r.type === 'image') {
      await quick.run(() => thumb(derived(id, 'poster.jpg'), ['-i', derived(id, meta.image)], 'scale=480:270:force_original_aspect_ratio=decrease'));
      info.poster = true;
    } else {
      const sound = r.hasAudio ? quick.run(async () => { await soundFile(id, 'base'); await peaks(id); info.peaks = true; save(); }) : undefined;
      sound?.catch(() => {}); // reported below
      if (r.type === 'video') {
        const fit = (max: number) => { const k = Math.min(1, max / Math.max(meta.w, meta.h)); return [Math.max(2, Math.round((meta.w * k) / 2) * 2), Math.max(2, Math.round((meta.h * k) / 2) * 2)]; };
        if (!info.poster) {
          const [w, h] = fit(480), vf = look(meta, w, h, { hdrFile: hdrFile(meta.hdr), rgb: false });
          await quick.run(async () => {
            await thumb(derived(id, 'poster.jpg'), ['-ss', String(Math.min(1, r.duration! * 0.2)), ...input(src)], vf).catch(() => {});
            if (!existsSync(derived(id, 'poster.jpg'))) await thumb(derived(id, 'poster.jpg'), input(src), vf);
          });
          info.poster = existsSync(derived(id, 'poster.jpg')); save();
        }
        if (!info.proxy) await heavy.run(async () => {
          const [w, h] = fit(1280), tmp = derived(id, 'proxy.tmp.mp4'); let buf = '';
          await ffmpeg([...input(src), '-map', '0:V:0', '-an', '-sn', '-dn', '-vf', `setpts='if(eq(N,0),0,PTS)',` + look(meta, w, h, { hdrFile: hdrFile(meta.hdr), rgb: false }),
            '-fps_mode', 'vfr', '-c:v', 'libx264', '-preset', 'veryfast', '-tune', 'fastdecode', '-crf', '22', '-g', '12', '-bf', '0', '-threads', '5', ...TAGS, '-video_track_timescale', '90000', '-movflags', '+faststart', '-progress', 'pipe:1', tmp], {
            signal, onOut: (b) => { buf = (buf + b).slice(-400); const m = [...buf.matchAll(/out_time_us=(\d+)/g)].pop(); if (m) info.progress = Math.min(0.99, +m[1] / 1e6 / r.duration!); },
          });
          renameSync(tmp, derived(id, 'proxy.mp4')); info.proxy = true; save();
        });
        if (!info.strip) await quick.run(async () => {
          const d = r.duration!, count = Math.min(240, Math.max(1, Math.ceil(d / 0.5))), interval = d / count, cols = 20;
          const h = 72, w = Math.max(24, Math.round((h * meta.w) / meta.h / 2) * 2);
          await ffmpeg([...input(derived(id, 'proxy.mp4')), '-vf', `fps=${1 / interval}:start_time=0:round=up,scale=${w}:${h},tile=${cols}x${Math.ceil(count / cols)}`, '-frames:v', '1', '-q:v', '5', '-update', '1', derived(id, 'strip.jpg')], { signal });
          info.strip = { interval, count, cols, w, h };
        });
      }
      await sound;
    }
    info.status = 'ready'; info.progress = 1;
  } catch (e) {
    if (signal.aborted) return;
    console.error(`Preparing ${id} failed:`, (e as Error).message);
    info.status = 'failed';
  } finally { aborts.delete(id); }
  save(); if (info.status === 'ready') infos.delete(id);
}

const making = new Map<string, Promise<string>>();
/** The decoded sound of a file (48 kHz, stereo, 16 bit) after speed and effects. */
export function soundFile(id: string, key: string): Promise<string> {
  const file = derived(id, `sound-${key}.pcm`);
  if (existsSync(file)) return Promise.resolve(file);
  const chain = audioChain(key); if (!chain) return Promise.reject(new Unusable('This sound effect does not exist.'));
  let p = making.get(file);
  if (!p) {
    p = (async () => {
      const tmp = `${file}.${newId()}.tmp`; mkdirSync(derived(id), { recursive: true });
      try { await ffmpeg([...input(mediaFile(id)), '-map', '0:a:0', '-vn', '-af', chain, '-ac', '2', '-ar', '48000', '-f', 's16le', tmp]); renameSync(tmp, file); }
      catch (e) { rmSync(tmp, { force: true }); throw e; }
      return file;
    })().finally(() => making.delete(file));
    making.set(file, p);
  }
  return p;
}

export const PEAKS = 100;
async function peaks(id: string) {
  const file = derived(id, 'peaks.bin'); if (existsSync(file)) return;
  const step = (48000 / PEAKS) * 2, n = Math.ceil(statSync(derived(id, 'sound-base.pcm')).size / 2 / step), out = Buffer.alloc(n * 2);
  let i = 0, max = 0, sum = 0, k = 0, carry: Buffer | null = null;
  const flush = () => { out[k * 2] = Math.min(255, Math.round((max / 32768) * 255)); out[k * 2 + 1] = Math.min(255, Math.round(Math.sqrt(sum / Math.max(1, i)) / 32768 * 255)); k++; i = max = sum = 0; };
  for await (let b of createReadStream(derived(id, 'sound-base.pcm'), { highWaterMark: 1 << 19 }) as AsyncIterable<Buffer>) {
    if (carry) { b = Buffer.concat([carry, b]); carry = null; }
    if (b.length & 1) { carry = b.subarray(b.length - 1); b = b.subarray(0, b.length - 1); }
    const s = b.byteOffset & 1 ? new Int16Array(new Uint8Array(b).buffer) : new Int16Array(b.buffer, b.byteOffset, b.length >> 1);
    for (let q = 0; q < s.length; q++) { const x = s[q], a = x < 0 ? -x : x; if (a > max) max = a; sum += x * x; if (++i === step) flush(); }
  }
  if (i) flush();
  writeFileSync(file + '.tmp', out.subarray(0, k * 2)); renameSync(file + '.tmp', file);
}

/** Makes a new media item that plays a part of a video or sound backwards. */
export async function reverse(id: string, from: number, to: number): Promise<Media> {
  const r = getRow(id)!; const work = join(dir.tmp, newId()); mkdirSync(work);
  try {
    const len = Math.min(to, r.duration!) - from, step = 4, parts: string[] = [], meta = JSON.parse(r.meta) as VideoMeta;
    const v = r.type === 'video', W = v ? Math.round(meta.w / 2) * 2 : 0, H = v ? Math.round(meta.h / 2) * 2 : 0, fps = v ? Math.min(120, Math.max(1, Math.round(meta.fps * 100) / 100)) : 30;
    const n = Math.max(1, Math.ceil(len / step));
    for (let i = 0; i < n; i++) { // short pieces: reversing needs all pictures in memory
      const a = from + i * step, d = Math.min(step, len - i * step), out = join(work, `${String(i).padStart(5, '0')}.mkv`);
      await heavy.run(() => ffmpeg(['-ss', String(a), '-t', String(d), ...input(mediaFile(id)),
        ...(v ? ['-map', '0:V:0', '-vf', `fps=${fps}:start_time=0,${look(meta, W, H, { hdrFile: hdrFile(meta.hdr), rgb: false })},reverse`, '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '15', ...TAGS] : ['-vn']),
        ...(r.hasAudio ? ['-map', '0:a:0', '-af', `aresample=48000:async=1:first_pts=0,apad=whole_dur=${d},atrim=0:${d},areverse`, '-c:a', 'pcm_s16le', '-ac', '2'] : ['-an']), out]));
      parts.unshift(`file '${out.replace(/'/g, "'\\''")}'`);
    }
    writeFileSync(join(work, 'list.txt'), parts.join('\n'));
    const out = join(work, v ? 'reversed.mp4' : 'reversed.wav');
    await ffmpeg(['-f', 'concat', '-safe', '0', '-i', join(work, 'list.txt'), ...(v ? ['-c:v', 'copy', '-c:a', 'aac', '-b:a', '256k', '-movflags', '+faststart'] : ['-c:a', 'pcm_s16le']), out]);
    return await ingest(out, r.name.replace(/(\.[^.]*)?$/, ` (reversed)${v ? '.mp4' : '.wav'}`));
  } finally { rmSync(work, { recursive: true, force: true }); }
}

/** Makes a new image from one moment of a video, in full quality. */
export async function freeze(id: string, t: number): Promise<Media> {
  const r = getRow(id)!, meta = JSON.parse(r.meta) as VideoMeta, out = join(dir.tmp, `${newId()}.png`), at = Math.max(0, Math.min(t, r.duration! - 0.01));
  try {
    const pre = Math.min(at, 1), vf = `select='lte(t,${pre + 0.002})',` + look(meta, meta.w, meta.h, { hdrFile: hdrFile(meta.hdr), rgb: true });
    const one = (from: number, f: string) => ffmpeg(['-ss', String(from), ...input(mediaFile(id)), '-map', '0:V:0', '-t', '1.2', '-vf', f, '-fps_mode', 'passthrough', '-update', '1', '-pix_fmt', 'rgb24', out]);
    await one(at - pre, vf); if (!existsSync(out)) await one(Math.max(0, at - 5), look(meta, meta.w, meta.h, { hdrFile: hdrFile(meta.hdr), rgb: true }) );
    return await ingest(out, r.name.replace(/(\.[^.]*)?$/, ` (still ${at.toFixed(2)}s).png`));
  } finally { rmSync(out, { force: true }); }
}

export function remove(id: string): 'gone' | 'used' | 'ok' {
  const res = tx(() => { if (!getRow(id)) return 'gone' as const; if (Q.used.get(id)) return 'used' as const; Q.del.run(id); return 'ok' as const; });
  if (res === 'ok') { aborts.get(id)?.abort(); infos.delete(id); sweep(); }
  return res;
}

/** Deletes files of removed media once no running export needs them. */
export function sweep() {
  const rows = db.prepare(`SELECT id FROM media m WHERE deleted=1 AND NOT EXISTS(SELECT 1 FROM export_media x JOIN exports e ON e.id=x.exportId WHERE x.mediaId=m.id AND e.status IN('queued','running'))`).all() as { id: string }[];
  for (const { id } of rows) {
    rmSync(mediaFile(id), { force: true }); rmSync(derived(id), { recursive: true, force: true });
    db.prepare('DELETE FROM media WHERE id=?').run(id);
  }
}

/** After a start: clear leftovers, continue unfinished preparations. */
export function resume() {
  for (const f of readdirSync(dir.tmp)) rmSync(join(dir.tmp, f), { recursive: true, force: true });
  sweep();
  const known = new Set((db.prepare('SELECT id FROM media').all() as { id: string }[]).map((r) => r.id));
  // a file whose database entry was never written belongs to an upload that was never confirmed
  for (const d of [dir.media, dir.derived]) for (const f of readdirSync(d)) if (/^[0-9a-f-]{36}$/.test(f) && !known.has(f)) rmSync(join(d, f), { recursive: true, force: true });
  for (const r of listRows()) if ((JSON.parse(r.info) as Info).status !== 'ready') void prepare(r.id);
}
