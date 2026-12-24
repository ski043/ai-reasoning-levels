import { spawn } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import fs from 'node:fs'
import { pipeline } from 'node:stream/promises'
import { Transform } from 'node:stream'
import path from 'node:path'
import { db, fail, file, getSource, publish, required, sweep } from './store.mjs'

const maxBytes = 2 * 1024 ** 3
const safe = [
  '-protocol_whitelist',
  'file',
  '-format_whitelist',
  'mov,mp4,m4a,3gp,3g2,mj2,webm,matroska,avi,ogg,flv,wav,mp3,flac,aac,ac3,aiff,opus,asf,amr,caf,mpc,mpeg,mpegts,mpegvideo,h264,hevc,ivf,wmv,mxf,image2,jpeg_pipe,png_pipe,tiff_pipe,gif,apng,bmp_pipe,webp_pipe,jpegxl_pipe,avif,jp2_pipe,webp,w64',
]
const limits = (size) => {
  let running = 0
  const waiting = []
  return async (fn) => {
    if (running >= size) await new Promise((resolve) => waiting.push(resolve))
    else running++
    try {
      return await fn()
    } finally {
      if (waiting.length) waiting.shift()()
      else running--
    }
  }
}
const probeQueue = limits(4),
  background = limits(3),
  transcode = limits(2)
const children = new Set()
export function stopMedia() {
  for (const child of children) child.kill('SIGKILL')
}
function run(tool, args, onData) {
  return new Promise((resolve, reject) => {
    const child = spawn(tool, ['-v', 'error', ...args], { stdio: ['ignore', 'pipe', 'pipe'] })
    children.add(child)
    const chunks = []
    let errs = '',
      bytes = 0
    child.stdout.on('data', (c) => {
      if (onData) return onData(c)
      bytes += c.length
      if (bytes > 12e6) child.kill('SIGKILL')
      else chunks.push(c)
    })
    child.stderr.on('data', (b) => (errs = (errs + b).slice(-1400)))
    child.on('error', reject)
    child.on('close', (code) => {
      children.delete(child)
      if (code === 0) resolve(Buffer.concat(chunks))
      else reject(Error(errs || 'Cannot read the file.'))
    })
  })
}
const ff = (filename, args, onData) =>
  run(
    'ffmpeg',
    ['-nostdin', '-y', '-threads', '2', '-filter_threads', '2', ...safe, '-i', filename, ...args],
    onData,
  )
// Live WebM and some fragmented phone recordings don't have container durations.
// Scan packet timestamps without decoding frames or keeping a packet list in memory.
async function packetLength(src) {
  let carry = '',
    last = 0
  const line = (s) => {
    const [pts, dur] = s.split(',').map(Number)
    if (Number.isFinite(pts)) last = Math.max(last, pts + (dur || 0))
  }
  await run(
    'ffprobe',
    [...safe, '-show_entries', 'packet=pts_time,duration_time', '-of', 'csv=p=0', src],
    (chunk) => {
      const lines = (carry + chunk).split('\n')
      carry = lines.pop()
      lines.forEach(line)
    },
  )
  line(carry)
  return last
}
export const convertColor = (m) =>
  m.hdr ? ':out_color_matrix=bt709:out_primaries=bt709:out_transfer=bt709' : ''
async function inspect(src, name, id, poster) {
  const { streams, format } = JSON.parse(
    await run('ffprobe', [...safe, '-show_streams', '-show_format', '-of', 'json', src]),
  )
  const v = streams.find((v) => v.codec_type === 'video' && !v.disposition?.attached_pic)
  const a = streams.find((v) => v.codec_type === 'audio')
  if (!v && !a) throw Error('No tracks')
  const fmt = format.format_name.split(',')[0],
    mp4 = fmt === 'mov'
  const image =
    !!v &&
    !a &&
    (fmt === 'image2' ||
      fmt.endsWith('_pipe') ||
      (/^gif|apng|webp/.test(fmt) && Number(v.nb_frames || 1) === 1) ||
      (mp4 && /avif|heic|heif|mif1/.test(format.tags?.major_brand)))
  const type = image ? 'image' : v ? 'video' : 'audio'
  let width = null,
    height = null
  const declared = Number(format.duration) || Number(v?.duration) || Number(a?.duration)
  const duration = image ? null : declared || (await packetLength(src))
  const hdr = ['smpte2084', 'arib-std-b67'].includes(v?.color_transfer)
  if (!image && !(duration > 0 && isFinite(duration))) throw Error('Missing duration')
  if (v) {
    width = v.width
    height = v.height
    if (!width || !height || width * height > 135000000) throw Error('Invalid resolution')
    let rotation = v.side_data_list?.find((d) => d.rotation != null)?.rotation ?? v.tags?.rotate ?? 0
    if (image && v.codec_name === 'mjpeg') {
      const data = JSON.parse(
        await run('ffprobe', [...safe, '-of', 'json', '-show_frames', '-read_intervals', '%+#1', src]),
      )
      const frame = data.frames?.[0]
      rotation = frame?.side_data_list?.find((d) => d.rotation != null)?.rotation ?? rotation
      if (Number(frame?.tags?.Orientation) >= 5) rotation = 90
    }
    if (Math.abs(Math.round(rotation / 90)) % 2) [width, height] = [height, width]
    await ff(src, [
      '-map',
      '0:' + v.index,
      '-frames:v',
      '1',
      '-vf',
      'scale=480:320:force_original_aspect_ratio=decrease' + convertColor({ hdr }),
      '-q:v',
      '3',
      poster,
    ])
    if (!fs.statSync(poster).size) throw Error('Empty picture')
  } else {
    const sample = await ff(src, [
      '-map',
      '0:' + a.index,
      '-t',
      '0.1',
      '-ar',
      '8000',
      '-ac',
      '1',
      '-f',
      's16le',
      '-',
    ])
    if (!sample.length) throw Error('Empty audio')
  }
  let mime = mp4
    ? v
      ? 'video/mp4'
      : 'audio/mp4'
    : {
        wav: 'audio/wav',
        flac: 'audio/flac',
        mp3: 'audio/mpeg',
        ogg: 'audio/ogg',
        matroska: v ? 'video/webm' : 'audio/webm',
      }[fmt]
  if (image)
    mime = { png: 'image/png', mjpeg: 'image/jpeg', webp: 'image/webp', gif: 'image/gif', bmp: 'image/bmp' }[
      v.codec_name
    ]
  const browser = image
    ? !!mime
    : v
      ? (mp4 &&
          v.codec_name === 'h264' &&
          ['yuv420p', 'yuvj420p'].includes(v.pix_fmt) &&
          (!a || ['aac', 'mp3'].includes(a.codec_name))) ||
        (fmt === 'matroska' &&
          ['vp8', 'vp9'].includes(v.codec_name) &&
          (!a || ['opus', 'vorbis'].includes(a.codec_name)))
      : (mp4 && a.codec_name === 'aac') ||
        ['mp3', 'flac', 'wav', 'ogg'].includes(fmt) ||
        (fmt === 'matroska' && a.codec_name === 'opus')
  return {
    info: { id, name, type, duration, width, height, hasAudio: !!a },
    meta: {
      mime: mime ?? 'application/octet-stream',
      browser: browser && !hdr && (image || !!declared),
      hdr,
      video: v?.index,
      sound: a?.index,
    },
  }
}
function commitSource(src, info, meta, poster) {
  const id = info.id
  fs.mkdirSync(file('derived', id), { recursive: true })
  if (info.type !== 'audio') fs.renameSync(poster, file('derived', id + '/poster.jpg'))
  publish(src, file('sources', id))
  db.prepare('INSERT INTO media(id,info,meta) VALUES (?,?,?)').run(
    id,
    JSON.stringify(info),
    JSON.stringify(meta),
  )
  return info
}
async function upload(req) {
  const name = String(req.query.name || 'Imported media')
    .trim()
    .slice(0, 512)
  if (!name) fail('A file name is required.')
  if (+req.headers['content-length'] > maxBytes) fail('Please choose a file under 2 GB.')
  const id = randomUUID(),
    src = file('staging', id),
    poster = src + '.jpg'
  let bytes = 0
  try {
    const gate = new Transform({
      transform(chunk, _, done) {
        bytes += chunk.length
        done(null, bytes <= maxBytes ? chunk : null)
      },
    })
    await pipeline(req, gate, fs.createWriteStream(src, { flags: 'wx' }))
    if (!bytes || bytes > maxBytes) fail('Choose a nonempty file up to 2 GB.')
    let data
    try {
      data = await probeQueue(() => inspect(src, name, id, poster))
    } catch {
      fail('This file cannot be decoded. Choose a valid video, image or audio file.')
    }
    return commitSource(src, data.info, data.meta, poster)
  } finally {
    for (const f of [src, poster]) fs.rmSync(f, { force: true })
  }
}
export const studio = [
  'Lookout.mp4',
  'High Sierra.mp4',
  'Red Valley.mp4',
  'Blue Hour.mp4',
  'Golden Coast.jpg',
  'Daybreak.m4a',
  'In Transit.m4a',
  'Drifting.m4a',
]
const pending = new Map()
function single(key, fn) {
  if (!pending.has(key))
    pending.set(
      key,
      fn().finally(() => pending.delete(key)),
    )
  return pending.get(key)
}
export function addStock(name, useCatalog = true) {
  if (!studio.includes(name)) fail('Unknown library item.', 404)
  return single(name, async () => {
    const row = db
      .prepare("SELECT info FROM media WHERE removed=0 AND json_extract(meta,'$.stock')=?")
      .get(name)
    if (row) return JSON.parse(row.info)
    const id = randomUUID(),
      src = file('staging', id),
      poster = src + '.jpg'
    fs.copyFileSync(path.resolve('public', 'studio', name), src)
    // The bundled library ships with its own precomputed metadata and artwork.
    // Imported user files always go through inspect() and the normal media queue.
    const catalog = path.resolve('server', 'stock', name)
    const descriptor = path.join(catalog, 'media.json')
    if (useCatalog && fs.existsSync(descriptor)) {
      const entry = JSON.parse(fs.readFileSync(descriptor, 'utf8'))
      if (entry.bytes === fs.statSync(src).size) {
        if (entry.info.type !== 'audio') fs.copyFileSync(path.join(catalog, 'poster.jpg'), poster)
        fs.mkdirSync(file('derived', id), { recursive: true })
        for (const part of ['strip.jpg', 'peaks.json']) {
          const from = path.join(catalog, part)
          if (fs.existsSync(from)) fs.copyFileSync(from, file('derived', id + '/' + part))
        }
        return commitSource(src, { ...entry.info, id }, entry.meta, poster)
      }
    }
    const { info, meta } = await probeQueue(() => inspect(src, name, id, poster))
    return commitSource(src, info, { ...meta, stock: name }, poster)
  })
}
async function peaks(src, m, out) {
  const per = Math.max(40, Math.ceil((m.duration * 8000) / 120000))
  const values = []
  let i = 0,
    max = 0,
    tail = null
  await ff(src, ['-map', '0:' + m.sound, '-ac', '1', '-ar', '8000', '-f', 's16le', '-'], (chunk) => {
    if (tail) chunk = Buffer.concat([tail, chunk])
    tail = chunk.length % 2 ? chunk.subarray(-1) : null
    for (let j = 0; j + 1 < chunk.length; j += 2) {
      max = Math.max(max, Math.abs(chunk.readInt16LE(j)))
      if (++i === per) {
        values.push(Math.round(max / 128))
        max = 0
        i = 0
      }
    }
  })
  if (i) values.push(Math.round(max / 128))
  fs.writeFileSync(out, JSON.stringify(values))
}
export async function derive(m, kind) {
  const src = file('sources', m.id)
  if (kind === 'preview' && m.browser) return [src, m.mime]
  const extension =
    kind === 'peaks'
      ? 'json'
      : kind !== 'preview' && kind !== 'proxy'
        ? 'jpg'
        : m.type === 'image'
          ? 'png'
          : m.type === 'audio'
            ? 'm4a'
            : 'mp4'
  const dest = file('derived', m.id + '/' + kind + '.' + extension)
  if (!fs.existsSync(dest))
    await single(dest, () =>
      (kind === 'preview' || kind === 'proxy' ? transcode : background)(async () => {
        const tmp = file('staging', randomUUID() + '.' + extension)
        try {
          if (kind === 'poster')
            await ff(src, [
              '-map',
              '0:' + m.video,
              '-frames:v',
              '1',
              '-vf',
              'scale=480:320:force_original_aspect_ratio=decrease' + convertColor(m),
              '-q:v',
              '3',
              tmp,
            ])
          else if (kind === 'peaks') await peaks(src, m, tmp)
          else if (kind === 'strip') {
            await ff(src, [
              '-map',
              '0:' + m.video,
              '-an',
              '-vf',
              'fps=fps=' +
                24 / m.duration +
                ':round=up,scale=160:90:force_original_aspect_ratio=increase' +
                convertColor(m) +
                ',crop=160:90,tile=6x4',
              '-frames:v',
              '1',
              '-q:v',
              '4',
              tmp,
            ])
          } else if (m.type === 'image') await ff(src, ['-map', '0:' + m.video, '-frames:v', '1', tmp])
          else {
            const opts =
              m.type === 'audio'
                ? []
                : [
                    '-map',
                    '0:' + m.video,
                    '-vf',
                    'scale=' +
                      Math.min(1280, Math.max(m.width, 2)) +
                      ':' +
                      Math.min(1280, Math.max(m.height, 2)) +
                      ':force_original_aspect_ratio=decrease:force_divisible_by=2' +
                      convertColor(m),
                    '-c:v',
                    'libx264',
                    '-preset',
                    'veryfast',
                    '-threads',
                    '3',
                    '-g',
                    '30',
                    '-pix_fmt',
                    'yuv420p',
                    '-crf',
                    '18',
                  ]
            if (m.hasAudio) opts.push('-map', '0:' + m.sound, '-c:a', 'aac', '-b:a', '192k')
            await ff(src, [...opts, '-movflags', '+faststart', tmp])
          }
          fs.renameSync(tmp, dest)
        } finally {
          fs.rmSync(tmp, { force: true })
        }
      }),
    )
  return [dest, null]
}
export function mediaRoutes(app) {
  app.get('/api/media', (req, res) =>
    res.json({
      media: db
        .prepare('SELECT info FROM media WHERE removed=0 ORDER BY rowid')
        .all()
        .map((r) => JSON.parse(r.info)),
    }),
  )
  app.post('/api/media', async (req, res) => res.status(201).json(await upload(req)))
  app.post('/api/studio/:name', async (req, res) => res.status(201).json(await addStock(req.params.name)))
  app.get('/api/media/:id/:kind', async (req, res) => {
    const { id, kind } = req.params,
      m = required(getSource(id))
    res.setHeader('X-Content-Type-Options', 'nosniff')
    if (kind === 'file') {
      res.type(m.mime)
      return res.sendFile(file('sources', id), { cacheControl: false, dotfiles: 'allow' })
    }
    required(
      kind === 'preview' ||
        kind === 'proxy' ||
        (kind === 'peaks' && m.hasAudio) ||
        (kind === 'poster' && m.width) ||
        (kind === 'strip' && m.type === 'video'),
    )
    const [url, mime] = await derive(m, kind)
    if (mime) res.type(mime)
    res.sendFile(url, { maxAge: '1d', dotfiles: 'allow' })
  })
  app.delete('/api/media/:id', (req, res) => {
    const id = req.params.id
    required(getSource(id))
    const inUse = db
      .prepare(
        `SELECT 1 FROM projects p WHERE EXISTS (
      SELECT 1 FROM json_each(p.data,'$.clips') WHERE json_extract(value,'$.mediaId')=?
      UNION ALL SELECT 1 FROM json_each(p.data,'$.audio') WHERE json_extract(value,'$.mediaId')=?
      UNION ALL SELECT 1 FROM json_each(p.data,'$.overlays') WHERE json_extract(value,'$.mediaId')=?
    )`,
      )
      .get(id, id, id)
    if (inUse) fail('Remove this source from all projects before deleting it.', 409)
    db.prepare('UPDATE media SET removed=1 WHERE id=?').run(id)
    sweep()
    res.status(204).end()
  })
}
