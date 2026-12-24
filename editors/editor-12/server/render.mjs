import { spawn } from 'node:child_process'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { createInterface } from 'node:readline'
import { fileURLToPath } from 'node:url'
import { createCanvas, GlobalFonts } from '@napi-rs/canvas'
import { drawTitle, fonts, measureTitle } from './title.mjs'
import { transitionPlan, transitionEnvelope } from './transitions.mjs'

const sampleRate = 48000
const samples = (seconds) => Math.round(seconds * sampleRate)
const frame = (seconds, fps) => Math.ceil(seconds * fps - 1e-7)
const sec = (value) => value.toFixed(8)
const minPixel = (n) => Math.max(1, Math.round(n))

for (const name of fonts) {
  const slug = name.toLowerCase().replaceAll(' ', '-')
  for (const weight of [400, 700]) {
    for (const style of ['normal', 'italic']) {
      const path = new URL(`../public/fonts/${slug}-${weight}-${style}.ttf`, import.meta.url)
      GlobalFonts.registerFromPath(fileURLToPath(path), name, { weight, style })
    }
  }
}

function ffmpeg(args, signal, progress) {
  signal?.throwIfAborted()
  return new Promise((resolve, reject) => {
    const child = spawn(
      'ffmpeg',
      [
        '-hide_banner',
        '-nostdin',
        '-loglevel',
        'error',
        '-y',
        '-progress',
        'pipe:1',
        '-stats_period',
        '0.2',
        '-nostats',
        ...args
      ],
      { stdio: ['ignore', 'pipe', 'pipe'] }
    )
    const abort = () => child.kill('SIGKILL')
    signal?.addEventListener('abort', abort, { once: true })
    let diagnostics = ''
    child.stderr.setEncoding('utf8').on('data', (data) => {
      diagnostics = (diagnostics + data).slice(-4000)
    })
    createInterface({ input: child.stdout }).on('line', (line) => {
      if (line.startsWith('out_time_us=')) {
        const time = Number(line.slice('out_time_us='.length))
        if (Number.isFinite(time) && time > 0) progress(time / 1e6)
      }
    })
    child.on('error', reject)
    child.on('close', (code) => {
      signal?.removeEventListener('abort', abort)
      if (signal?.aborted) reject(signal.reason)
      else if (code !== 0) {
        const message = diagnostics.includes('No space left on device')
          ? 'The server ran out of storage while making this export.'
          : 'The video could not be rendered. Check the source files and try again.'
        reject(new Error(message, { cause: new Error(diagnostics || `FFmpeg exited with code ${code}`) }))
      } else resolve()
    })
  })
}

// A timeline can contain hundreds of cuts and captions. Bound the number of
// inputs opened and decoded at once by dividing it on the project frame grid.
// Items spanning a boundary keep their original source offset and fade phase.
function schedule(project, media) {
  const { fps } = project
  const entries = []
  const shots = [...project.clips].sort((a, b) => a.start - b.start)
  const plan = transitionPlan(shots)
  let end = 0
  for (const lane of ['clips', 'overlays', 'titles', 'audio']) {
    for (const item of lane === 'clips' ? shots : (project[lane] ?? [])) {
      const source = lane === 'titles' ? null : media[item.mediaId]
      const speed = item.speed ?? 1
      const duration = source ? (item.out - item.in) / speed : item.end - item.start
      const stop = item.start + duration
      const picture = lane !== 'audio' && item.opacity !== 0
      const sound = source?.hasAudio && !item.muted && item.volume !== 0
      end = Math.max(stop, end)
      const incoming = lane === 'clips' && plan.get(item.id)?.incoming
      const envelope = lane === 'clips' ? transitionEnvelope(plan, item) : null
      if (incoming && incoming.type !== 'dip') {
        // An extra picture-only layer draws the incoming source over the
        // outgoing shot. A negative source time holds its first decoded frame.
        const start = item.start - incoming.duration
        const preroll = {
          ...item,
          start,
          in: item.in - incoming.duration * speed,
          opacity: item.fadeIn ? 0 : item.opacity,
          fadeIn: 0,
          fadeOut: 0
        }
        entries.push({
          item: preroll,
          source,
          speed,
          duration: incoming.duration,
          stop: item.start,
          picture: true,
          sound: false,
          load: 2,
          transition: incoming.type
        })
      }
      if (!picture && !sound) continue
      const load = !source
        ? 0.25
        : !picture
          ? 0.5
          : source.type === 'image'
            ? 1
            : Math.max(1, (source.width * source.height) / 2073600)
      entries.push({ item, source, speed, duration, stop, picture, sound, load, envelope })
    }
  }
  const total = Math.max(1, frame(end, fps))
  const cuts = [0]
  let load = 0
  for (const entry of [...entries].sort((a, b) => a.item.start - b.item.start)) {
    const at = frame(entry.item.start, fps)
    if (load + entry.load > 12 && at > cuts.at(-1) && at < total) {
      cuts.push(at)
      load = 0
    }
    load += entry.load
  }
  cuts.push(total)
  return { entries, cuts, end: end || 1 / fps, total }
}

async function rasterTitle(title, project, path) {
  const { width, height } = project
  const measure = createCanvas(1, 1).getContext('2d')
  const bounds = measureTitle(measure, title, width, height)
  // Retain room for the font's bearings and for soft shadows, but avoid a
  // transparent full-resolution video stream for every subtitle.
  const pad = Math.ceil(title.size * height * 0.65) + 2
  const x = Math.max(0, Math.floor(bounds.x) - pad)
  const y = Math.max(0, Math.floor(bounds.y) - pad)
  const right = Math.min(width, Math.ceil(bounds.x + bounds.width) + pad)
  const bottom = Math.min(height, Math.ceil(bounds.y + bounds.height) + pad)
  const canvas = createCanvas(minPixel(right - x), minPixel(bottom - y))
  const ctx = canvas.getContext('2d')
  ctx.translate(-x, -y)
  drawTitle(ctx, title, width, height)
  await writeFile(path, await canvas.encode('png'))
  return { x, y, filters: ['format=rgba'] }
}

function corrections(item) {
  const filters = []
  const { brightness = 1, contrast = 1, saturation = 1, opacity = 1 } = item
  // Match CSS brightness(), contrast(), saturate() in sRGB. FFmpeg's eq
  // filter operates on luma and chroma instead and would shift the hues.
  if (brightness !== 1 || contrast !== 1) {
    const curve = `'(clip(val*${brightness},0,255)-127.5)*${contrast}+127.5'`
    filters.push(`lutrgb=r=${curve}:g=${curve}:b=${curve}`)
  }
  if (saturation !== 1 || opacity !== 1) {
    const [r, g, b] = [0.213, 0.715, 0.072].map((c) => c * (1 - saturation))
    filters.push(
      `colorchannelmixer=rr=${r + saturation}:rg=${g}:rb=${b}:` +
        `gr=${r}:gg=${g + saturation}:gb=${b}:br=${r}:bg=${g}:bb=${b + saturation}:aa=${opacity}`
    )
  }
  return filters
}

function pictureLayout(item, source, project) {
  const { width, height } = project
  const { width: iw, height: ih } = source
  const scale = Math.min(width / iw, height / ih) * (item.scale ?? 1)
  const angle = ((item.rotation ?? 0) * Math.PI) / 180
  const s = Math.sin(angle),
    c = Math.cos(angle)
  const flip = item.flipX ? -1 : 1
  const cx = width * (item.x ?? 0.5),
    cy = height * (item.y ?? 0.5)
  const filters = []

  // Inverse-map the four corners of the canvas into the original source.
  // Crop there, before a large zoom can allocate many offscreen 4K frames.
  const us = [],
    vs = []
  for (const x of [-cx, width - cx]) {
    for (const y of [-cy, height - cy]) {
      us.push(iw / 2 + (flip * (x * c + y * s)) / scale)
      vs.push(ih / 2 + (y * c - x * s) / scale)
    }
  }
  const left = Math.max(0, Math.floor(Math.min(...us)) - 2)
  const top = Math.max(0, Math.floor(Math.min(...vs)) - 2)
  const right = Math.min(iw, Math.ceil(Math.max(...us)) + 2)
  const bottom = Math.min(ih, Math.ceil(Math.max(...vs)) + 2)
  if (left > 0 || top > 0 || right < iw || bottom < ih) {
    filters.push(
      `crop=ceil(iw*${(right - left) / iw}):ceil(ih*${(bottom - top) / ih}):` +
        `floor(iw*${left / iw}):floor(ih*${top / ih}):exact=1`
    )
  }
  let w = minPixel((right - left) * scale),
    h = minPixel((bottom - top) * scale)
  filters.push(`scale=${w}:${h}:flags=bicubic`, 'setsar=1', 'format=rgba', ...corrections(item))
  if (item.flipX) filters.push('hflip')
  if (Math.abs(item.rotation) === 180) filters.push('hflip', 'vflip')
  else if (Math.abs(item.rotation) === 90) {
    filters.push(`transpose=${item.rotation > 0 ? 'clock' : 'cclock'}`)
    ;[w, h] = [h, w]
  } else if (angle) {
    const rw = Math.ceil(w * Math.abs(c) + h * Math.abs(s))
    const rh = Math.ceil(w * Math.abs(s) + h * Math.abs(c))
    filters.push(`rotate=${angle}:ow=${rw}:oh=${rh}:c=black@0`)
    w = rw
    h = rh
  }
  const dx = (flip * (left + right - iw) * scale) / 2,
    dy = ((top + bottom - ih) * scale) / 2
  const x = Math.round(cx + c * dx - s * dy - w / 2)
  const y = Math.round(cy + s * dx + c * dy - h / 2)
  return { x, y, filters }
}

function addFades(filters, audio, { item, duration, envelope }, offset) {
  const { fadeIn, fadeOut } = item
  const enter = audio ? envelope?.audioIn : envelope?.videoIn
  const leave = audio ? envelope?.audioOut : envelope?.videoOut
  if (!fadeIn && !fadeOut && !enter && !leave) return
  const handle = audio ? (envelope?.handle ?? 0) : 0
  // Keep the pre-roll and the rest of the audio in one continuous decoder,
  // avoiding a second pitch-shifter startup or an abrupt join at the cut.
  const phase = Math.max(0, handle + offset)
  if (audio) filters.push(`asetpts=PTS+${samples(phase)}`)
  else filters.push('settb=AVTB', `setpts=PTS+${sec(phase)}/TB`)
  function fade(type, start, length) {
    if (!length) return
    start = Math.max(0, start)
    if (audio) filters.push(`afade=t=${type}:ss=${samples(start)}:ns=${Math.max(1, samples(length))}`)
    else filters.push(`fade=t=${type}:alpha=1:st=${sec(start)}:d=${sec(length)}`)
  }
  fade('in', handle, fadeIn)
  fade('out', handle + duration - fadeOut, fadeOut)
  fade('in', 0, enter)
  fade('out', handle + duration - leave, leave)
  if (audio) filters.push('asetpts=PTS-STARTPTS')
}

function soundFilters(entry, offset, duration, seek, delay) {
  const { item, speed } = entry
  const lead = item.in + offset * speed - seek
  const filters = [
    `aresample=${sampleRate}:async=1:first_pts=0`,
    'aformat=sample_fmts=fltp:channel_layouts=stereo',
    `atrim=start_sample=${samples(lead)}:end_sample=${samples(lead + duration * speed)}`,
    'asetpts=PTS-STARTPTS'
  ]
  // Each atempo stage stays in [0.5, 2] for pitch-preserving playback.
  if (speed !== 1) {
    if (speed < 0.5 || speed > 2) filters.push(`atempo=${Math.sqrt(speed)}`, `atempo=${Math.sqrt(speed)}`)
    else filters.push(`atempo=${speed}`)
  }
  filters.push(`atrim=end_sample=${samples(duration)}`, `volume=${item.volume ?? 1}`)
  addFades(filters, true, entry, offset)
  if (delay) filters.push(`adelay=${delay}S:all=1`)
  return filters
}

function pictureFilters(entry, layout, fps, count, offset, seek, delay) {
  const { source, item, speed } = entry
  const filters = []
  if (source?.type === 'video') {
    const lead = item.in + offset * speed - seek
    // Seek slightly early and sample the preceding decoded frame. This also
    // handles a trim between two source frames and VFR phone video.
    filters.push(
      'settb=AVTB',
      `setpts=(PTS-(${sec(lead + 0.000002)})/TB)/${speed}`,
      `fps=fps=${fps}:start_time=0:round=up:eof_action=pass`,
      `trim=end_frame=${count}`
    )
  } else filters.push('trim=end_frame=1')
  filters.push(
    ...layout.filters,
    `tpad=stop_mode=clone:stop=${count}`,
    `trim=end_frame=${count}`,
    `settb=1/${fps}`,
    'setpts=N'
  )
  addFades(filters, false, entry, offset)
  filters.push(`settb=1/${fps}`, `setpts=N+${delay}`)
  return filters
}

function transitionLayer(graph, input, entry, layout, project, count, offset, delay) {
  const { width, height, fps } = project
  // Composite against opaque black before applying the transition. This
  // includes gutters, transparent images, opacity and rotated picture edges.
  graph.push(`color=black:s=${width}x${height}:r=${fps},format=rgba,trim=end_frame=${count}[back${input}]`)
  graph.push(
    `[back${input}][v${input}]overlay=x=${layout.x}:y=${layout.y}:alpha=straight:format=rgb:eof_action=pass,` +
      `format=rgba[scene${input}]`
  )
  const clock = `settb=1/${fps},setpts=N+${delay}[transition${input}]`
  if (entry.transition === 'dissolve') {
    graph.push(
      `[scene${input}]settb=AVTB,setpts=PTS+${sec(offset)}/TB,` +
        `fade=t=in:alpha=1:st=0:d=${sec(entry.duration)},${clock}`
    )
  } else {
    // The wipe mask is identical on each scanline. Evaluate it only on a
    // thin strip and expand vertically instead of running geq on every pixel.
    const edge = `W*(N/${fps}+${sec(offset)})/${sec(entry.duration)}`
    graph.push(
      `nullsrc=s=${width}x2:r=${fps},format=gray,trim=end_frame=${count},` +
        `geq=lum='if(lt(X+0.5,${edge}),255,0)',scale=${width}:${height}:flags=neighbor[mask${input}]`
    )
    graph.push(`[scene${input}][mask${input}]alphamerge,format=rgba,${clock}`)
  }
  return `[transition${input}]`
}

const audioCodec = ['-c:a', 'aac', '-b:a', '192k', '-ar', String(sampleRate)]
const mp4 = ['-movflags', '+faststart', '-movie_timescale', '1000000', '-f', 'mp4']

async function renderPart({ project, entries, first, last, end, dir, output, single, signal, progress }) {
  const { width, height, fps } = project
  const startTime = first / fps
  const endTime = Math.min(last / fps, end)
  const count = last - first
  const audioLength = Math.max(1, samples(endTime) - samples(startTime))
  const args = ['-filter_complex_threads', '3']
  const graph = [
    `color=black:s=${width}x${height}:r=${fps},format=rgb24,trim=end_frame=${count}[base]`,
    `anullsrc=r=${sampleRate}:cl=stereo,atrim=end_sample=${audioLength}[silence]`
  ]
  let video = '[base]'
  let input = 0
  const sounds = ['[silence]']
  for (const entry of entries) {
    signal?.throwIfAborted()
    const { item, source, stop, speed } = entry
    const from = Math.max(item.start - (entry.sound ? (entry.envelope?.handle ?? 0) : 0), startTime)
    const to = Math.min(stop, endTime)
    if (to <= from) continue
    const vStart = Math.max(first, frame(item.start, fps))
    const vEnd = Math.min(last, frame(stop, fps))
    const picture = entry.picture && vEnd > vStart
    const sound = entry.sound && samples(to) > samples(from)
    if (!picture && !sound) continue

    let path = source?.path
    let layout
    if (!source) {
      path = join(dir, `title-${input}.png`)
      layout = await rasterTitle(item, project, path)
    } else if (picture) layout = pictureLayout(item, source, project)

    args.push('-protocol_whitelist', 'file', '-threads', '1')
    let seek = 0
    if (source && source.type !== 'image') {
      seek = Math.max(0, item.in + (from - item.start) * speed - 1)
      if (seek) args.push('-ss', sec(seek))
      args.push('-t', sec(Math.max(0.5, item.in + (to - item.start) * speed - seek + 0.5)))
    }
    args.push('-i', path)
    if (picture) {
      const delay = vStart - first
      const offset = vStart / fps - item.start
      const filters = pictureFilters(
        entry,
        layout,
        fps,
        vEnd - vStart,
        offset,
        seek,
        entry.transition ? 0 : delay
      )
      graph.push(`[${input}:V:0]${filters.join(',')}[v${input}]`)
      const layer = entry.transition
        ? transitionLayer(graph, input, entry, layout, project, vEnd - vStart, offset, delay)
        : `[v${input}]`
      const { x, y } = entry.transition ? { x: 0, y: 0 } : layout
      graph.push(
        `${video}${layer}overlay=x=${x}:y=${y}:alpha=straight:format=rgb:eof_action=pass` +
          `:enable='between(n,${delay},${vEnd - first - 1})'[composite${input}]`
      )
      video = `[composite${input}]`
    }
    if (sound) {
      const filters = soundFilters(
        entry,
        from - item.start,
        to - from,
        seek,
        samples(from) - samples(startTime)
      )
      graph.push(`[${input}:a:0]${filters.join(',')}[a${input}]`)
      sounds.push(`[a${input}]`)
    }
    input++
  }

  const format = width % 2 || height % 2 ? 'yuv444p' : 'yuv420p'
  graph.push(`${video}scale=out_color_matrix=bt709:out_range=tv,format=${format}[outv]`)
  graph.push(`${sounds.join('')}amix=inputs=${sounds.length}:duration=first:normalize=0[outa]`)
  const script = join(dir, 'graph.txt')
  await writeFile(script, graph.join(';\n'))
  args.push(
    '-/filter_complex',
    script,
    '-map',
    '[outv]',
    '-map',
    '[outa]',
    '-map_metadata',
    '-1',
    '-map_chapters',
    '-1',
    '-c:v',
    'libx264',
    '-threads:v',
    '3',
    '-preset',
    'veryfast',
    '-crf',
    '18',
    '-colorspace',
    'bt709',
    '-color_trc',
    'bt709',
    '-color_primaries',
    'bt709',
    '-fps_mode',
    'cfr',
    '-r',
    String(fps)
  )
  if (single) args.push(...audioCodec, ...mp4)
  else args.push('-bf', '0', '-c:a', 'pcm_f32le', '-movie_timescale', '1000000', '-f', 'mov')
  await ffmpeg([...args, output], signal, progress)
}

export async function render({ project, media, output, signal, onProgress }) {
  signal?.throwIfAborted()
  const dir = await mkdtemp(join(dirname(output), 'render-'))
  try {
    const { entries, cuts, end, total } = schedule(project, media)
    const single = cuts.length === 2
    const playlist = []
    let progress = 0
    function update(value) {
      const next = Math.min(0.999, value)
      if (next > progress) onProgress?.((progress = next))
    }
    for (let index = 1; index < cuts.length; index++) {
      const first = cuts[index - 1],
        last = cuts[index]
      const name = `part-${index}.mov`
      const share = single ? 0.99 : 0.96
      await renderPart({
        project,
        entries,
        first,
        last,
        end,
        dir,
        output: single ? output : join(dir, name),
        single,
        signal,
        progress: (t) => update((share * Math.min(last, first + t * project.fps)) / total)
      })
      update((share * last) / total)
      playlist.push(`file ${name}\nduration ${sec((last - first) / project.fps)}`)
    }
    if (!single) {
      // Copy H.264 unchanged and encode audio once, avoiding AAC priming
      // samples (and thus gaps or drift) at every segment boundary.
      const path = join(dir, 'parts.txt')
      await writeFile(path, playlist.join('\n') + '\n')
      await ffmpeg(
        [
          '-protocol_whitelist',
          'file',
          '-f',
          'concat',
          '-i',
          path,
          '-c:v',
          'copy',
          ...audioCodec,
          ...mp4,
          output
        ],
        signal,
        (t) => update(0.96 + (0.03 * t) / end)
      )
    }
    signal?.throwIfAborted()
    onProgress?.(1)
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
}
