import { randomUUID } from 'node:crypto'
import { spawn } from 'node:child_process'
import { createWriteStream, existsSync } from 'node:fs'
import { rename, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { Transform } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { commitMedia, sourceDir, work } from './store.mjs'
import { check } from './validate.mjs'

const uploadLimit = 2 * 1024 ** 3
const temporary = (extension) => join(work, 'studio-' + randomUUID() + extension)
const children = new Set()
let stopping = false

// Bound the number of simultaneous decoders, independent of the HTTP server.
function limit(concurrency) {
  const waiting = []
  let active = 0
  return async (fn) => {
    if (active >= concurrency) await new Promise((resolve) => waiting.push(resolve))
    active++
    try {
      return await fn()
    } finally {
      active--
      waiting.shift()?.()
    }
  }
}

const analyze = limit(3)
const generate = limit(3)
const convert = limit(2)

export function stopMedia() {
  stopping = true
  for (const child of children) child.kill('SIGKILL')
}

// Only self-contained media formats. In particular, never resolve playlists,
// network protocols or concat scripts supplied as an upload.
const formats = [
  'mov,mp4,m4a,3gp,3g2,mj2',
  'matroska,webm',
  'avi',
  'flv',
  'asf',
  'mpeg',
  'mpegts',
  'dv',
  'mxf',
  'ogg',
  'wav',
  'w64',
  'mp3',
  'flac',
  'aac',
  'aiff',
  'caf',
  'amr',
  'au',
  'ac3',
  'eac3',
  'opus',
  'apng',
  'gif',
  'image2',
  'jpeg_pipe',
  'jpegls_pipe',
  'png_pipe',
  'webp_pipe',
  'bmp_pipe',
  'tiff_pipe',
  'ico',
  'ppm_pipe',
  'pbm_pipe',
  'pgm_pipe',
  'qoi_pipe',
  'dpx_pipe',
  'jpegxl_pipe'
].join(',')
const common = ['-v', 'error', '-protocol_whitelist', 'file', '-format_whitelist', formats]

function run(program, args, onData, timeout = 30000) {
  return new Promise((resolve, reject) => {
    if (stopping) return reject(new Error('Server shutting down.'))
    const child = spawn(program, args, { stdio: ['ignore', 'pipe', 'pipe'], timeout, killSignal: 'SIGKILL' })
    children.add(child)
    let stdout = ''
    let stderr = ''
    child.stdout.on(
      'data',
      onData ??
        ((chunk) => {
          if (stdout.length < 4_000_000) stdout += chunk.toString()
          else child.kill('SIGKILL')
        })
    )
    child.stderr.on('data', (chunk) => {
      stderr = (stderr + chunk).slice(-4096)
    })
    child.on('error', reject)
    child.on('close', (code) => {
      children.delete(child)
      if (code !== 0) reject(new Error(stderr || `${program} did not finish.`))
      else resolve(stdout)
    })
  })
}

function ffmpeg(path, args, { before = [], onData, timeout } = {}) {
  return run(
    'ffmpeg',
    [
      '-nostdin',
      '-y',
      '-filter_threads',
      '2',
      ...common,
      '-threads',
      '2',
      ...before,
      '-i',
      path,
      '-abort_on',
      'empty_output_stream',
      ...args
    ],
    onData,
    timeout
  )
}

const imageMimes = {
  png: 'image/png',
  mjpeg: 'image/jpeg',
  webp: 'image/webp',
  gif: 'image/gif',
  bmp: 'image/bmp',
  av1: 'image/avif',
  tiff: 'image/tiff',
  hevc: 'image/heic'
}
const audioMimes = {
  mp3: 'audio/mpeg',
  wav: 'audio/wav',
  ogg: 'audio/ogg',
  aac: 'audio/aac',
  flac: 'audio/flac',
  aiff: 'audio/aiff',
  caf: 'audio/x-caf',
  mov: 'audio/mp4'
}
const videoMimes = {
  mov: 'video/mp4',
  mpeg: 'video/mpeg',
  mpegts: 'video/mp2t',
  avi: 'video/x-msvideo',
  ogg: 'video/ogg',
  flv: 'video/x-flv',
  gif: 'image/gif'
}

function delivery(type, format, v, a) {
  const [container] = format.format_name.split(',')
  const webm =
    container === 'matroska' &&
    (!v || ['vp8', 'vp9', 'av1'].includes(v.codec_name)) &&
    (!a || ['opus', 'vorbis'].includes(a.codec_name))
  if (type === 'image') {
    const mime = imageMimes[v.codec_name] ?? 'application/octet-stream'
    const direct = ['png', 'mjpeg', 'webp', 'gif', 'bmp', 'av1'].includes(v.codec_name)
    return { mime, preview: direct ? 'source' : 'png' }
  }
  // MediaRecorder can leave a WebM without a duration or cue index. A lossless
  // remux restores fast random access for the browser.
  if (webm) return { mime: type + '/webm', preview: Number(format.duration) > 0 ? 'source' : 'webm' }
  if (type === 'audio') {
    const direct =
      ['mp3', 'ogg', 'flac'].includes(container) ||
      (container === 'wav' && /^pcm_(s16le|s24le|u8|f32le)$/.test(a.codec_name)) ||
      (container === 'mov' && ['aac', 'mp3'].includes(a.codec_name))
    return { mime: audioMimes[container] ?? 'application/octet-stream', preview: direct ? 'source' : 'm4a' }
  }
  const direct =
    container === 'mov' &&
    v.codec_name === 'h264' &&
    ['yuv420p', 'yuvj420p'].includes(v.pix_fmt) &&
    (!a || ['aac', 'mp3'].includes(a.codec_name))
  const quicktime = format.tags?.major_brand === 'qt  '
  const mime = quicktime ? 'video/quicktime' : videoMimes[container]
  return {
    mime: mime ?? 'application/octet-stream',
    preview: direct ? (quicktime ? 'remux' : 'source') : 'mp4'
  }
}

async function inspect(path, name) {
  const metadata = await run('ffprobe', [
    ...common,
    '-show_entries',
    [
      'stream=index,codec_name,codec_type,width,height,pix_fmt,duration,nb_frames,sample_aspect_ratio',
      'stream_disposition=attached_pic',
      'stream_tags=rotate',
      'stream_side_data=rotation',
      'format=format_name,duration',
      'format_tags=major_brand'
    ].join(':'),
    '-of',
    'json',
    path
  ])
  const { format, streams } = JSON.parse(metadata)
  const v = streams.find((s) => s.codec_type === 'video' && !s.disposition?.attached_pic)
  const a = streams.find((s) => s.codec_type === 'audio')
  check(a || v, 'This file has no picture or audio stream.')
  const still =
    v &&
    !a &&
    (/_pipe$|^image2|^ico$/.test(format.format_name) ||
      (format.format_name === 'gif' && !(Number(v.nb_frames) > 1)) ||
      (['avif', 'heic', 'heix', 'mif1'].includes(format.tags?.major_brand) && !(Number(v.nb_frames) > 1)))
  const type = still ? 'image' : v ? 'video' : 'audio'
  let duration = still ? null : Number(format.duration) || Number(v?.duration) || Number(a?.duration)
  const streamsToRead = [...(v ? ['-map', '0:V:0'] : []), ...(a ? ['-map', '0:a:0'] : [])]
  if (!still && !duration) {
    // Browser MediaRecorder files often omit duration. Read packet timestamps
    // without decoding the whole video.
    const progress = await ffmpeg(
      path,
      [...streamsToRead, '-c', 'copy', '-progress', 'pipe:1', '-f', 'null', '-'],
      { timeout: 120000 }
    )
    duration = Number([...progress.matchAll(/^out_time_us=(\d+)/gm)].at(-1)?.[1]) / 1e6
  }
  check(still || (Number.isFinite(duration) && duration > 0), 'This file has no usable duration.')

  // Metadata alone accepts empty/truncated tracks. Require actual decoded media.
  await ffmpeg(path, [...streamsToRead, '-t', '0.5', '-f', 'null', '-'], { before: ['-xerror'] })
  if (duration > 1 && ['mov,mp4,m4a,3gp,3g2,mj2', 'wav'].includes(format.format_name)) {
    const last = Number(v?.duration ?? a?.duration) || duration
    await ffmpeg(path, ['-map', v ? '0:V:0' : '0:a:0', '-f', 'null', '-'], {
      before: ['-xerror', '-ss', String(Math.max(0, last - 1))]
    })
  }

  let width = null,
    height = null
  if (v) {
    let rotation =
      v.side_data_list?.find((d) => d.rotation !== undefined)?.rotation ?? Number(v.tags?.rotate ?? 0)
    // Some cameras put orientation in EXIF, which becomes frame side data.
    if (still && v.codec_name === 'mjpeg') {
      const frame = await run('ffprobe', [
        ...common,
        '-read_intervals',
        '%+#1',
        '-show_entries',
        'frame_side_data=rotation',
        '-of',
        'json',
        path
      ])
      rotation =
        JSON.parse(frame).frames?.[0]?.side_data_list?.find((d) => d.rotation !== undefined)?.rotation ??
        rotation
    }
    const [num, den] = (v.sample_aspect_ratio ?? '').split(':').map(Number)
    width = Math.round(v.width * (num > 0 && den > 0 ? num / den : 1))
    height = v.height
    if (Math.round(rotation / 90) % 2) [width, height] = [height, width]
    check(width > 0 && height > 0, 'The picture has no usable dimensions.')
  }
  return {
    item: { id: randomUUID(), name, type, duration, width, height, hasAudio: !!a },
    ...delivery(type, format, v, a)
  }
}

export async function upload(req) {
  const name = req.query.name
  check(typeof name === 'string' && name.trim(), 'Include a file name when uploading media.')
  check(Number(req.headers['content-length'] || 0) <= uploadLimit, 'The largest supported upload is 2 GB.')
  const path = temporary('')
  let size = 0
  const bounded = new Transform({
    transform(chunk, _, callback) {
      size += chunk.length
      if (size > uploadLimit)
        callback(Object.assign(new Error('The largest supported upload is 2 GB.'), { status: 400 }))
      else callback(null, chunk)
    }
  })
  try {
    // Keep only stream buffers in memory, even for multi-gigabyte uploads.
    // Keep req outside pipeline so a limit error can still send a JSON response.
    req.on('error', (error) => bounded.destroy(error))
    await pipeline(req.pipe(bounded), createWriteStream(path, { flags: 'wx', flush: true }))
    check(size, 'Choose a file that is not empty.')
    let result
    try {
      result = await analyze(() => inspect(path, name))
    } catch (err) {
      if (err.status) throw err
      check(false, 'Could not read this file. It may be damaged or use an unsupported format.')
    }
    commitMedia(path, result)
    return result.item
  } finally {
    await rm(path, { force: true })
  }
}

async function waveform({ item, path }, dest) {
  const rate = 12000
  const count = Math.max(1, Math.min(Math.ceil(item.duration * 100), 120000))
  const samplesPerBin = (item.duration * rate) / count
  const peaks = new Array(count).fill(0)
  let sample = 0,
    carry
  await ffmpeg(path, ['-map', '0:a:0', '-ac', '1', '-ar', String(rate), '-f', 's16le', 'pipe:1'], {
    timeout: 1800000,
    onData(chunk) {
      if (carry) chunk = Buffer.concat([carry, chunk])
      carry = chunk.length % 2 ? chunk.subarray(-1) : null
      for (let i = 0; i + 1 < chunk.length; i += 2) {
        const bin = Math.floor(sample++ / samplesPerBin)
        if (bin >= count) break
        peaks[bin] = Math.max(peaks[bin], Math.abs(chunk.readInt16LE(i)))
      }
    }
  })
  await writeFile(dest, JSON.stringify({ peaks: peaks.map((x) => Math.round(x / 32.768) / 1000) }))
}

async function picture({ item, path }, dest, strip) {
  const before = []
  const filters = []
  if (strip) {
    if (item.duration > 45) before.push('-skip_frame', 'nokey')
    const rate = 12 / item.duration
    filters.push(
      `fps=${rate}:start_time=0:eof_action=pass`,
      'scale=160:90:force_original_aspect_ratio=decrease:force_divisible_by=2:reset_sar=1',
      'pad=160:90:(ow-iw)/2:(oh-ih)/2',
      'tpad=stop_mode=clone:stop=12',
      'tile=12x1'
    )
  } else {
    if (item.duration > 1) before.push('-ss', String(Math.min(1, item.duration / 10)))
    filters.push('scale=480:360:force_original_aspect_ratio=decrease:reset_sar=1')
  }
  const output = [
    '-map',
    '0:V:0',
    '-vf',
    filters.join(','),
    '-frames:v',
    '1',
    '-q:v',
    '3',
    '-update',
    '1',
    dest
  ]
  try {
    await ffmpeg(path, output, { before, timeout: 300000 })
  } catch (err) {
    if (!before.length) throw err
    await ffmpeg(path, output, { timeout: 600000 })
  }
}

async function proxy({ path, preview }, dest) {
  if (preview === 'webm' || preview === 'remux') {
    const options = preview === 'remux' ? ['-movflags', '+faststart'] : []
    return ffmpeg(path, ['-map', '0:V:0?', '-map', '0:a:0?', '-c', 'copy', ...options, dest], {
      timeout: 600000
    })
  }
  if (preview === 'png') {
    return ffmpeg(path, ['-map', '0:V:0', '-frames:v', '1', '-update', '1', dest])
  }
  const video =
    preview === 'mp4'
      ? [
          '-map',
          '0:V:0',
          '-vf',
          "scale='min(1920,iw)':'min(1920,ih)':force_original_aspect_ratio=decrease:force_divisible_by=2:reset_sar=1",
          '-c:v',
          'libx264',
          '-crf',
          '18',
          '-preset',
          'veryfast',
          '-g',
          '30',
          '-pix_fmt',
          'yuv420p',
          '-threads:v',
          '3'
        ]
      : []
  await ffmpeg(
    path,
    [...video, '-map', '0:a:0?', '-c:a', 'aac', '-ac', '2', '-b:a', '192k', '-movflags', '+faststart', dest],
    { timeout: 21600000 }
  )
}

const pending = new Map()
const mimes = {
  png: 'image/png',
  mp4: 'video/mp4',
  m4a: 'audio/mp4',
  jpg: 'image/jpeg',
  json: 'application/json'
}
export async function asset(source, kind) {
  if (kind === 'file' || (kind === 'preview' && source.preview === 'source')) return source
  if (kind === 'waveform') check(source.item.hasAudio, 'This file has no audio.', 404)
  if (kind === 'strip') check(source.item.type === 'video', 'This file is not a video.', 404)
  if (kind === 'thumb') check(source.item.type !== 'audio', 'This file has no picture.', 404)

  const extension = {
    preview: source.preview === 'remux' ? 'mp4' : source.preview,
    thumb: 'jpg',
    strip: 'jpg',
    waveform: 'json'
  }[kind]
  const path = join(sourceDir(source.item.id), kind + '.' + extension)
  if (!existsSync(path)) {
    // Share work across range requests, multiple clips, and multiple viewers.
    if (!pending.has(path)) {
      const queue = kind === 'preview' ? convert : generate
      pending.set(
        path,
        queue(async () => {
          const temp = temporary('.' + extension)
          try {
            if (kind === 'preview') await proxy(source, temp)
            else if (kind === 'waveform') await waveform(source, temp)
            else await picture(source, temp, kind === 'strip')
            await rename(temp, path)
          } finally {
            pending.delete(path)
            await rm(temp, { force: true })
          }
        })
      )
    }
    await pending.get(path)
  }
  return { path, mime: extension === 'webm' ? source.mime : mimes[extension] }
}
