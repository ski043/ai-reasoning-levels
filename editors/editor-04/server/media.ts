import fs from 'node:fs'
import fsp from 'node:fs/promises'
import path from 'node:path'
import { createCanvas, loadImage } from '@napi-rs/canvas'
import { RATE } from '../shared/audio.ts'
import type { MediaItem } from '../shared/types.ts'
import { CORES, dirs } from './config.ts'
import { media, newId, type MediaInternal, type MediaRow } from './db.ts'
import { Limit, runTool, ToolError } from './ff.ts'
import { DEINTERLACE, forgetTimes, mediaDir, pcmPath, sourcePath, steadyFrames } from './source.ts'

/** An upload that is not a usable file. The message is for people. */
export class BadFile extends Error {}

// Formats that only hold media. Playlists and scripts could point at other files, so they stay out.
const FORMATS = 'mov,mp4,m4a,3gp,3g2,mj2,matroska,webm,avi,mpegts,mpeg,mpegvideo,mpegtsraw,flv,asf,ogg,wav,w64,caf,aiff,au,mp3,flac,aac,ac3,eac3,amr,ape,wv,tta,dts,gif,apng,mxf,dv,h264,hevc,av1,obu,ivf,m4v,nut,rm,bink,smk,webm_dash_manifest,image2,png_pipe,jpeg_pipe,webp_pipe,webp_anim,bmp_pipe,tiff_pipe,psd_pipe,jpegxl_pipe,jpegxl_anim,exr_pipe,dds_pipe,tga_pipe,pam_pipe,pgm_pipe,ppm_pipe,qoi_pipe,hdr_pipe,ico,sun_pipe,sgi_pipe,pcx_pipe,j2k_pipe,jpegls_pipe,heif,avif'
const STILLS = /(_pipe|^image2|^ico$|^heif|^avif)/
const STEADY = [23.976, 24, 25, 29.97, 30, 48, 50, 59.94, 60, 100, 119.88, 120, 240]

const probing = new Limit(Math.max(2, Math.floor(CORES / 3)))
const frac = (s: unknown): number => { const [a, b] = String(s ?? '').split('/').map(Number); return a > 0 ? (b > 0 ? a / b : b === undefined ? a : 0) : 0 }
const snapRate = (f: number) => { const x = STEADY.reduce((a, b) => (Math.abs(b - f) < Math.abs(a - f) ? b : a)); return Math.abs(x - f) / x < 0.011 ? x : f }
const even = (n: number) => Math.max(2, Math.round(n / 2) * 2)
export const rateText = (f: number) => { const n = Math.ceil(f); return Math.abs(f - (n * 1000) / 1001) < 0.006 && Math.abs(f - Math.round(f)) > 1e-3 ? `${n * 1000}/1001` : String(Math.round(f * 1000) / 1000) }

async function json(file: string): Promise<any> {
  const { out } = await runTool('ffprobe', ['-v', 'error', '-protocol_whitelist', 'file', '-format_whitelist', FORMATS, '-show_format', '-show_streams', '-of', 'json', file], { timeout: 60_000 })
  return JSON.parse(out.toString() || '{}')
}

interface Scan { times: Float64Array; end: number; hasTimes: boolean }
/** Reads the time of every frame. This also finds files that stop too early. */
async function scan(file: string, video: number, audio: number, start: number): Promise<Scan> {
  const pts: number[] = []
  let end = 0, left = '', missing = 0
  await runTool('ffprobe', ['-v', 'error', '-show_entries', 'packet=stream_index,pts_time,dts_time,duration_time,flags', '-of', 'csv=p=0', file], {
    timeout: 600_000,
    onData(b) {
      const lines = (left + b.toString('latin1')).split('\n')
      left = lines.pop() as string
      for (const line of lines) {
        const [si, p, d, dur, fl] = line.split(',')
        const i = Number(si)
        if ((i !== video && i !== audio) || (fl && fl[2] === 'D')) continue
        let t = Number(p)
        if (!Number.isFinite(t)) { if (i === video) missing++; t = Number(d); if (!Number.isFinite(t)) continue }
        t -= start
        const e = t + (Number(dur) || 0)
        if (e > end) end = e
        if (i === video) pts.push(t)
      }
    },
  }).catch((e) => { if (!pts.length) throw e })
  const times = Float64Array.from(pts).sort()
  return { times, end, hasTimes: missing <= pts.length * 0.1 }
}

function fastestRate(times: Float64Array, avg: number): number {
  if (times.length < 3) return avg || 30
  const gaps: number[] = []
  for (let i = 1; i < times.length; i++) { const g = times[i] - times[i - 1]; if (g > 0.0005) gaps.push(g) }
  if (!gaps.length) return avg || 30
  gaps.sort((a, b) => a - b)
  const quick = 1 / gaps[Math.floor(gaps.length * 0.1)]
  // A steady file: trust its average. Otherwise follow its fast parts.
  const mean = (times.length - 1) / (times[times.length - 1] - times[0]), usual = avg > 0 && avg < quick * 1.3 ? avg : mean
  return quick < usual * 1.15 ? usual : quick
}

const isSvg = (head: string) => /^\s*(<\?xml[^>]*>\s*)?(<!--[\s\S]*?-->\s*)*(<!DOCTYPE svg[^>]*>\s*)?<svg[\s>]/i.test(head)

/** Gives an SVG that names no size the size of its drawing area. */
function sizedSvg(svg: string): string {
  const tag = /<svg\b[^>]*>/i.exec(svg)?.[0] ?? '', attr = (k: string) => new RegExp(`\\s${k}\\s*=\\s*["']([^"']*)["']`, 'i').exec(tag)?.[1].trim() ?? ''
  const box = attr('viewBox').split(/[\s,]+/).map(Number), size = ['width', 'height'].map((k) => (attr(k).endsWith('%') ? 0 : Number.parseFloat(attr(k)) || 0))
  if ((size[0] > 0 && size[1] > 0) || box.length !== 4 || !(box[2] > 0 && box[3] > 0)) return svg
  const k = size[0] > 0 ? size[0] / box[2] : size[1] > 0 ? size[1] / box[3] : 1
  return svg.replace(tag, () => tag.replace(/\s(width|height)\s*=\s*("[^"]*"|'[^']*')/gi, '').replace(/<svg\b/i, `<svg width="${box[2] * k}" height="${box[3] * k}"`))
}

/** WebP files that move. ffmpeg cannot read them, so their first picture is used. */
const isMovingWebp = (b: Buffer) => b.length > 20 && b.toString('latin1', 0, 4) === 'RIFF' && b.toString('latin1', 8, 16) === 'WEBPVP8X' && (b[20] & 2) > 0

// Camcorder, TV and DVD files have no index: a search in them ends somewhere near the right picture.
// AVI has one, but does not say when a picture is shown.
const LOOSE = /^(mpegts|mpegtsraw|mpeg|mpegvideo|h264|hevc|m4v|av1|obu|avi)$/
/** Puts the same streams into a file that can be searched exactly. Returns null if that does not work. */
async function rewrap(src: string, out: string, v: any, a: any, avi: boolean): Promise<{ info: any; scan: Scan; start: number } | null> {
  const as = (picture: string[], sound: string) => (v ? [...picture, '-c:a', sound] : ['-c:a', sound])
  const same = ['-c:v', 'copy', ...(v?.codec_name === 'mpeg4' && avi ? ['-bsf:v', 'mpeg4_unpack_bframes'] : [])]
  const ways = [as(same, 'copy'), as(same, 'flac'), ...(v && !avi ? [as(['-c:v', 'libx264', '-preset', 'veryfast', '-crf', '14'], 'flac')] : [])]
  const all = v && avi ? (await scan(src, v.index, -1, 0).catch(() => null))?.times.length ?? 0 : 0
  for (const way of ways) {
    try {
      await runTool('ffmpeg', ['-v', 'error', '-nostdin', '-fflags', '+genpts', '-i', src, ...(v ? ['-map', `0:${v.index}`] : []), ...(a ? ['-map', `0:${a.index}`] : []), ...way, '-max_muxing_queue_size', '9999', '-f', 'matroska', '-y', out], { timeout: 1_800_000 })
      const info = await json(out), start = Number(info.format?.start_time) || 0
      if ((info.streams ?? []).length !== (v ? 1 : 0) + (a ? 1 : 0)) continue
      const s = await scan(out, v ? 0 : -1, a ? (v ? 1 : 0) : -1, start)
      if (s.end > 0 && (!v || (s.times.length >= Math.max(1, all * 0.99) && s.hasTimes))) return { info, scan: s, start }
    } catch { /* try the next way */ }
  }
  await fsp.rm(out, { force: true })
  return null
}

/** Checks an uploaded file and moves it into the library. */
export const ingest = (tmp: string, name: string): Promise<MediaRow> => probing.run(async () => {
  const id = newId()
  const size = (await fsp.stat(tmp)).size
  if (!size) throw new BadFile('The file is empty.')
  const fh = await fsp.open(tmp), hb = Buffer.alloc(4096)
  const { bytesRead } = await fh.read(hb, 0, 4096, 0)
  await fh.close()
  const work = path.join(dirs.tmp, `in-${id}`)
  await fsp.mkdir(work, { recursive: true })
  try {
    let src = tmp, raster: MediaInternal['raster'], natural: [number, number] | null = null, big: [number, number] | undefined
    if (isMovingWebp(hb.subarray(0, bytesRead))) {
      try {
        const img = await loadImage(await fsp.readFile(tmp)), c = createCanvas(img.width, img.height)
        c.getContext('2d').drawImage(img, 0, 0)
        src = path.join(work, 'raster.png'); raster = 'webp'
        await fsp.writeFile(src, c.toBuffer('image/png'))
      } catch { throw new BadFile('This image could not be read.') }
    } else if (isSvg(hb.subarray(0, bytesRead).toString('utf8'))) {
      if (size > 20 * 1024 ** 2) throw new BadFile('This SVG is too large.')
      try {
        const img = await loadImage(Buffer.from(sizedSvg(await fsp.readFile(tmp, 'utf8')))), k = 3072 / Math.max(img.width, img.height)
        const c = createCanvas(Math.max(1, Math.round(img.width * k)), Math.max(1, Math.round(img.height * k)))
        c.getContext('2d').drawImage(img, 0, 0, c.width, c.height)
        src = path.join(work, 'raster.png'); raster = 'svg'
        natural = [Math.max(1, Math.round(img.width)), Math.max(1, Math.round(img.height))]; big = [c.width, c.height]
        await fsp.writeFile(src, c.toBuffer('image/png'))
      } catch { throw new BadFile('This SVG could not be read.') }
    }
    let info: any
    try { info = await json(src) } catch { throw new BadFile('This file is not a video, sound, or image that can be used. It may be damaged.') }
    const streams: any[] = info.streams ?? []
    let fmt = info.format ?? {}
    const v = streams.filter((s) => s.codec_type === 'video' && !s.disposition?.attached_pic && s.codec_name && s.codec_name !== 'unknown' && s.width > 0).sort((a, b) => (b.disposition?.default ?? 0) - (a.disposition?.default ?? 0))[0]
    const a = streams.filter((s) => s.codec_type === 'audio' && s.codec_name && s.codec_name !== 'unknown' && s.codec_name !== 'none' && Number(s.channels) > 0).sort((x, y) => (y.disposition?.default ?? 0) - (x.disposition?.default ?? 0))[0]
    if (!v && !a) throw new BadFile('There is no picture and no sound in this file.')
    const fromFfmpeg = /Lavf/.test(String(fmt.tags?.encoder ?? fmt.tags?.ENCODER ?? ''))
    const fname = String(fmt.format_name ?? ''), brand = String(fmt.tags?.major_brand ?? '')

    let still = !!v && !a && (STILLS.test(fname) || /^(heic|heix|avif|mif1|msf1)$/.test(brand.trim()))
    let s: Scan = { times: new Float64Array(0), end: 0, hasTimes: false }, copied = false
    if (LOOSE.test(fname)) {
      const r = await rewrap(tmp, path.join(work, 'clean.mkv'), v, a, fname === 'avi')
      if (r) { src = path.join(work, 'clean.mkv'); s = r.scan; copied = true; fmt = r.info.format; if (v) { v.index = 0; v.avg_frame_rate = r.info.streams[0].avg_frame_rate } if (a) a.index = v ? 1 : 0 }
    }
    const start = Number(fmt.start_time) || 0
    const declared = Number(fmt.duration) > 0 ? Number(fmt.duration) : 0
    if (v && !still && !copied) {
      try { s = await scan(src, v.index, a?.index ?? -1, start) } catch { throw new BadFile('This video is damaged and cannot be read.') }
      if (!a && s.times.length <= 1 && /gif|apng|webp|jpegxl/.test(fname)) still = true
      if (!s.times.length && !a) throw new BadFile('There are no pictures in this video.')
    }

    const internal: MediaInternal = { start, matrix: 'bt709', hdr: false, alpha: false, srcFps: 30, still, raster, size: big, work: copied ? 'clean.mkv' : undefined, interlaced: /^(tt|bb|tb|bt)$/.test(String(v?.field_order ?? '')) || v?.codec_name === 'dvvideo' || undefined, video: v ? v.index : -1, audio: a ? a.index : -1 }
    let row: MediaRow
    if (v) {
      const rot = Math.round(Number((v.side_data_list ?? []).find((x: any) => x.rotation !== undefined)?.rotation ?? 0))
      let sar = frac(String(v.sample_aspect_ratio ?? '').replace(':', '/')) || 1
      if (sar < 0.1 || sar > 10) sar = 1
      let w = Math.max(1, Math.round(v.width * sar)), h = v.height as number
      const cs = String(v.color_space ?? ''), full = fromFfmpeg
      const isRgb = cs === 'gbr' || /^(rgb|bgr|gbr|argb|abgr|0rgb|pal8|gray|mono)/.test(v.pix_fmt ?? '')
      // Files without a colour tag: ffmpeg writes them as BT.601, everybody else means BT.709 for HD.
      internal.matrix = /2020/.test(cs) ? 'bt2020' : cs === 'bt709' ? 'bt709' : /170m|470bg|601/.test(cs) ? 'bt601' : cs === 'smpte240m' ? 'smpte240m' : isRgb ? 'auto' : /^yuvj/.test(v.pix_fmt ?? '') && still ? 'bt601' : full || h < 720 ? 'bt601' : 'bt709'
      if (still && (cs === '' || cs === 'unknown') && !isRgb) internal.matrix = 'bt601'
      internal.hdr = /smpte2084|arib-std-b67/.test(String(v.color_transfer ?? ''))
      internal.alpha = /^(rgba|bgra|argb|abgr|yuva|gbrap|ya8|ya16|pal8|rgba64|bgra64)/.test(v.pix_fmt ?? '') || String(v.tags?.alpha_mode ?? v.tags?.ALPHA_MODE ?? '') === '1'
      if (internal.alpha && v.codec_name === 'vp9') internal.alphaDecoder = 'libvpx-vp9'
      if (internal.alpha && v.codec_name === 'vp8') internal.alphaDecoder = 'libvpx'

      // The real test: a picture must come out.
      const poster = path.join(work, 'poster.jpg')
      const shot = async (at: number) => {
        await runTool('ffmpeg', ['-v', 'error', ...(internal.alphaDecoder ? ['-c:v', internal.alphaDecoder] : []), ...(at ? ['-ss', String(at)] : []), '-i', src, ...(still ? [] : ['-map', `0:${v.index}`]), '-frames:v', '1', '-vf', `${internal.interlaced ? DEINTERLACE : ''}scale='min(640,iw)':-2:in_color_matrix=${internal.matrix}${internal.hdr ? ':out_primaries=bt709:out_transfer=bt709' : ''}:out_color_matrix=bt601:out_range=pc${internal.alpha ? '' : ',format=yuvj420p'}`, '-q:v', '4', '-f', 'image2', '-update', '1', '-y', poster], { timeout: 60_000 }).catch(() => {})
        return fs.existsSync(poster) && fs.statSync(poster).size > 0
      }
      const shows = (await shot(still ? 0 : Math.min(1, s.end * 0.1))) || (!still && (await shot(0)))
      if (!shows && !a) throw new BadFile('The picture in this file cannot be read. It may be damaged.')
      if (!shows) { internal.video = -1 }

      if (still) {
        // Ask the picture itself: it knows about turned photos and tiled HEIC files.
        try {
          const p = path.join(work, 'size.png')
          await runTool('ffmpeg', ['-v', 'error', '-i', src, '-frames:v', '1', '-c:v', 'png', '-compression_level', '1', '-f', 'image2', '-update', '1', '-y', p], { timeout: 90_000 })
          const b = Buffer.alloc(24), f = fs.openSync(p, 'r'); fs.readSync(f, b, 0, 24, 0); fs.closeSync(f); fs.rmSync(p)
          w = b.readUInt32BE(16); h = b.readUInt32BE(20)
        } catch { if (Math.abs(rot) % 180 === 90) [w, h] = [h, w] }
      } else if (Math.abs(rot) % 180 === 90) [w, h] = [h, w]

      if (shows) {
        const avg = frac(v.avg_frame_rate) || frac(v.r_frame_rate)
        const fps = snapRate(Math.min(240, Math.max(1, s.hasTimes ? fastestRate(s.times, avg) : avg || 30)))
        internal.srcFps = fps
        let duration: number | null = null
        if (!still) {
          duration = declared
          // Trust what is really in the file if the header promises more, or nothing.
          if (s.end > 0 && (!declared || s.end < declared - 0.5)) duration = s.end
          if (!(duration > 0)) duration = Math.max(1 / fps, s.end)
        }
        const k = Math.min(1, (still ? 2560 : 1280) / Math.max(w, h)), view = [even(w * k), even(h * k)]
        if (natural) [w, h] = natural
        const pf = Math.min(fps, 60)
        const gop = Math.max(5, Math.round(pf / 2))
        const item: Partial<MediaItem> = { hdr: internal.hdr, alpha: internal.alpha, codec: v.codec_name, previewWidth: view[0], previewHeight: view[1] }
        if (!still) Object.assign(item, { fps: pf < 10 ? 10 : pf, segFrames: gop * 4, frames: Math.max(1, Math.ceil((duration as number) * Math.max(10, pf) - 0.01)), thumbStep: (duration as number) < 40 ? 0.5 : (duration as number) < 1500 ? 1 : 3 })
        row = { id, name, type: still ? 'image' : 'video', duration: duration && Math.round(duration * 1e6) / 1e6, width: w, height: h, hasAudio: !!a, size, internal, deleted: false, createdAt: new Date().toISOString(), ...item }
        if (s.hasTimes && s.times.length) await fsp.writeFile(path.join(work, 'frames.idx'), new Uint8Array(s.times.buffer))
      } else row = sound()
    } else row = sound()

    function sound(): MediaRow { return { id, name, type: 'audio', duration: declared || s.end || null, width: null, height: null, hasAudio: true, size, internal: { ...internal, still: false, video: -1 }, deleted: false, createdAt: new Date().toISOString(), codec: a.codec_name } }

    await place(tmp, path.join(work, 'original'))
    if (row.type === 'audio') {
      // Read sounds completely now: many carry no length, or a wrong one.
      const n = await makeSound(row, copied ? src : path.join(work, 'original'), work).catch(() => 0)
      if (!n) throw new BadFile('The sound in this file cannot be read. It may be damaged.')
      const real = n / RATE
      if (!row.duration || Math.abs(real - row.duration) > Math.max(0.3, row.duration * 0.01)) row.duration = Math.round(real * 1e6) / 1e6
    }
    for (const f of await fsp.readdir(work)) await sync(path.join(work, f))
    await fsp.rename(work, mediaDir(id))
    await sync(dirs.media)
    media.insert(row)
    prepare(row)
    return row
  } finally {
    await fsp.rm(work, { recursive: true, force: true }).catch(() => {})
  }
})

async function place(from: string, to: string) { await fsp.rename(from, to) }
async function sync(p: string) { const f = await fsp.open(p, 'r'); try { await f.sync() } catch { /* folders cannot be synced everywhere */ } finally { await f.close() } }

// ---------------------------------------------------------------- sound

export const PEAKS = 100                                     // pairs (peak, loudness) in a second

/** Writes the whole sound as 48 kHz stereo, plus the data for sound waves. Returns the number of samples. */
async function makeSound(m: MediaRow, src: string, dir: string, live?: { bytes: number }): Promise<number> {
  const part = path.join(dir, 'sound.part'), out = fs.createWriteStream(part)
  const peaks: number[] = []
  const per = RATE / PEAKS
  let bytes = 0, left: Buffer = Buffer.alloc(0), count = 0, peak = 0, power = 0
  const done = new Promise<void>((ok, no) => { out.on('finish', ok); out.on('error', no) })
  done.catch(() => {})
  await runTool('ffmpeg', ['-v', 'error', '-i', src, '-map', `0:${m.internal.audio}`, '-vn', '-sn', '-dn', '-af', 'aresample=48000:async=1:first_pts=0,aformat=sample_fmts=s16:channel_layouts=stereo', '-f', 's16le', '-ac', '2', '-ar', '48000', 'pipe:1'], {
    onData(b) {
      out.write(b)
      bytes += b.length
      if (live) live.bytes = out.bytesWritten
      const all = left.length ? Buffer.concat([left, b]) : b, n = all.length >> 2
      const x = all.byteOffset % 2 ? new Int16Array(new Uint8Array(all.subarray(0, n * 4)).buffer) : new Int16Array(all.buffer, all.byteOffset, n * 2)
      for (let i = 0; i < n; i++) {
        const l = Math.abs(x[i * 2]), r = Math.abs(x[i * 2 + 1]), v = l > r ? l : r
        if (v > peak) peak = v
        power += v * v
        if (++count === per) { peaks.push(peak, Math.sqrt(power / per)); count = 0; peak = 0; power = 0 }
      }
      left = Buffer.from(all.subarray(n * 4))
    },
  }).catch((e) => { if (!bytes) { out.destroy(); throw e } })  // keep what could be read from a damaged file
  if (count) peaks.push(peak, Math.sqrt(power / count))
  out.end()
  await done
  await fsp.writeFile(path.join(dir, 'peaks.bin'), Uint8Array.from(peaks, (v) => Math.min(255, Math.round(Math.sqrt(v / 32768) * 255))))
  await fsp.rename(part, path.join(dir, 'sound.pcm'))
  return bytes >> 2
}

const sounds = new Map<string, { bytes: number; done: Promise<void> }>()
const soundLimit = new Limit(3)

/** Makes sure the sound of a file is ready to be mixed. */
export function ensureSound(m: MediaRow): Promise<void> {
  if (!m.hasAudio || fs.existsSync(pcmPath(m.id))) return Promise.resolve()
  let job = sounds.get(m.id)
  if (!job) {
    const live = { bytes: 0, done: Promise.resolve() }
    live.done = soundLimit.run(() => makeSound(m, sourcePath(m), mediaDir(m.id), live)).then(() => {}, async () => {
      // The sound cannot be read at all: treat it as silence instead of failing every export.
      if (fs.existsSync(mediaDir(m.id))) { await fsp.writeFile(path.join(mediaDir(m.id), 'peaks.bin'), ''); await fsp.writeFile(pcmPath(m.id), '') }
    }).finally(() => sounds.delete(m.id))
    job = live
    sounds.set(m.id, job)
  }
  return job.done
}

/** 16-bit stereo samples. Waits if that part of the file is still being read. */
export async function readSound(m: MediaRow, from: number, n: number): Promise<Buffer> {
  if (!m.hasAudio) return Buffer.alloc(0)
  let file = pcmPath(m.id)
  if (!fs.existsSync(file)) {
    ensureSound(m)
    const job = sounds.get(m.id)
    if (job) {
      const until = Date.now() + 20_000
      let over = false
      job.done.then(() => { over = true })
      while (!over && job.bytes < (from + n) * 4 && Date.now() < until) await new Promise((r) => setTimeout(r, 40))
      if (!over) file = path.join(mediaDir(m.id), 'sound.part')
    }
  }
  const f = await fsp.open(file).catch(() => null)
  if (!f) return Buffer.alloc(0)
  try { const b = Buffer.alloc(n * 4), { bytesRead } = await f.read(b, 0, b.length, from * 4); return b.subarray(0, bytesRead - (bytesRead % 4)) } finally { await f.close() }
}

// ---------------------------------------------------------------- preview

/** One piece: [count][length × 2 + key]…, then the frames. */
function packPiece(frames: { data: Buffer; key: boolean }[]): Buffer {
  const head = Buffer.alloc(4 + frames.length * 4)
  head.writeUInt32LE(frames.length, 0)
  frames.forEach((f, i) => head.writeUInt32LE(f.data.length * 2 + (f.key ? 1 : 0), 4 + i * 4))
  return Buffer.concat([head, ...frames.map((f) => f.data)])
}
const AUD = Buffer.from([0, 0, 1, 9]), IDR = Buffer.from([0, 0, 1, 0x65])
const accessUnit = (b: Buffer) => ({ data: b, key: b.indexOf(IDR) >= 0 })

/** Cuts a raw H.264 stream into frames. */
class H264Cutter {
  private rest: Buffer = Buffer.alloc(0)
  push(b: Buffer): Buffer[] {
    const all = this.rest.length ? Buffer.concat([this.rest, b]) : b, out: Buffer[] = []
    let start = 0, i = all.indexOf(AUD, 4)
    while (i >= 0) { const cut = all[i - 1] === 0 ? i - 1 : i; if (cut > start) out.push(Buffer.from(all.subarray(start, cut))); start = cut; i = all.indexOf(AUD, i + 4) }
    this.rest = Buffer.from(all.subarray(start))
    return out
  }
  end(): Buffer[] { return this.rest.length ? [this.rest] : [] }
}
function cutImages(b: Buffer, png: boolean): Buffer[] {
  const sig = png ? Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]) : Buffer.from([0xff, 0xd8, 0xff]), out: Buffer[] = []
  let at = 0
  while (at < b.length) { const n = b.indexOf(sig, at + 8); out.push(b.subarray(at, n < 0 ? b.length : n)); if (n < 0) break; at = n }
  return out
}

const X264 = (fps: number) => { const gop = Math.max(5, Math.round(Math.min(fps, 60) / 2)); return ['-c:v', 'libx264', '-preset', 'veryfast', '-crf', '21', '-bf', '0', '-refs', '1', '-g', String(gop), '-keyint_min', String(gop), '-sc_threshold', '0', '-profile:v', 'high', '-x264-params', 'aud=1', '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709', '-color_range', 'tv', '-f', 'h264'] }

export type PieceKind = 'h264' | 'img'
// A JPEG always holds full range BT.601.
const JPEG = ',scale=in_color_matrix=bt709:in_range=tv:out_color_matrix=bt601:out_range=pc:flags=bicubic+accurate_rnd,format=yuvj420p'
const pieceName = (m: MediaItem, k: number, kind: PieceKind) => path.join(mediaDir(m.id), 'preview', `${kind}-${k}.bin`)
export const pieceCount = (m: MediaItem) => Math.ceil((m.frames ?? 0) / (m.segFrames ?? 1))
const pieces = new Map<string, Promise<Buffer>>()
const pieceLimit = new Limit(Math.max(3, Math.floor(CORES / 2)))

async function save(file: string, b: Buffer | Uint8Array) {
  await fsp.mkdir(path.dirname(file), { recursive: true })
  const t = `${file}.${newId()}.tmp`
  await fsp.writeFile(t, b)
  await fsp.rename(t, file)
}

/** A few seconds of a video for the editor. Made on demand, so a new file can be used at once. */
export async function previewPiece(m: MediaRow, k: number, kind: PieceKind): Promise<Buffer> {
  const file = pieceName(m, k, kind)
  const have = await fsp.readFile(file).catch(() => null)
  if (have) return have
  const key = file
  let job = pieces.get(key)
  if (!job) {
    job = pieceLimit.run(async () => {
      const fps = m.fps as number, n = m.segFrames as number, t0 = (k * n) / exact(fps)
      const count = Math.min(n, (m.frames as number) - k * n)
      let w = m.previewWidth as number, h = m.previewHeight as number
      if (kind === 'img') { const q = Math.min(1, 640 / Math.max(w, h)); w = even(w * q); h = even(h * q) }
      const png = kind === 'img' && m.internal.alpha
      const steady = steadyFrames(m, t0, rateText(fps), w, h, png ? 'rgba' : 'yuv420p'), input = steady.input, filter = kind === 'img' && !png ? steady.filter + JPEG : steady.filter
      const { out } = await runTool('ffmpeg', ['-v', 'error', ...input, '-map', `0:${m.internal.video}`, '-an', '-sn', '-vf', filter, '-frames:v', String(count), ...(kind === 'h264' ? X264(fps) : png ? ['-c:v', 'png', '-compression_level', '3', '-f', 'image2pipe'] : ['-c:v', 'mjpeg', '-q:v', '5', '-color_range', 'pc', '-strict', '-1', '-f', 'image2pipe']), 'pipe:1'], { timeout: 120_000 }).catch((e: ToolError) => ({ out: Buffer.alloc(0), err: e.message }))
      let frames: { data: Buffer; key: boolean }[]
      if (kind === 'h264') { const c = new H264Cutter(); frames = [...c.push(out), ...c.end()].map(accessUnit) } else frames = out.length ? cutImages(out, png).map((data) => ({ data, key: true })) : []
      const b = packPiece(frames)
      if (frames.length && media.any(m.id) && !media.any(m.id)?.deleted) await save(file, b)
      return b
    }, 1).finally(() => pieces.delete(key))
    pieces.set(key, job)
  }
  return job
}
const exact = (f: number) => { const [a, b] = rateText(f).split('/').map(Number); return b ? a / b : a }

const thumbDir = (id: string) => path.join(mediaDir(id), 'thumbs')
export const THUMB_H = 108
const thumbs = new Map<string, Promise<void>>()
const thumbLimit = new Limit(4)
export const thumbFile = (m: MediaRow, n: number) => path.join(thumbDir(m.id), `${String(n + 1).padStart(6, '0')}.jpg`)

/** A small picture of the video at n × thumbStep. */
export async function ensureThumb(m: MediaRow, n: number): Promise<string> {
  const file = thumbFile(m, n)
  if (fs.existsSync(file)) return file
  let job = thumbs.get(file)
  if (!job) {
    job = thumbLimit.run(async () => {
      if (fs.existsSync(file)) return
      await fsp.mkdir(thumbDir(m.id), { recursive: true })
      const t = Math.min(n * (m.thumbStep as number), Math.max(0, (m.duration as number) - 0.05))
      const w = even((THUMB_H * (m.width as number)) / (m.height as number)), { input, filter } = steadyFrames(m, t, '10', w, THUMB_H, 'yuv420p')
      const tmp = `${file}.${newId()}.tmp`
      await runTool('ffmpeg', ['-v', 'error', ...input, '-map', `0:${m.internal.video}`, '-an', '-vf', filter + JPEG, '-frames:v', '1', '-q:v', '5', '-strict', '-1', '-f', 'image2', '-update', '1', '-y', tmp], { timeout: 60_000 })
      if (fs.existsSync(tmp)) await fsp.rename(tmp, file)
    }).catch(() => {}).finally(() => thumbs.delete(file))
    thumbs.set(file, job)
  }
  await job
  return fs.existsSync(file) ? file : path.join(mediaDir(m.id), 'poster.jpg')
}

/** An image as the editor shows it: upright and not larger than needed. */
export async function previewImage(m: MediaRow): Promise<string> {
  const file = path.join(mediaDir(m.id), m.internal.alpha ? 'view.png' : 'view.jpg')
  if (fs.existsSync(file)) return file
  let job = thumbs.get(file)
  if (!job) {
    job = (async () => {
      const { input, filter } = steadyFrames(m, 0, '1', m.previewWidth as number, m.previewHeight as number, m.internal.alpha ? 'rgba' : 'yuv444p')
      const ext = path.extname(file), tmp = file.replace(ext, `.${newId()}${ext}`)
      await runTool('ffmpeg', ['-v', 'error', ...input, '-frames:v', '1', '-vf', m.internal.alpha ? filter : `scale=${m.previewWidth}:${m.previewHeight}:in_color_matrix=${m.internal.matrix}${m.internal.hdr ? ':out_primaries=bt709:out_transfer=bt709' : ''}:out_color_matrix=bt601:out_range=pc,format=yuvj444p`, ...(m.internal.alpha ? [] : ['-q:v', '2']), '-update', '1', '-y', tmp], { timeout: 90_000 })
      await fsp.rename(tmp, file)
    })().finally(() => thumbs.delete(file))
    thumbs.set(file, job)
  }
  await job
  return file
}

// ---------------------------------------------------------------- background work

const progress = new Map<string, number>()
const passLimit = new Limit(2)
const stops = new Map<string, AbortController>()

export function prepState(m: MediaRow): NonNullable<MediaItem['prep']> {
  const dir = mediaDir(m.id)
  return { audio: !m.hasAudio || fs.existsSync(path.join(dir, 'sound.pcm')), preview: m.type !== 'video' || fs.existsSync(path.join(dir, 'preview.done')) ? 1 : Math.min(0.99, progress.get(m.id) ?? 0) }
}

/** Makes sound, small pictures and preview pieces in the background. */
export function prepare(m: MediaRow) {
  ensureSound(m).catch(() => {})
  if (m.type === 'image') { previewImage(m).catch(() => {}); return }
  if (m.type !== 'video' || fs.existsSync(path.join(mediaDir(m.id), 'preview.done')) || stops.has(m.id)) return
  const stop = new AbortController()
  stops.set(m.id, stop)
  passLimit.run(async () => {
    if (stop.signal.aborted) return
    const n = m.segFrames as number, fps = m.fps as number, total = pieceCount(m), dir = path.join(mediaDir(m.id), 'preview')
    await fsp.mkdir(dir, { recursive: true }); await fsp.mkdir(thumbDir(m.id), { recursive: true })
    const tw = even((THUMB_H * (m.width as number)) / (m.height as number)), step = m.thumbStep as number
    let first = 0
    if (!m.internal.alpha) while (first < total && fs.existsSync(pieceName(m, first, 'h264'))) first++
    // Small pictures are made in the same pass, so begin where one of them falls on the start of a piece.
    const t0 = (first * n) / exact(fps), from = Math.ceil(t0 / step - 1e-6)
    const { input, filter } = steadyFrames(m, t0, rateText(fps), m.previewWidth as number, m.previewHeight as number, 'yuv420p')
    const graph = `[0:${m.internal.video}]${filter},split[p][s];[s]setpts=PTS-${(from * step - t0).toFixed(6)}/TB,fps=fps=${1 / step}:start_time=0:round=up,scale=${tw}:${THUMB_H}${JPEG}[t]`
    const cut = new H264Cutter()
    let k = first, frames: Buffer[] = []
    const writes: Promise<void>[] = []
    const flush = () => { const file = pieceName(m, k, 'h264'); writes.push(save(file, packPiece(frames.map(accessUnit)))); frames = []; k++; progress.set(m.id, k / total) }
    const thumbOut = ['-map', '[t]', '-q:v', '5', '-strict', '-1', '-f', 'image2', '-atomic_writing', '1', '-start_number', String(from + 1), '-y', path.join(thumbDir(m.id), '%06d.jpg')]
    const main = m.internal.alpha ? ['-map', '[p]', '-f', 'null', '-'] : ['-map', '[p]', ...X264(fps), 'pipe:1']
    try {
      await runTool('ffmpeg', ['-v', 'error', ...input, '-an', '-sn', '-filter_complex', graph, ...main, ...thumbOut], {
        nice: true, signal: stop.signal,
        onData(b) { for (const f of cut.push(b)) { frames.push(f); if (frames.length === n) flush() } },
      })
      if (!m.internal.alpha) { for (const f of cut.end()) frames.push(f); if (frames.length && k < total) flush() }
      await Promise.all(writes)
      if (!stop.signal.aborted) await save(path.join(mediaDir(m.id), 'preview.done'), Buffer.from('ok'))
    } catch (e) {
      await Promise.allSettled(writes)
      // Pieces are still made on demand when the pass cannot get through a damaged file.
      if (!stop.signal.aborted && fs.existsSync(mediaDir(m.id))) await save(path.join(mediaDir(m.id), 'preview.done'), Buffer.from(String((e as Error).message)))
    }
  }).catch(() => {}).finally(() => { stops.delete(m.id); progress.delete(m.id) })
}

/** Removes the files of deleted media that no export needs any more. */
export async function collectGarbage() {
  for (const id of media.garbage()) {
    stops.get(id)?.abort()
    await fsp.rm(mediaDir(id), { recursive: true, force: true }).catch(() => {})
    if (!fs.existsSync(mediaDir(id))) media.forget(id)
    forgetTimes(id)
  }
}
export function stopPrep(id: string) { stops.get(id)?.abort() }

/** Cleans up after a stop in the middle of work, and goes on with what was not finished. */
export async function resumeMedia() {
  for (const f of await fsp.readdir(dirs.tmp)) await fsp.rm(path.join(dirs.tmp, f), { recursive: true, force: true }).catch(() => {})
  await collectGarbage()
  const rows = media.list(), known = new Set(rows.map((m) => m.id))
  // Folders without a database entry come from an upload that never got its answer.
  for (const d of await fsp.readdir(dirs.media)) if (!known.has(d) && !media.any(d)) await fsp.rm(path.join(dirs.media, d), { recursive: true, force: true }).catch(() => {})
  for (const m of rows) prepare(m)
}
export { sourcePath }
