import { spawn } from 'node:child_process'
import { existsSync, renameSync, rmSync } from 'node:fs'
import { fail } from './validate.mjs'

const children = new Set()
export function stopWorkers() {
  for (const child of children) child.kill('SIGKILL')
}
export function run(cmd, args, { signal, onData, timeout = 0 } = {}) {
  return new Promise((resolve, reject) => {
    const proc = spawn(cmd, args, {
      stdio: ['ignore', 'pipe', 'pipe'],
      signal,
      timeout,
      killSignal: 'SIGKILL',
    })
    children.add(proc)
    let err = '',
      data = []
    proc.stdout.on('data', onData || ((v) => data.push(v)))
    proc.stderr.on('data', (v) => {
      err = (err + v).slice(-3000)
    })
    proc.on('error', reject)
    proc.on('close', (code) => {
      children.delete(proc)
      if (code !== 0) reject(new Error(err || 'Media processing stopped.'))
      else resolve(Buffer.concat(data))
    })
  })
}
export const ff = (args, opt) =>
  run(
    'ffmpeg',
    ['-nostdin', '-loglevel', 'error', '-y', '-filter_threads', '2', '-threads', '2', ...args],
    opt,
  )
// Some screen recordings have no duration header. Scan packet timestamps without
// retaining the packet list or decoding the video.
async function packetDuration(path) {
  let rest = '',
    duration = 0
  const consume = (line) => {
    const [pts, span] = line.split(',')
    if (Number.isFinite(+pts)) duration = Math.max(duration, +pts + (Number(span) || 0))
  }
  await run(
    'ffprobe',
    [
      '-v',
      'error',
      '-protocol_whitelist',
      'file,pipe',
      '-show_entries',
      'packet=pts_time,duration_time',
      '-of',
      'csv=p=0',
      path,
    ],
    {
      onData: (chunk) => {
        const lines = (rest + chunk).split('\n')
        rest = lines.pop()
        lines.forEach(consume)
      },
    },
  )
  consume(rest)
  return duration
}
export async function inspect(path, name, id) {
  try {
    const info = JSON.parse(
      await run(
        'ffprobe',
        [
          '-v',
          'error',
          '-protocol_whitelist',
          'file,pipe',
          '-show_format',
          '-show_streams',
          '-of',
          'json',
          path,
        ],
        { timeout: 60000 },
      ),
    )
    const v = info.streams.find((s) => s.codec_type === 'video' && !s.disposition?.attached_pic)
    const a = info.streams.find((s) => s.codec_type === 'audio')
    const fmt = info.format.format_name
    if (/hls|concat|dash|sdp|tty/.test(fmt) || (!v && !a)) throw Error()
    const still =
      v &&
      !a &&
      (/pipe$|image2|ico|jpegxl/.test(fmt) ||
        ((fmt === 'gif' || v.codec_name === 'hevc' || v.codec_name === 'av1') &&
          (!info.format.duration || +v.nb_frames === 1)))
    const type = still ? 'image' : v ? 'video' : 'audio'
    let duration = still ? null : Number(info.format.duration || v?.duration || a?.duration)
    if (!still && !duration && fmt.includes('webm')) duration = await packetDuration(path)
    if (!still && (!Number.isFinite(duration) || duration <= 0)) throw Error()
    let width = v?.width ?? null,
      height = v?.height ?? null
    const angle = Number(
      v?.side_data_list?.find((s) => s.rotation != null)?.rotation || v?.tags?.rotate || 0,
    )
    if (Math.abs(Math.round(angle / 90)) % 2) [width, height] = [height, width]
    if (v && (!width || !height || width * height > 160000000)) throw Error()
    const input = ['-xerror', '-protocol_whitelist', 'file,pipe', '-i', path]
    if (v) {
      const buf = await ff(
        [
          ...input,
          '-map',
          '0:V:0',
          '-frames:v',
          '1',
          '-vf',
          'scale=8:8',
          '-f',
          'rawvideo',
          '-pix_fmt',
          'rgb24',
          '-',
        ],
        { timeout: 45000 },
      )
      if (buf.length !== 192) throw Error()
    }
    if (a) {
      const buf = await ff(
        [...input, '-map', '0:a:0', '-t', '0.15', '-ac', '1', '-ar', '8000', '-f', 's16le', '-'],
        { timeout: 30000 },
      )
      if (!buf.length) throw Error()
    }
    const proxy =
      type === 'video'
        ? !/mov|mp4/.test(fmt) ||
          v.codec_name !== 'h264' ||
          !['yuv420p', 'yuvj420p'].includes(v.pix_fmt) ||
          !!(a && a.codec_name !== 'aac') ||
          Math.max(width, height) > 2160 ||
          angle !== 0
        : type === 'image'
          ? !['png', 'mjpeg', 'webp', 'gif', 'bmp'].includes(v.codec_name)
          : !['aac', 'mp3', 'flac', 'opus', 'vorbis', 'pcm_s16le'].includes(a.codec_name) ||
            !(/wav|mp3|flac|ogg/.test(fmt) || (fmt.includes('mov') && a.codec_name === 'aac'))
    let mime =
      type === 'video'
        ? /mov|mp4/.test(fmt)
          ? 'video/mp4'
          : fmt.includes('webm')
            ? 'video/webm'
            : null
        : type === 'image'
          ? {
              mjpeg: 'image/jpeg',
              png: 'image/png',
              gif: 'image/gif',
              webp: 'image/webp',
              bmp: 'image/bmp',
            }[v.codec_name]
          : fmt.includes('mov')
            ? 'audio/mp4'
            : {
                mp3: 'audio/mpeg',
                wav: 'audio/wav',
                flac: 'audio/flac',
                ogg: 'audio/ogg',
                aac: 'audio/aac',
              }[fmt]
    return { item: { id, name, type, duration, width, height, hasAudio: !!a }, mime, proxy }
  } catch {
    fail('This file is damaged or is not a supported video, image or audio file.')
  }
}
export function derivatives(base, record) {
  const { item: m, proxy } = record
  const count = m.type === 'image' ? 1 : Math.min(64, Math.max(1, Math.ceil(m.duration * 2)))
  return {
    count,
    ...Object.fromEntries(
      ['poster.jpg', 'strip.jpg', 'peaks.json', 'play.mp4', 'play.m4a', 'play.png'].map((s) => [
        s,
        base + '.' + s,
      ]),
    ),
    playback: proxy ? { audio: 'play.m4a', video: 'play.mp4', image: 'play.png' }[m.type] : null,
  }
}
const pending = new Map(),
  queue = []
let running = 0
function pool() {
  while (running < 3 && queue.length) {
    running++
    queue
      .shift()()
      .finally(() => {
        running--
        pool()
      })
  }
}
export function generate(base, record, key) {
  const d = derivatives(base, record),
    out = d[key],
    m = record.item
  if (!out || !['poster.jpg', 'strip.jpg', 'peaks.json', d.playback].includes(key))
    fail('No such preview.', 404)
  if (existsSync(out)) return Promise.resolve(out)
  if (pending.has(out)) return pending.get(out)
  const promise = new Promise((resolve, reject) => {
    queue.push(async () => {
      const part = out + '.part.' + key.split('.').pop()
      try {
        const input = ['-i', base]
        const video = [
          ...(key === 'strip.jpg' && m.duration > 90 ? ['-skip_frame', 'nokey'] : []),
          ...input,
          '-map',
          '0:V:0',
          '-an',
        ]
        const box = (w, h) =>
          'scale=' +
          w +
          ':' +
          h +
          ':force_original_aspect_ratio=decrease:flags=fast_bilinear,pad=' +
          w +
          ':' +
          h +
          ':(ow-iw)/2:(oh-ih)/2,setsar=1'
        if (key === 'peaks.json') {
          if (!m.hasAudio) fail('This file has no sound.', 404)
          const step = Math.max(64, Math.ceil((m.duration * 8000) / 48000))
          let peak = 0,
            n = 0
          const values = []
          await ff([...input, '-map', '0:a:0', '-vn', '-ac', '1', '-ar', '8000', '-f', 's16le', '-'], {
            onData: (b) => {
              for (let j = 0; j + 1 < b.length; j += 2) {
                peak = Math.max(peak, Math.abs(b.readInt16LE(j)))
                if (++n === step) {
                  values.push(peak)
                  n = peak = 0
                }
              }
            },
          })
          if (n) values.push(peak)
          const max = values.reduce((a, b) => Math.max(a, b), 1)
          const { writeFileSync } = await import('node:fs')
          writeFileSync(part, JSON.stringify(values.map((v) => Math.round((255 * v) / max))))
        } else if (key === 'poster.jpg') {
          await ff([
            ...video,
            '-frames:v',
            '1',
            '-vf',
            'scale=480:320:force_original_aspect_ratio=decrease',
            '-q:v',
            '3',
            part,
          ])
        } else if (key === 'strip.jpg') {
          const filter =
            (m.type === 'image' ? '' : 'fps=' + d.count + '/' + m.duration + ':round=up,') +
            box(144, 80) +
            ',tile=' +
            d.count +
            'x1'
          await ff([...video, '-frames:v', '1', '-vf', filter, '-q:v', '4', part])
        } else if (key === 'play.mp4') {
          await ff([
            ...input,
            '-map',
            '0:V:0',
            '-map',
            '0:a:0?',
            '-vf',
            "scale='min(1280,iw)':'min(1280,ih)':force_original_aspect_ratio=decrease:force_divisible_by=2,setsar=1",
            '-c:v',
            'libx264',
            '-preset',
            'veryfast',
            '-threads',
            '3',
            '-crf',
            '18',
            '-pix_fmt',
            'yuv420p',
            '-g',
            '24',
            '-c:a',
            'aac',
            '-ac',
            '2',
            '-movflags',
            '+faststart',
            part,
          ])
        } else if (key === 'play.m4a') {
          await ff([...input, '-map', '0:a:0', '-ac', '2', '-c:a', 'aac', '-b:a', '192k', part])
        } else await ff([...video, '-frames:v', '1', part])
        if (!existsSync(base)) fail('This media was removed.', 404)
        renameSync(part, out)
        resolve(out)
      } catch (e) {
        rmSync(part, { force: true })
        reject(e)
      } finally {
        pending.delete(out)
      }
    })
    pool()
  })
  pending.set(out, promise)
  return promise
}
