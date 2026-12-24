import { randomUUID } from 'node:crypto'
import { existsSync, rmSync } from 'node:fs'
import { open, writeFile } from 'node:fs/promises'
import { extname, join } from 'node:path'
import { type Asset, type MediaInfo, clamp } from '../shared/model'
import { invalid } from '../shared/validation'
import { Pool, ff, localInput, run } from './process'
import { Storage, original, publish, scratch, sidecar } from './storage'

type Stream = {
  index: number
  codec_type: string
  codec_name: string
  duration?: string
  start_time?: string
  channels?: number
  width?: number
  height?: number
  sample_aspect_ratio?: string
  avg_frame_rate?: string
  pix_fmt?: string
  color_transfer?: string
  nb_frames?: string
  disposition?: { attached_pic?: number }
  tags?: { rotate?: string; alpha_mode?: string; ALPHA_MODE?: string }
  side_data_list?: { rotation?: number }[]
}
type Probe = {
  streams: Stream[]
  format: { format_name: string; duration?: string; start_time?: string; tags?: { major_brand?: string } }
}
export const mimeTypes: Record<string, string> = {
  '.mp4': 'video/mp4',
  '.m4v': 'video/mp4',
  '.mov': 'video/quicktime',
  '.mkv': 'video/x-matroska',
  '.webm': 'video/webm',
  '.avi': 'video/x-msvideo',
  '.3gp': 'video/3gpp',
  '.mpeg': 'video/mpeg',
  '.mpg': 'video/mpeg',
  '.ts': 'video/mp2t',
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
  '.flac': 'audio/flac',
  '.m4a': 'audio/mp4',
  '.aac': 'audio/aac',
  '.ogg': 'audio/ogg',
  '.opus': 'audio/ogg',
  '.aiff': 'audio/aiff',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.bmp': 'image/bmp',
  '.avif': 'image/avif',
  '.heic': 'image/heic',
  '.tiff': 'image/tiff',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.html': 'text/html; charset=utf-8',
  '.woff2': 'font/woff2',
  '.svg': 'image/svg+xml',
  '.json': 'application/json',
  '.txt': 'text/plain; charset=utf-8',
  '.ico': 'image/x-icon',
}
function mime(name: string, probe: Probe, v: Stream | undefined, a: Stream | undefined, image: boolean) {
  const format = probe.format.format_name
  const guess = mimeTypes[extname(name).toLowerCase()]
  if (image) {
    if (guess?.startsWith('image/')) return guess
    if (v?.codec_name === 'mjpeg') return 'image/jpeg'
    return 'image/' + v?.codec_name
  }
  if (format.includes('mov'))
    return v
      ? probe.format.tags?.major_brand?.trim() === 'qt'
        ? 'video/quicktime'
        : 'video/mp4'
      : 'audio/mp4'
  if (format.includes('matroska'))
    return guess === 'video/x-matroska' ? guess : v ? 'video/webm' : 'audio/webm'
  if (guess?.startsWith('audio/') || guess?.startsWith('video/')) return guess
  if (a?.codec_name === 'mp3' && !v) return 'audio/mpeg'
  return v ? 'video/' + format : 'audio/' + format
}
function fpsOf(str: string | undefined) {
  const [num, den] = (str || '0/1').split('/').map(Number)
  return num / den || undefined
}
async function scanLength(path: string) {
  let largest = 0,
    partial = ''
  function parse(line: string) {
    const [pts, dur] = line.split(',').map(Number)
    if (Number.isFinite(pts)) largest = Math.max(largest, pts + (dur || 0))
  }
  await run(
    'ffprobe',
    [
      '-v',
      'error',
      ...localInput,
      '-show_entries',
      'packet=pts_time,duration_time',
      '-of',
      'csv=p=0',
      path,
    ],
    {
      timeout: 180000,
      onChunk: b => {
        const lines = (partial + b.toString()).split('\n')
        partial = lines.pop() || ''
        lines.forEach(parse)
      },
    },
  )
  if (partial) parse(partial)
  return largest
}
// A fast-start movie may have a perfectly decodable thumbnail and index even
// when its media payload was cut off. Check box boundaries without reading the
// entire payload or trusting a user-supplied filename.
async function checkMovie(path: string, bytes: number) {
  const file = await open(path, 'r')
  try {
    const header = Buffer.alloc(16)
    let offset = 0
    // Fragmented MP4 files may have many boxes. Keep probe work bounded.
    for (let box = 0; box < 16384 && offset + 8 <= bytes; box++) {
      const { bytesRead } = await file.read(header, 0, 16, offset)
      if (bytesRead < 8) break
      let length = header.readUInt32BE(0)
      const tag = header.toString('ascii', 4, 8)
      if (length === 0) break
      const large = length === 1
      if (large) length = bytesRead < 16 ? 0 : Number(header.readBigUInt64BE(8))
      if (length < (large ? 16 : 8) || offset + length > bytes) {
        if (['mdat', 'moof', 'moov', 'ftyp', 'meta'].includes(tag))
          throw invalid('This file is incomplete. Upload the original recording again.')
        break
      }
      offset += length
    }
  } finally {
    await file.close()
  }
}
// EXIF display transforms on still photographs are frame side data, while
// phone movies usually store the transform in the stream display matrix.
async function frameRotation(path: string) {
  const data = await run(
    'ffprobe',
    [
      '-v',
      'error',
      ...localInput,
      '-select_streams',
      'v:0',
      '-read_intervals',
      '%+#1',
      '-show_frames',
      '-show_entries',
      'frame_side_data=rotation',
      '-of',
      'json',
      path,
    ],
    { timeout: 30000 },
  )
  const frames = JSON.parse(data.toString()).frames
  return frames?.[0]?.side_data_list?.find((s: { rotation?: number }) => s.rotation != null)?.rotation || 0
}
const cover = (width: number, height: number) =>
  'scale=' +
  width +
  ':' +
  height +
  ':force_original_aspect_ratio=increase:reset_sar=1:flags=bilinear,crop=' +
  width +
  ':' +
  height +
  ',setsar=1'
export function toneMap(m: Asset) {
  if (!m.hdr) return ''
  // swscale on the target host supports perceptual transfer and primaries
  // conversion for both HLG and PQ, including a display-referred SDR output.
  return 'scale=in_color_matrix=bt2020:in_primaries=bt2020:out_color_matrix=bt709:out_transfer=bt709:out_primaries=bt709:intent=perceptual,format=rgb24,'
}
export async function inspect(
  path: string,
  id: string,
  name: string,
  bytes: number,
  poster: string,
): Promise<Asset> {
  const metadata = await run(
    'ffprobe',
    ['-v', 'error', ...localInput, '-show_format', '-show_streams', '-of', 'json', path],
    { timeout: 30000 },
  )
  const probe = JSON.parse(metadata.toString()) as Probe
  const v = probe.streams.find(
    s => s.codec_type === 'video' && !s.disposition?.attached_pic && s.width && s.height,
  )
  const a = probe.streams.find(s => s.codec_type === 'audio' && s.channels)
  if (!v && !a) throw invalid('No playable picture or audio was found.')
  const fmt = probe.format.format_name
  if (fmt.includes('mov')) await checkMovie(path, bytes)
  const brand = probe.format.tags?.major_brand?.trim()
  const image =
    !!v &&
    !a &&
    (fmt.endsWith('_pipe') ||
      fmt === 'ico' ||
      (fmt === 'gif' && v.nb_frames === '1') ||
      (fmt === 'mjpeg' && !probe.format.duration && /\.jpe?g$/i.test(name)) ||
      (!!brand && ['avif', 'heic', 'mif1', 'heix'].includes(brand) && Number(v.nb_frames || 1) === 1))
  const type = image ? 'image' : v ? 'video' : 'audio'
  let duration =
    Number(probe.format.duration) || Math.max(Number(v?.duration) || 0, Number(a?.duration) || 0)
  // A raw MediaRecorder stream may have neither duration nor a seek index.
  // Derive its duration from the timestamps and build an indexed playback copy.
  const needsIndex = !image && !duration
  if (needsIndex) duration = await scanLength(path)
  if (!image && (!Number.isFinite(duration) || duration <= 0 || duration > 604800))
    throw invalid('Could not read the duration of this recording.')
  if (v?.width && v.height && (v.width * v.height > 160e6 || v.width > 32768 || v.height > 32768))
    throw invalid('This image is too large to decode.')
  let rotation =
    v?.side_data_list?.find(d => d.rotation !== undefined)?.rotation ?? Number(v?.tags?.rotate || 0)
  if (!rotation && image && ['mjpeg', 'tiff', 'webp', 'png'].includes(v!.codec_name))
    rotation = await frameRotation(path)
  const rotated = Math.round(Math.abs(rotation) / 90) % 2 === 1
  const [sarX, sarY] = (v?.sample_aspect_ratio || '1:1').split(':').map(Number)
  const aspect = !image && sarX > 0 && sarY > 0 ? sarX / sarY : 1
  const displayWidth = Math.max(1, Math.round((v?.width || 1) * aspect))
  const width = v ? (rotated ? v.height! : displayWidth) : null
  const height = v ? (rotated ? displayWidth : v.height!) : null
  if (width && height && (width * height > 160e6 || displayWidth > 32768))
    throw invalid('This frame is too large to display.')
  const content = mime(name, probe, v, a, image)
  const hdr = v?.color_transfer === 'arib-std-b67' || v?.color_transfer === 'smpte2084'
  const nativeVideo =
    v?.codec_name === 'h264' &&
    ['yuv420p', 'yuvj420p'].includes(v.pix_fmt || '') &&
    content === 'video/mp4' &&
    (!a || a.codec_name === 'aac')
  const webVideo =
    ['vp8', 'vp9', 'av1'].includes(v?.codec_name || '') &&
    content === 'video/webm' &&
    (!a || ['opus', 'vorbis'].includes(a.codec_name))
  const nativeAudio =
    ['audio/mp4', 'audio/wav', 'audio/mpeg', 'audio/ogg', 'audio/webm', 'audio/flac'].includes(content) &&
    ['aac', 'pcm_s16le', 'pcm_s24le', 'mp3', 'flac', 'opus', 'vorbis'].includes(a?.codec_name || '')
  const alpha =
    /^(rgba|bgra|argb|abgr|yuva|gbrap|ya|pal8)/.test(v?.pix_fmt || '') ||
    (v?.tags?.alpha_mode ?? v?.tags?.ALPHA_MODE) === '1'
  const direct =
    !needsIndex &&
    !hdr &&
    (image
      ? ['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/bmp'].includes(content)
      : v
        ? nativeVideo || webVideo
        : nativeAudio)
  const asset: Asset = {
    id,
    name,
    bytes,
    type,
    duration: image ? null : duration,
    width,
    height,
    hasAudio: !!a,
    videoIndex: v?.index,
    audioIndex: a?.index,
    channels: a?.channels,
    codec: (v || a)!.codec_name,
    fps: image ? undefined : fpsOf(v?.avg_frame_rate),
    mime: content,
    direct,
    hdr,
    alpha,
    nonSquare: aspect !== 1,
    preview: direct ? 'ready' : 'processing',
  }
  const pictureEnd = Number(v?.duration) + Number(v?.start_time || 0) - Number(probe.format.start_time || 0)
  if (!image && v && pictureEnd > 0 && pictureEnd < duration - 0.0001) asset.pictureEnd = pictureEnd
  if (wantsProxy(asset)) asset.proxy = 'processing'
  if (v) {
    await run(
      'ffmpeg',
      [
        ...ff,
        ...localInput,
        '-i',
        path,
        '-map',
        '0:' + v.index,
        '-frames:v',
        '1',
        '-vf',
        toneMap(asset) + cover(480, 270),
        '-q:v',
        '3',
        '-threads',
        '1',
        poster,
      ],
      { timeout: 45000 },
    )
    if (!existsSync(poster)) throw invalid('This file has no decodable frames.')
  }
  if (a) {
    const pcm = await run(
      'ffmpeg',
      [
        ...ff,
        ...localInput,
        '-i',
        path,
        '-map',
        '0:' + a.index,
        '-frames:a',
        '2',
        '-ac',
        '1',
        '-ar',
        '8000',
        '-f',
        's16le',
        'pipe:1',
      ],
      { timeout: 30000 },
    )
    if (!pcm.length) throw invalid('Could not decode the sound in this file.')
  }
  return asset
}
export function proxySuffix(a: Asset) {
  if (a.type === 'image') return 'proxy.png'
  if (a.type === 'audio') return 'proxy.m4a'
  return a.alpha ? 'proxy.webm' : 'proxy.mp4'
}
export function wantsProxy(m: Asset) {
  return (
    !m.direct ||
    (m.type === 'video' &&
      (Math.max(m.width!, m.height!) > 1440 || m.bytes > 64 * 1024 * 1024 || (m.fps || 0) > 60))
  )
}
// FFmpeg's native VP8/VP9 decoders omit WebM's secondary alpha stream.
export function videoDecoder(m: Asset) {
  if (m.alpha && m.codec === 'vp9') return ['-c:v', 'libvpx-vp9']
  if (m.alpha && m.codec === 'vp8') return ['-c:v', 'libvpx']
  return []
}
export async function proxy(m: Asset, path: string, to: string, signal?: AbortSignal) {
  const args = [...ff, ...localInput, ...videoDecoder(m), '-i', path]
  if (m.type === 'image') {
    args.push('-map', '0:' + m.videoIndex, '-frames:v', '1', '-threads', '2', '-pix_fmt', 'rgba')
    if (m.hdr) args.push('-vf', toneMap(m).slice(0, -1))
  } else {
    if (m.type === 'video') {
      const f = clamp(m.fps ?? 30, 12, 60)
      const longest = Math.max(2, Math.min(1280, Math.max(m.width!, m.height!)))
      const size =
        'scale=' +
        longest +
        ':' +
        longest +
        ':force_original_aspect_ratio=decrease:force_divisible_by=2:reset_sar=1:flags=bicubic'
      if (m.hdr) args.push('-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709')
      args.push(
        '-map',
        '0:' + m.videoIndex,
        '-vf',
        toneMap(m) + size + (m.hdr ? ':out_color_matrix=bt709' : '') + ',setsar=1,fps=' + f,
        '-threads',
        '3',
        '-g',
        String(Math.ceil(f)),
      )
      if (m.alpha)
        args.push(
          '-c:v',
          'libvpx-vp9',
          '-pix_fmt',
          'yuva420p',
          '-b:v',
          '0',
          '-crf',
          '23',
          '-deadline',
          'realtime',
          '-cpu-used',
          '5',
          '-auto-alt-ref',
          '0',
        )
      else args.push('-c:v', 'libx264', '-preset', 'veryfast', '-crf', '19', '-pix_fmt', 'yuv420p')
    }
    const webm = m.type === 'video' && m.alpha
    if (m.hasAudio)
      args.push(
        '-map',
        '0:' + m.audioIndex,
        '-c:a',
        webm ? 'libopus' : 'aac',
        '-b:a',
        '192k',
        '-ar',
        '48000',
        '-ac',
        '2',
      )
    if (!webm) args.push('-movflags', '+faststart')
  }
  await run('ffmpeg', [...args, to], { timeout: 8 * 3600_000, signal })
}
export async function filmstrip(m: Asset, path: string, to: string, signal?: AbortSignal) {
  const count = clamp(Math.ceil(m.duration! * 2), 1, 120)
  const pad = m.pictureEnd ? 'tpad=stop_mode=clone:stop_duration=' + (m.duration! - m.pictureEnd) + ',' : ''
  const filter =
    pad +
    'fps=fps=' +
    count / m.duration! +
    ':round=up:start_time=0,' +
    toneMap(m) +
    cover(192, 108) +
    ',tile=8x' +
    Math.ceil(count / 8) +
    ':nb_frames=' +
    count
  await run(
    'ffmpeg',
    [
      ...ff,
      ...localInput,
      '-i',
      path,
      '-map',
      '0:' + m.videoIndex,
      '-an',
      '-vf',
      filter,
      '-frames:v',
      '1',
      '-q:v',
      '3',
      '-threads',
      '1',
      to,
    ],
    { timeout: 4 * 3600_000, signal },
  )
  return count
}
export async function waveform(m: Asset, path: string, to: string, signal?: AbortSignal) {
  const peaks: number[] = []
  const step = Math.max(120, Math.ceil((m.duration! * 12000) / 80000))
  let peak = 0,
    pos = 0,
    spare: number | undefined
  function sample(n: number) {
    peak = Math.max(peak, Math.abs(n))
    if (++pos >= step) {
      peaks.push(Math.round(peak / 128))
      pos = peak = 0
    }
  }
  await run(
    'ffmpeg',
    [
      ...ff,
      ...localInput,
      '-i',
      path,
      '-map',
      '0:' + m.audioIndex,
      '-vn',
      '-af',
      'aresample=12000:async=1:first_pts=0',
      '-ac',
      '1',
      '-ar',
      '12000',
      '-f',
      's16le',
      'pipe:1',
    ],
    {
      timeout: 4 * 3600_000,
      signal,
      onChunk: b => {
        let n = 0
        if (spare !== undefined) {
          sample(((spare | (b[0] << 8)) << 16) >> 16)
          n++
          spare = undefined
        }
        for (; n + 1 < b.length; n += 2) sample(b.readInt16LE(n))
        if (n < b.length) spare = b[n]
      },
    },
  )
  if (pos) peaks.push(Math.round(peak / 128))
  await writeFile(to, JSON.stringify({ peaks, step: step / 12000 }))
}
export class MediaService {
  probes = new Pool(3)
  previews = new Pool(2)
  analysis = new Pool(2)
  controllers = new Map<string, AbortController>()
  private retryAfter = new Set<string>()
  constructor(public db: Storage) {}
  async ingest(path: string, name: string, bytes: number) {
    const id = randomUUID(),
      poster = join(scratch, id + '.jpg')
    try {
      const asset = await this.probes.run(() => inspect(path, id, name, bytes, poster))
      this.db.ingest(asset, path)
      this.prepare(asset)
      return asset
    } finally {
      rmSync(poster, { force: true })
    }
  }
  retry(id: string) {
    const m = this.db.media(id)
    if (this.controllers.has(id)) {
      if (m.waveform === false || m.thumbs === 0 || m.proxy === 'failed') {
        this.retryAfter.add(id)
        this.db.updateAsset({
          ...m,
          waveform: m.waveform || undefined,
          thumbs: m.thumbs || undefined,
          proxy: m.proxy === 'failed' ? 'processing' : m.proxy,
          preview: m.preview === 'failed' ? 'processing' : m.preview,
        })
      }
    } else this.prepare(m)
    return this.db.media(id)
  }
  prepare(m: Asset) {
    if (this.controllers.has(m.id)) return
    const ctrl = new AbortController(),
      signal = ctrl.signal
    this.controllers.set(m.id, ctrl)
    const tasks: Promise<void>[] = []
    const make = (kind: string, work: (to: string) => Promise<Partial<MediaInfo>>, pool: Pool) => {
      tasks.push(
        pool
          .run(async () => {
            if (signal.aborted) return
            const to = join(scratch, m.id + '.' + kind)
            try {
              const update = await work(to)
              const current = this.db.lookup(m.id)
              if (!signal.aborted && current) {
                publish(to, sidecar(m.id, kind))
                this.db.updateAsset({ ...current, ...update })
              }
            } catch (e) {
              if (!signal.aborted) {
                console.warn('Preview generation failed for ' + m.id, kind, (e as Error).message)
                const current = this.db.lookup(m.id)
                if (current) {
                  if (kind === 'wave.json') this.db.updateAsset({ ...current, waveform: false })
                  else if (kind === 'strip.jpg') this.db.updateAsset({ ...current, thumbs: 0 })
                  else
                    this.db.updateAsset({
                      ...current,
                      proxy: 'failed',
                      preview: m.direct ? 'ready' : 'failed',
                    })
                }
              }
            } finally {
              rmSync(to, { force: true })
            }
          })
          .catch(() => {}),
      )
    }
    const path = original(m.id)
    // A missing field means work is pending. A false flag or zero count
    // signals a failed attempt, so clients can stop polling and offer retry.
    const needWave = m.hasAudio && (!m.waveform || !existsSync(sidecar(m.id, 'wave.json')))
    const needStrip = m.type === 'video' && (!m.thumbs || !existsSync(sidecar(m.id, 'strip.jpg')))
    if ((needWave && m.waveform !== undefined) || (needStrip && m.thumbs !== undefined)) {
      m = { ...m, waveform: needWave ? undefined : m.waveform, thumbs: needStrip ? undefined : m.thumbs }
      this.db.updateAsset(m)
    }
    if (wantsProxy(m)) {
      const ready = existsSync(sidecar(m.id, proxySuffix(m)))
      const proxyState = ready ? 'ready' : 'processing'
      if (m.proxy !== proxyState)
        this.db.updateAsset({
          ...m,
          proxy: proxyState,
          preview: m.direct || ready ? 'ready' : 'processing',
        })
      if (!ready)
        make(
          proxySuffix(m),
          async to => {
            await proxy(m, path, to, signal)
            return { preview: 'ready', proxy: 'ready' }
          },
          this.previews,
        )
    }
    if (needWave)
      make(
        'wave.json',
        async to => {
          await waveform(m, path, to, signal)
          return { waveform: true }
        },
        this.analysis,
      )
    if (needStrip)
      make(
        'strip.jpg',
        async to => {
          const thumbs = await filmstrip(m, path, to, signal)
          return { thumbs }
        },
        this.analysis,
      )
    void Promise.all(tasks).finally(() => {
      this.controllers.delete(m.id)
      if (this.retryAfter.delete(m.id) && !signal.aborted) {
        const latest = this.db.lookup(m.id)
        if (latest) this.prepare(latest)
      }
    })
  }
  stop() {
    this.probes.stop()
    this.previews.stop()
    this.analysis.stop()
    this.controllers.forEach(c => c.abort())
  }
}
