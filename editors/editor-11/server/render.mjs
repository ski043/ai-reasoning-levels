import { spawn } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { createCanvas, GlobalFonts } from '@napi-rs/canvas'
import { randomUUID } from 'node:crypto'
import { convertColor } from './media.mjs'
import { db, file, getJob, getSource, sweep, publish, fail, required } from './store.mjs'
import {
  duration,
  end,
  lengthOf,
  visible,
  audible,
  playbackClips,
  fontFiles,
  sourceRect,
  geometry,
  offset,
  titleBitmap,
} from '../shared/edit.js'

for (const [name, font] of Object.entries(fontFiles)) {
  GlobalFonts.registerFromPath(path.resolve('node_modules/@fontsource', font), 'Vela' + name)
}
const dec = (x) => String(+x.toFixed(8))
const seconds = (x) => Math.max(0, x).toFixed(6)
const tempo = (s) => {
  const chain = []
  while (s > 2) {
    chain.push('atempo=2')
    s /= 2
  }
  while (s < 0.5) {
    chain.push('atempo=0.5')
    s /= 0.5
  }
  if (s !== 1) chain.push('atempo=' + s)
  return chain
}
function colorFilters(i) {
  const filters = []
  const matrix = (m) =>
    filters.push('colorchannelmixer=' + m.map((row) => [...row.map(dec), 0].join(':')).join(':'))
  if ((i.saturation ?? 1) !== 1) {
    const s = i.saturation,
      w = [0.213, 0.715, 0.072]
    matrix(w.map((_, j) => w.map((k, h) => k * (1 - s) + (j === h ? s : 0))))
  }
  if (i.sepia) {
    const s = i.sepia
    matrix(
      [
        [0.393, 0.769, 0.189],
        [0.349, 0.686, 0.168],
        [0.272, 0.534, 0.131],
      ].map((row, j) => row.map((k, h) => k * s + (j === h ? 1 - s : 0))),
    )
  }
  const b = i.brightness ?? 1,
    c = i.contrast ?? 1
  if (b !== 1 || c !== 1) {
    const expr = 'clip((val*' + b + '-127.5)*' + c + '+127.5,0,255)'
    filters.push("lutrgb=r='" + expr + "':g='" + expr + "':b='" + expr + "'")
  }
  return filters
}
// Render windows are indexed in absolute output frames. Long projects with many
// cuts are partitioned to keep the number of concurrent decoder contexts bounded.
const frame = (t, fps) => Math.ceil(t * fps - 1e-7)
function windows(p) {
  const events = ['clips', 'overlays', 'titles', 'audio']
    .flatMap((k) => p[k] || [])
    .map((i) => frame(i.start, p.fps))
    .sort((a, b) => a - b)
  const ranges = [0]
  let count = 0
  for (const f of events)
    if (++count >= 26 && f > ranges.at(-1)) {
      ranges.push(f)
      count = 1
    }
  const total = Math.max(1, frame(lengthOf(p), p.fps))
  return ranges.filter((f) => f < total).map((f, k) => [f, Math.min(total, ranges[k + 1] ?? total)])
}
function graph(p, work, [first, last], dest, intermediate) {
  const { width: W, height: H, fps } = p,
    base = first / fps,
    finish = last / fps
  const count = last - first,
    span = count / fps
  const odd = W % 2 || H % 2,
    format = odd ? 'yuv444p' : 'yuv420p'
  const input = [],
    filters = [
      `color=black:s=${W}x${H}:r=${fps},format=${format},trim=end_frame=${count}[base]`,
      `anullsrc=r=48000:cl=stereo,atrim=end_sample=${Math.round(finish * 48000) - Math.round(base * 48000)}[silence]`,
    ]
  let video = 'base',
    audio = ['silence'],
    index = 0
  for (const lane of ['clips', 'overlays', 'titles', 'audio']) {
    for (const item of p[lane] || []) {
      if (end(item) <= base + 1e-8 || item.start >= finish - 1e-8 || !visible(p, lane, item)) continue
      const title = lane === 'titles',
        m = title ? null : required(getSource(item.mediaId, true))
      const still = title || m.type === 'image',
        speed = item.speed ?? 1
      const start = Math.max(0, frame(item.start, fps) - first),
        stop = Math.min(count, frame(end(item), fps) - first)
      const picture = lane !== 'audio' && stop > start
      const sound = m?.hasAudio && audible(p, lane, item)
      if (!picture && !sound) continue
      const id = index++,
        d = duration(item),
        past = Math.max(0, base - item.start)
      const sourceAt = (item.in ?? 0) + past * speed
      // Retain the frame straddling a non-aligned in point, including the last
      // partial frame of a source. FFmpeg seeks relative to the requested time.
      const lead = picture && !still ? Math.min(0.35, sourceAt) : 0
      const samples = Math.max(
        1,
        Math.round((Math.min(finish, end(item)) - Math.max(base, item.start)) * 48000),
      )
      let src = title ? path.join(work, 'text-' + id + '.png') : file('sources', m.id)
      if (title) {
        const { canvas } = titleBitmap(p, item, createCanvas)
        fs.writeFileSync(src, canvas.toBuffer('image/png'))
      }
      input.push('-threads', '2', '-protocol_whitelist', 'file')
      if (!still) {
        if (sourceAt > lead) input.push('-ss', seconds(sourceAt - lead))
        input.push(
          '-t',
          seconds((Math.min(finish, end(item)) - Math.max(base, item.start)) * speed + lead + 0.12),
        )
      }
      input.push('-i', src)
      if (sound) {
        const a = [
          'aresample=48000:async=1:first_pts=0',
          'aformat=sample_fmts=fltp:channel_layouts=stereo',
          'atrim=start_sample=' + Math.round(lead * 48000),
          'asetpts=PTS-STARTPTS',
          ...tempo(speed),
          'atrim=end_sample=' + samples,
          'asetpts=PTS-STARTPTS+' + Math.round(past * 48000),
          'volume=' + item.volume,
        ]
        const fadeIn = item.mixIn ?? item.fadeIn,
          fadeOut = item.mixOut ?? item.fadeOut
        if (fadeIn) a.push('afade=t=in:st=0:d=' + seconds(fadeIn))
        if (fadeOut) a.push('afade=t=out:st=' + seconds(d - fadeOut) + ':d=' + seconds(fadeOut))
        a.push(
          'asetpts=PTS-STARTPTS',
          'adelay=' + Math.max(0, Math.round((item.start - base) * 48000)) + 'S:all=1',
        )
        filters.push('[' + id + ':' + m.sound + ']' + a.join(',') + '[s' + id + ']')
        audio.push('s' + id)
      }
      if (!picture) continue
      const v = []
      if (still) v.push('setpts=PTS-STARTPTS')
      else v.push('settb=AVTB', 'setpts=(PTS-' + Math.round(lead * 1000000) + ')/' + speed)
      if (!title) {
        const { w, h } = geometry(p, item, m)
        const crop = sourceRect(item, m)
        if (crop.width !== m.width || crop.height !== m.height)
          v.push(`crop=${crop.width}:${crop.height}:${crop.x}:${crop.y}:exact=1`)
        if (w * h > 120000000) fail('The scaled layer is too large. Reduce its scale.')
        v.push(`scale=${w}:${h}:flags=bicubic${convertColor(m) || ':out_color_matrix=bt709'}`, 'setsar=1')
      }
      const color = colorFilters(item)
      const needsRGB = title || still || color.length || item.rotation || item.opacity < 1
      if (needsRGB) v.push('format=rgba', ...color)
      if (item.flipX) v.push('hflip')
      if (item.flipY) v.push('vflip')
      if (item.rotation) {
        const rad = dec((item.rotation * Math.PI) / 180)
        v.push(`rotate=${rad}:ow=ceil(rotw(${rad})):oh=ceil(roth(${rad})):c=none`)
      }
      if (item.opacity != null && item.opacity !== 1) v.push('colorchannelmixer=aa=' + item.opacity)
      v.push('format=' + (odd ? 'yuva444p' : 'yuva420p'))
      // Extend images and hold the last real frame when a phone recording has a short video stream.
      if (still) v.push('loop=loop=-1:size=1:start=0', 'settb=AVTB', 'setpts=N/(' + fps + '*TB)')
      else v.push('tpad=stop_mode=clone:stop_duration=' + seconds(span + 1))
      v.push(
        'fps=' + fps + ':start_time=0:round=up',
        'trim=end_frame=' + (stop - start),
        'setpts=PTS-STARTPTS+' + Math.round(past * fps),
      )
      if (item.fadeIn) v.push('fade=in:alpha=1:st=0:d=' + seconds(item.fadeIn))
      if (item.fadeOut)
        v.push('fade=out:alpha=1:st=' + seconds(d - item.fadeOut) + ':d=' + seconds(item.fadeOut))
      v.push('setpts=PTS-STARTPTS+' + start)
      filters.push('[' + id + ':' + (title ? 0 : m.video) + ']' + v.join(',') + '[i' + id + ']')
      const [dx, dy] = offset(item, W, H)
      const slide = (a) =>
        a ? '+' + a + '*pow(max(0,1-(t+' + dec(base) + '-' + dec(item.start) + ')/0.55),3)' : ''
      const ease = (u) => 'pow(clip(' + u + ',0,1),2)*(3-2*clip(' + u + ',0,1))'
      const pushIn = item.pushIn
        ? '+' + W + '*(1-' + ease('(t+' + dec(base) + '-' + dec(item.start) + ')/' + dec(item.pushIn)) + ')'
        : ''
      const pushOut = item.pushOut
        ? '-' + W + '*(1-' + ease('(' + dec(end(item)) + '-t-' + dec(base) + ')/' + dec(item.pushOut)) + ')'
        : ''
      const x = dec((item.x ?? 0.5) * W) + '-w/2' + slide(dx) + pushIn + pushOut,
        y = dec((item.y ?? 0.5) * H) + '-h/2' + slide(dy)
      filters.push(
        `[${video}][i${id}]overlay=x='${x}':y='${y}':format=${odd ? 'yuv444' : 'yuv420'}:alpha=straight:enable='between(n,${start},${stop - 1})'[v${id}]`,
      )
      video = 'v' + id
    }
  }
  filters.push(
    audio.map((k) => '[' + k + ']').join('') +
      'amix=inputs=' +
      audio.length +
      ':duration=first:normalize=0[mix]',
  )
  const script = path.join(work, 'timeline.txt')
  fs.writeFileSync(script, filters.join(';\n'))
  return [
    ...input,
    '-filter_complex_threads',
    '2',
    '-/filter_complex',
    script,
    '-map',
    '[' + video + ']',
    '-map',
    '[mix]',
    '-c:v',
    'libx264',
    '-crf',
    '17',
    '-preset',
    'veryfast',
    '-threads',
    '4',
    '-pix_fmt',
    format,
    '-colorspace',
    'bt709',
    '-color_trc',
    'bt709',
    '-color_primaries',
    'bt709',
    '-r',
    String(fps),
    ...(intermediate ? ['-c:a', 'pcm_s16le'] : ['-c:a', 'aac', '-b:a', '192k', '-movflags', '+faststart']),
    dest,
  ]
}
const active = new Map()
function save(j) {
  db.prepare('UPDATE exports SET data=? WHERE id=?').run(JSON.stringify(j), j.id)
}
function encode(entry, args, onTime) {
  return new Promise((resolve, reject) => {
    const child = spawn(
      'ffmpeg',
      ['-nostdin', '-y', '-v', 'error', '-stats_period', '0.25', '-progress', 'pipe:1', ...args],
      { stdio: ['ignore', 'pipe', 'pipe'] },
    )
    entry.child = child
    let log = '',
      carry = ''
    child.stderr.on('data', (b) => (log = (log + b).slice(-3500)))
    child.stdout.on('data', (b) => {
      const lines = (carry + b).split('\n')
      carry = lines.pop()
      for (const line of lines)
        if (line.startsWith('out_time_us=') && !entry.cancelled) onTime(Number(line.split('=')[1]) / 1e6)
    })
    child.on('error', reject)
    child.on('close', (code) => (code === 0 ? resolve() : reject(Error(log || 'Encoder stopped.'))))
  })
}
async function render(entry, p) {
  const j = entry.job
  const work = fs.mkdtempSync(file('staging', 'job-'))
  const dest = path.join(work, 'movie.mp4')
  const ranges = windows(p),
    mux = ranges.length > 1
  p = { ...p, clips: playbackClips(p) }
  const progress = (value) => {
    value = Math.min(0.995, value)
    if (value > j.progress + 0.001 && !entry.cancelled) {
      j.progress = value
      save(j)
    }
  }
  try {
    let list = ''
    for (let k = 0; k < ranges.length; k++) {
      const out = mux ? path.join(work, k + '.mov') : dest
      const args = graph(p, work, ranges[k], out, mux)
      await encode(entry, args, (t) => progress(((ranges[k][0] / p.fps + t) / lengthOf(p)) * (mux ? 0.96 : 1)))
      if (entry.cancelled) return
      list += "file '" + k + ".mov'\nduration " + seconds((ranges[k][1] - ranges[k][0]) / p.fps) + '\n'
    }
    if (mux) {
      const manifest = path.join(work, 'parts.txt')
      fs.writeFileSync(manifest, list)
      await encode(
        entry,
        [
          '-f',
          'concat',
          '-i',
          manifest,
          '-c:v',
          'copy',
          '-c:a',
          'aac',
          '-b:a',
          '192k',
          '-movflags',
          '+faststart',
          dest,
        ],
        (t) => progress(0.96 + (0.04 * t) / lengthOf(p)),
      )
    }
    if (!entry.cancelled) {
      publish(dest, file('renders', j.id + '.mp4'))
      Object.assign(j, { status: 'done', progress: 1 })
      save(j)
    }
  } finally {
    fs.rmSync(work, { recursive: true, force: true })
  }
}
let stopped = false
export function stopExports() {
  stopped = true
  for (const entry of active.values()) {
    entry.cancelled = true
    entry.child?.kill('SIGKILL')
  }
}
export function pump() {
  while (!stopped && active.size < 2) {
    const row = db
      .prepare(
        "SELECT data,snapshot FROM exports WHERE json_extract(data,'$.status')='queued' ORDER BY rowid LIMIT 1",
      )
      .get()
    if (!row) break
    const job = JSON.parse(row.data),
      entry = { job }
    job.status = 'running'
    save(job)
    active.set(job.id, entry)
    render(entry, JSON.parse(row.snapshot))
      .catch((err) => {
        if (entry.cancelled) return
        console.error('Render failed:', err.message)
        job.status = 'failed'
        job.error =
          err.status === 400
            ? err.message
            : 'Encoding failed. Check your media files, available disk space and output dimensions.'
        save(job)
      })
      .finally(() => {
        active.delete(job.id)
        if (!stopped) {
          sweep()
          setImmediate(pump)
        }
      })
  }
}
export function launch(project) {
  if (!lengthOf(project)) fail('Add a clip, audio or title before exporting.')
  const j = { id: randomUUID(), projectId: project.id, status: 'queued', progress: 0, error: null }
  db.prepare('INSERT INTO exports(id,data,snapshot) VALUES (?,?,?)').run(
    j.id,
    JSON.stringify(j),
    JSON.stringify(project),
  )
  setImmediate(pump)
  return j
}
export function cancel(id) {
  const job = required(getJob(id))
  if (!['queued', 'running'].includes(job.status)) fail('This export has already ended.', 409)
  const entry = active.get(id)
  if (entry) {
    entry.cancelled = true
    entry.child?.kill('SIGKILL')
  }
  job.status = 'cancelled'
  save(job)
  sweep()
  return job
}
