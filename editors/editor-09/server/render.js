import { createCanvas, GlobalFonts } from '@napi-rs/canvas'
import fs from 'node:fs'
import {
  flags,
  fonts,
  fontFile,
  dimensions,
  duration,
  drawText,
  end,
  speed,
  length,
  lanes,
} from '../shared/model.js'
import { run, input } from './media.js'
for (const [name, spec] of Object.entries(fonts))
  GlobalFonts.registerFromPath('node_modules/@fontsource/' + fontFile(spec), 'Rivet' + name)
const f = (n) => Number(n).toFixed(8)
const frame = (s, fps) => Math.ceil(s * fps - 1e-7)
function grading(c) {
  const a = c.contrast ?? 1,
    b = c.brightness ?? 1,
    s = c.saturation ?? 1,
    filters = []
  if (a !== 1 || b !== 1) {
    const lut = `'(val*${b}-127.5)*${a}+127.5'`
    filters.push('lutrgb=r=' + lut + ':g=' + lut + ':b=' + lut)
  }
  if (s !== 1) {
    filters.push(
      'colorchannelmixer=' +
        [0, 1, 2]
          .flatMap((i) => [0.2126, 0.7152, 0.0722, 0].map((k, j) => f((i === j ? s : 0) + k * (1 - s))))
          .join(':'),
    )
  }
  if (c.opacity != null && c.opacity !== 1) filters.push('colorchannelmixer=aa=' + c.opacity)
  return filters
}
function fades(c, offset, audio = false) {
  if (audio && c.soundOut) c = { ...c, fadeOut: c.soundOut }
  const res = []
  for (const [type, d, start] of [
    ['in', c.fadeIn, 0],
    ['out', c.fadeOut, length(c) - c.fadeOut],
  ]) {
    if (!d) continue
    const st = start - offset
    if (type === 'in' && st + d <= 0) continue
    // Shift the filter clock forward if a segment begins inside the fade.
    const shift = Math.max(0, -st),
      pts = audio ? 'asetpts' : 'setpts'
    if (shift) res.push(pts + '=PTS+' + f(shift) + '/TB')
    res.push(
      `${audio ? 'afade' : 'fade'}=t=${type}:st=${f(Math.max(0, st))}:d=${f(d)}${audio ? '' : ':alpha=1'}`,
    )
    if (shift) res.push(pts + '=PTS-' + f(shift) + '/TB')
  }
  return res
}
// Sum linear ramps instead of nesting expressions for long keyframe sequences.
function axis(c, key, extent, origin) {
  if (!c.motion?.length) return f((c[key] ?? 0.5) * extent)
  let expr = f(c.motion[0][key] * extent)
  for (let i = 1; i < c.motion.length; i++) {
    const a = c.motion[i - 1],
      b = c.motion[i],
      delta = (b[key] - a[key]) * extent
    if (!delta) continue
    const start = c.start - origin + a.at * length(c)
    expr +=
      '+' +
      f(delta) +
      '*clip((t-(' +
      f(start) +
      '))/' +
      f(Math.max(0.000001, (b.at - a.at) * length(c))) +
      ',0,1)'
  }
  return expr
}
function titleFile(dir, p, c, i) {
  const canvas = createCanvas(p.width, p.height),
    ctx = canvas.getContext('2d')
  ctx.translate(p.width / 2, p.height / 2)
  drawText(ctx, c.motion?.length ? { ...c, x: 0.5, y: 0.5 } : c, p)
  const file = dir + '/' + i + '.png'
  fs.writeFileSync(file, canvas.toBuffer('image/png'))
  return file
}
async function section(p, entries, from, to, dir, media, signal, report) {
  const { fps, width: W, height: H } = p,
    count = to - from,
    seconds = count / fps
  const args = ['-filter_complex_threads', '3'],
    graph = [
      `color=black:s=${W + (W % 2)}x${H + (H % 2)}:r=${fps}:d=${f(seconds + 0.1)},format=rgba,crop=${W}:${H}[v0]`,
      `anullsrc=r=48000:cl=stereo,atrim=end_sample=${Math.round((to * 48000) / fps) - Math.round((from * 48000) / fps)}[a0]`,
    ]
  let inputs = 0,
    video = 0,
    audio = 0
  for (const { k, c } of entries) {
    const state = flags(p, k, c),
      title = k === 'titles',
      m = title ? null : media(c.mediaId)
    const sound = m?.info.hasAudio && !state.muted && !c.muted && c.volume > 0
    const visual = k !== 'audio' && !state.hidden
    if (!sound && !visual) continue
    const still = title || m.info.type === 'image',
      offset = Math.max(0, from / fps - c.start)
    const start = Math.max(0, frame(c.start, fps) - from),
      stop = Math.min(count, frame(end(c), fps) - from)
    if (!still)
      args.push(
        '-ss',
        f(c.in + offset * speed(c)),
        '-t',
        f(Math.min(length(c) - offset, seconds) * speed(c) + 0.08),
      )
    else args.push('-framerate', String(fps))
    args.push(...input(title ? titleFile(dir, p, c, inputs) : m.file))
    if (visual && stop > start) {
      const filters = []
      if (!still)
        filters.push('setpts=(PTS-STARTPTS)/' + speed(c), 'fps=' + fps + ':start_time=0:round=near')
      filters.push('format=rgba')
      if (!title) {
        const [w, h] = dimensions(p, m.info, c)
        filters.push('scale=' + w + ':' + h, 'setsar=1')
        if (c.flip) filters.push('hflip')
        if (c.rotation) {
          const r = f((c.rotation * Math.PI) / 180)
          filters.push(`rotate=${r}:ow=ceil(rotw(${r})):oh=ceil(roth(${r})):c=black@0`)
        }
      }
      filters.push(
        ...grading(c),
        'tpad=stop_mode=clone:stop_duration=' + f((stop - start + 2) / fps),
        'trim=end_frame=' + (stop - start),
        ...fades(c, offset),
        'setpts=PTS-STARTPTS+' + start,
      )
      graph.push(`[${inputs}:V:0]${filters.join(',')}[fg${video}]`)
      const fixed = title && !c.motion?.length,
        x = fixed ? W / 2 : axis(c, 'x', W, from / fps),
        y = fixed ? H / 2 : axis(c, 'y', H, from / fps)
      graph.push(
        `[v${video}][fg${video}]overlay=x='round(${x}-w/2)':y='round(${y}-h/2)':format=rgb:eof_action=pass:enable='between(n,${start},${stop - 1})'[v${video + 1}]`,
      )
      video++
    }
    if (sound) {
      const filters = [
        'aresample=48000:async=1:first_pts=0',
        'aformat=sample_fmts=fltp:channel_layouts=stereo',
        'atrim=duration=' + f((length(c) - offset) * speed(c)),
        'asetpts=PTS-STARTPTS',
      ]
      let rate = speed(c)
      while (rate < 0.5) {
        filters.push('atempo=0.5')
        rate *= 2
      }
      while (rate > 2) {
        filters.push('atempo=2')
        rate /= 2
      }
      if (rate !== 1) filters.push('atempo=' + rate)
      filters.push(
        'atrim=duration=' + f(length(c) - offset),
        'volume=' + c.volume,
        ...fades(c, offset, true),
        'adelay=' + Math.max(0, Math.round((c.start - from / fps) * 48000)) + 'S:all=1',
      )
      graph.push(`[${inputs}:a:0]${filters.join(',')}[a${++audio}]`)
    }
    inputs++
  }
  graph.push(
    Array.from({ length: audio + 1 }, (_, i) => '[a' + i + ']').join('') +
      'amix=inputs=' +
      (audio + 1) +
      ':normalize=0:duration=first[a]',
  )
  const graphfile = dir + '/filters.txt'
  fs.writeFileSync(graphfile, graph.join(';\n'))
  await run(
    [
      ...args,
      '-/filter_complex',
      graphfile,
      '-map',
      '[v' + video + ']',
      '-frames:v',
      String(count),
      '-c:v',
      'libx264',
      '-threads',
      '4',
      '-preset',
      'veryfast',
      '-crf',
      '17',
      '-pix_fmt',
      W % 2 || H % 2 ? 'yuv444p' : 'yuv420p',
      '-r',
      String(fps),
      dir + '/' + from + '.mp4',
      '-map',
      '[a]',
      '-c:a',
      'pcm_f32le',
      '-f',
      'f32le',
      dir + '/' + from + '.raw',
      '-progress',
      'pipe:1',
    ],
    {
      signal,
      onData: (d) => {
        const n = /frame=(\d+)/.exec(d)
        if (n) report((from + Number(n[1])) * 0.94)
      },
    },
  )
}
export async function render(p, dir, media, signal, progress) {
  const total = Math.max(1, frame(duration(p), p.fps))
  const entries = lanes.flatMap((k) =>
    [...(p[k] || [])].sort((a, b) => (a.track || 0) - (b.track || 0)).map((c) => ({ k, c })),
  )
  // Limit concurrent decoders and filter buffers for long edits.
  const starts = entries.map(({ c }) => frame(c.start, p.fps)).sort((a, b) => a - b)
  const bounds = [0]
  for (let i = 12; i < starts.length; i += 12)
    if (starts[i] > bounds.at(-1) && starts[i] < total) bounds.push(starts[i])
  bounds.push(total)
  const list = [],
    raw = dir + '/mix.raw'
  for (let i = 0; i < bounds.length - 1; i++) {
    const a = bounds[i],
      b = bounds[i + 1]
    await section(
      p,
      entries.filter(({ c }) => c.start < b / p.fps && end(c) > a / p.fps),
      a,
      b,
      dir,
      media,
      signal,
      (n) => progress(n / total),
    )
    list.push("file '" + a + ".mp4'", 'duration ' + f((b - a) / p.fps))
    const segment = dir + '/' + a + '.raw'
    for await (const chunk of fs.createReadStream(segment)) fs.appendFileSync(raw, chunk)
    fs.unlinkSync(segment)
  }
  progress(0.95)
  fs.writeFileSync(dir + '/list.txt', list.join('\n') + '\n')
  await run(
    [
      '-f',
      'concat',
      '-safe',
      '1',
      '-i',
      dir + '/list.txt',
      '-f',
      'f32le',
      '-ar',
      '48000',
      '-ac',
      '2',
      '-i',
      raw,
      '-map',
      '0:v',
      '-map',
      '1:a',
      '-c:v',
      'copy',
      '-c:a',
      'aac',
      '-b:a',
      '192k',
      '-movflags',
      '+faststart',
      dir + '/final.mp4',
    ],
    { signal },
  )
}
