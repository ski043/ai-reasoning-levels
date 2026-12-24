import { spawn } from 'node:child_process'
import fs from 'node:fs'
import { Problem } from './validate.js'
export const children = new Set()
export function run(args, { exe = 'ffmpeg', signal, onData, timeout } = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(
      exe,
      exe === 'ffmpeg'
        ? ['-hide_banner', '-nostdin', '-loglevel', 'error', '-y', '-filter_threads', '2', ...args]
        : args,
      { stdio: ['ignore', 'pipe', 'pipe'], signal, timeout },
    )
    children.add(child)
    let err = '',
      result = ''
    child.stderr.on('data', (d) => (err = (err + d).slice(-3000)))
    child.stdout.on('data', (d) => (onData ? onData(d) : (result += d)))
    child.on('error', reject)
    child.on('close', (code) => {
      children.delete(child)
      if (code === 0) resolve(result)
      else reject(new Error(err || 'Media processing stopped'))
    })
  })
}
export function limiter(size) {
  let active = 0
  const pending = []
  return async (task) => {
    if (active >= size) await new Promise((r) => pending.push(r))
    active++
    try {
      return await task()
    } finally {
      active--
      pending.shift()?.()
    }
  }
}
const probeQueue = limiter(3)
export const input = (path) => ['-threads', '2', '-protocol_whitelist', 'file,pipe', '-i', path]
export const inspect = (file, id, name) =>
  probeQueue(async () => {
    try {
      const data = JSON.parse(
        await run(
          [
            '-v',
            'error',
            '-protocol_whitelist',
            'file,pipe',
            '-show_streams',
            '-show_format',
            '-of',
            'json',
            file,
          ],
          { exe: 'ffprobe', timeout: 90000 },
        ),
      )
      const fmt = data.format.format_name
      if (/hls|concat|dash|sdp|movie|tty|bin_data/.test(fmt)) throw Error()
      const v = data.streams.find((s) => s.codec_type === 'video' && !s.disposition?.attached_pic)
      const a = data.streams.find((s) => s.codec_type === 'audio' && s.channels > 0)
      if (!a && !v) throw Error()
      const still =
        v &&
        !a &&
        (/_pipe|image2|ico/.test(fmt) ||
          (!Number(v.duration || data.format.duration) &&
            ['gif', 'webp', 'apng', 'mjpeg', 'png', 'bmp', 'tiff', 'hevc', 'av1'].includes(
              v.codec_name,
            )) ||
          (+v.nb_frames === 1 && ['gif', 'apng'].includes(fmt)))
      const type = !v ? 'audio' : still ? 'image' : 'video'
      let width = v?.width || null,
        height = v?.height || null
      if (v && (!width || !height || width * height > 120000000)) throw Error()
      const rotation = Number(
        v?.side_data_list?.find((s) => s.rotation != null)?.rotation ?? v?.tags?.rotate ?? 0,
      )
      if (Math.abs(Math.round(rotation / 90)) % 2) [width, height] = [height, width]
      let duration = still ? null : Number(data.format.duration || v?.duration || a?.duration)
      if (!still && !duration && /webm|matroska|ogg/.test(fmt)) {
        // Browser recordings often don't include container duration metadata.
        await run(
          [
            ...input(file),
            '-map',
            v ? '0:V:0' : '0:a:0',
            '-c',
            'copy',
            '-progress',
            'pipe:1',
            '-f',
            'null',
            '-',
          ],
          {
            onData: (d) => {
              for (const [, n] of d.toString().matchAll(/out_time_us=(\d+)/g)) duration = Number(n) / 1e6
            },
          },
        )
      }
      if (!still && !(duration > 0 && Number.isFinite(duration))) throw Error()
      const args = [...input(file), '-xerror', '-abort_on', 'empty_output_stream']
      if (v) args.push('-map', '0:V:0', '-vf', 'scale=8:8')
      if (a) args.push('-map', '0:a:0')
      await run([...args, '-t', '0.5', '-f', 'null', '-'], { timeout: 60000 })
      return { id, name, type, duration, width, height, hasAudio: !!a }
    } catch {
      throw new Problem('This file is damaged or is not a supported video, image or audio file.')
    }
  })
const prepareQueue = limiter(2)
export function prepare(m, path) {
  return prepareQueue(async () => {
    const src = input(path)
    async function create(ext, args) {
      if (fs.existsSync(path + ext)) return
      const tmp = path + '.tmp' + ext
      await run([...src, ...args, tmp])
      fs.renameSync(tmp, path + ext)
    }
    if (m.type !== 'audio') {
      await create('.jpg', [
        '-map',
        '0:V:0',
        '-frames:v',
        '1',
        '-vf',
        'scale=480:300:force_original_aspect_ratio=decrease',
        '-q:v',
        '3',
      ])
    }
    if (m.hasAudio && !fs.existsSync(path + '.json')) {
      let peak = 0,
        count = 0,
        peaks = [],
        block = Math.max(160, Math.ceil((m.duration * 8000) / 180000))
      await run([...src, '-map', '0:a:0', '-ac', '1', '-ar', '8000', '-f', 's16le', 'pipe:1'], {
        onData: (data) => {
          for (let i = 0; i < data.length - 1; i += 2) {
            peak = Math.max(peak, Math.abs(data.readInt16LE(i)))
            if (++count >= block) {
              peaks.push(Math.round(peak / 129))
              peak = count = 0
            }
          }
        },
      })
      fs.writeFileSync(path + '.tmp.json', JSON.stringify(peaks))
      fs.renameSync(path + '.tmp.json', path + '.json')
    }
    const audio = ['-c:a', 'aac', '-b:a', '160k', '-ac', '2', '-ar', '48000']
    if (m.type === 'image') {
      const maxWidth = Math.min(2560, m.width),
        maxHeight = Math.min(2560, m.height)
      await create('.png', [
        '-frames:v',
        '1',
        '-vf',
        `scale=${maxWidth}:${maxHeight}:force_original_aspect_ratio=decrease:flags=lanczos`,
      ])
    }
    if (m.type === 'audio') await create('.m4a', ['-vn', ...audio, '-movflags', '+faststart'])
    if (m.type === 'video') {
      await create('.mp4', [
        '-map',
        '0:V:0',
        '-map',
        '0:a:0?',
        '-vf',
        `scale='min(iw,1280)':'min(ih,960)':force_original_aspect_ratio=decrease:force_divisible_by=2,setsar=1`,
        '-c:v',
        'libx264',
        '-threads',
        '3',
        '-pix_fmt',
        'yuv420p',
        '-preset',
        'veryfast',
        '-crf',
        '19',
        '-g',
        '15',
        '-movflags',
        '+faststart',
        ...audio,
      ])
      await create('.strip.jpg', [
        '-map',
        '0:V:0',
        '-vf',
        `fps=12/${m.duration}:round=up,scale=160:90:force_original_aspect_ratio=increase,crop=160:90,tile=12x1`,
        '-frames:v',
        '1',
        '-q:v',
        '3',
      ])
    }
  })
}
