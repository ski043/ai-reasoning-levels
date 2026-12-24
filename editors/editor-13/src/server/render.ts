import { writeFile } from 'node:fs/promises'
import { soundFilters } from './analysis'
// Export runs in a separate process. Neither encoding nor pixel operations run on
// the HTTP event loop. The only shared state is the immutable job payload.
import { createCanvas, GlobalFonts, ImageData, type Canvas } from '@napi-rs/canvas'
import { spawn } from 'node:child_process'
import { rmSync } from 'node:fs'
import { join } from 'node:path'
import { type Readable, type Writable } from 'node:stream'
import { levelAt } from '../shared/audio'
import { chaptersFor, chapterMetadata } from '../shared/chapters'
import { Mattes } from '../shared/chroma'
import { sameEQ } from '../shared/equalizer'
import { fontFiles } from '../shared/fonts'
import {
  clamp,
  continuousSource,
  duration,
  endOf,
  fadeGain,
  frameCeil,
  gain,
  pictureTime,
  rate,
  sourceTime,
  type Asset,
  type AssetMap,
  type Clip,
  type Project,
} from '../shared/model'
import { paintScene, pictureBox, picturesAt, scene, type Scene } from '../shared/scene'
import { toneMap, videoDecoder } from './media'
import { nativeGraph, nativeSupported } from './native'
import { ff, localInput, stopChildren, track } from './process'
import { original, scratch, tempOutput } from './storage'

const F = 48000
const pathOf = (id: string) => join(scratch, id + '.m4a')
type Payload = {
  id: string
  project: Project
  assets: AssetMap
  still?: number
  range?: { firstFrame: number; endFrame: number }
}
let reported = 0
function progress(value: number) {
  if (Date.now() - reported > 200) {
    process.send?.({ progress: value })
    reported = Date.now()
  }
}
function launch(args: string[]) {
  const proc = track(spawn('ffmpeg', [...ff, ...args], { stdio: ['pipe', 'pipe', 'pipe'] }))
  let err = ''
  proc.stderr.on('data', d => {
    err = (err + d).slice(-3000)
  })
  proc.stdin.on('error', () => {})
  const done = new Promise<void>((resolve, reject) => {
    proc.once('error', reject)
    proc.once('close', code =>
      code === 0 ? resolve() : reject(new Error(err || 'The media encoder stopped.')),
    )
  })
  // A decoder may stop between the last read and its consumer awaiting done.
  done.catch(() => {})
  return { proc, done }
}
async function write(out: Writable, data: Buffer, done: Promise<void>) {
  if (out.destroyed) {
    await done
    throw Error('The encoder stopped reading frames.')
  }
  if (!out.write(data))
    await new Promise<void>((resolve, reject) => {
      const finish = () => {
        out.off('drain', finish)
        out.off('close', finish)
        if (out.destroyed) done.then(() => reject(Error('Encoder closed early.')), reject)
        else resolve()
      }
      out.once('drain', finish)
      out.once('close', finish)
    })
}
class Reader {
  iter: AsyncIterator<Buffer>
  piece: Buffer = Buffer.alloc(0)
  constructor(stream: Readable) {
    this.iter = stream[Symbol.asyncIterator]()
  }
  async fill(buffer: Buffer) {
    let pos = 0
    while (pos < buffer.byteLength) {
      if (!this.piece.length) {
        const next = await this.iter.next()
        if (next.done) break
        this.piece = next.value
      }
      const size = Math.min(buffer.length - pos, this.piece.length)
      this.piece.copy(buffer, pos, 0, size)
      this.piece = this.piece.subarray(size)
      pos += size
    }
    return pos
  }
}

class AudioSource {
  decoder: ReturnType<typeof launch>
  reader: Reader
  constructor(c: Clip, m: Asset, skipSeconds = 0, out = c.out) {
    const start = c.in + skipSeconds * rate(c)
    const filters = soundFilters(m, rate(c), c.equalizer)
    this.decoder = launch([
      ...localInput,
      '-ss',
      start.toFixed(8),
      '-t',
      Math.max(0.00001, out - start).toFixed(8),
      '-i',
      original(m.id),
      '-map',
      '0:' + m.audioIndex,
      '-vn',
      '-af',
      filters.join(','),
      '-ac',
      '2',
      '-ar',
      String(F),
      '-f',
      'f32le',
      'pipe:1',
    ])
    this.decoder.proc.stdin.end()
    this.reader = new Reader(this.decoder.proc.stdout)
  }
  async read(count: number) {
    const bytes = Buffer.alloc(count * 8)
    const n = await this.reader.fill(bytes)
    if (n < bytes.length) await this.decoder.done
    return new Float32Array(bytes.buffer, bytes.byteOffset, count * 2)
  }
  stop() {
    this.decoder.proc.kill('SIGKILL')
  }
}
async function audio(s: Scene, id: string, length: number, offset: number) {
  const origin = Math.round(offset * F)
  const end = Math.round(length * F)
  // Preserve decoder, resampler and EQ state through straight splits. These
  // runs only concern reading. Each clip retains its own gain, pan and fades.
  type Run = { out: number; last: number; reader?: AudioSource }
  const clips = s.sound
    .map(({ track, clip: c }) => {
      const volume = gain(c, s.p, track),
        pan = c.pan ?? 0
      return {
        c,
        volume,
        L: volume * clamp(1 - pan),
        R: volume * clamp(1 + pan),
        start: Math.round(c.start * F) - origin,
        last: Math.round(endOf(c) * F) - origin,
        fadeIn: c.fadeIn * F,
        fadeOut: c.fadeOut * F,
        track,
        run: { out: c.out, last: Math.round(endOf(c) * F) - origin } as Run,
      }
    })
    .filter(v => v.volume > 0)
    .sort((a, b) => a.start - b.start)
  const previous = new Map<string, (typeof clips)[number]>()
  for (const current of clips) {
    const prev = previous.get(current.track.id)
    if (
      prev &&
      prev.last === current.start &&
      continuousSource(prev.c, current.c) &&
      sameEQ(prev.c.equalizer, current.c.equalizer)
    ) {
      current.run = prev.run
      current.run.out = current.c.out
      current.run.last = current.last
    }
    previous.set(current.track.id, current)
  }
  const encoder = launch([
    '-f',
    'f32le',
    '-ar',
    String(F),
    '-ac',
    '2',
    '-i',
    'pipe:0',
    '-c:a',
    'aac',
    '-b:a',
    '224k',
    '-threads',
    '2',
    pathOf(id),
  ])
  let first = 0
  // Mix only the samples in flight. Long gaps and late clips require no giant delay buffers.
  for (let base = 0; base < end; base += 16384) {
    const stop = Math.min(base + 16384, end)
    const mix = new Float32Array((stop - base) * 2)
    for (let k = first; k < clips.length; k++) {
      const a = clips[k]
      if (a.start >= stop) break
      if (a.last <= base) {
        if (k === first) first++
        continue
      }
      const from = Math.max(base, a.start),
        to = Math.min(stop, a.last)
      if (to <= from) continue
      a.run.reader ??= new AudioSource(a.c, s.assets[a.c.mediaId], (from - a.start) / F, a.run.out)
      const src = await a.run.reader.read(to - from)
      for (let j = from; j < to; j++) {
        const env =
          levelAt(a.c.levels, (j - a.start) / F) *
          fadeGain(j - a.start, a.fadeIn, a.c.fadeInRange) *
          fadeGain(a.last - j, a.fadeOut, a.c.fadeOutRange)
        const out = (j - base) * 2,
          ins = (j - from) * 2
        mix[out] += src[ins] * env * a.L
        mix[out + 1] += src[ins + 1] * env * a.R
      }
      if (to >= a.run.last || to >= end) {
        a.run.reader.stop()
        a.run.reader = undefined
      }
    }
    for (let n = 0; n < mix.length; n++) mix[n] = clamp(mix[n], -1, 1)
    await write(encoder.proc.stdin, Buffer.from(mix.buffer), encoder.done)
    progress((stop / end) * 0.06)
  }
  encoder.proc.stdin.end()
  await encoder.done
}

class VideoSource {
  decoder: ReturnType<typeof launch>
  reader: Reader
  surface: Canvas
  data: Buffer
  pixels: ImageData
  index = -1
  origin = 0
  still: boolean
  sampleRate: number
  ended = false
  constructor(
    public c: Clip,
    public m: Asset,
    p: Project,
    firstTime: number,
  ) {
    this.still = m.type === 'image' || c.freeze != null
    const sw = m.width!,
      sh = m.height!
    const box = pictureBox(c, sw, sh, p.width, p.height, c.start)
    const dynamic = c.crop || c.motion?.length || c.transition
    const factor = dynamic ? 1 : Math.min(1, Math.max(box.w / sw, box.h / sh))
    const dw = Math.max(1, Math.round(sw * factor)),
      dh = Math.max(1, Math.round(sh * factor))
    this.surface = createCanvas(dw, dh)
    this.data = Buffer.allocUnsafe(dw * dh * 4)
    this.pixels = new ImageData(
      new Uint8ClampedArray(this.data.buffer, this.data.byteOffset, this.data.length),
      dw,
      dh,
    )
    this.sampleRate = Math.min(240, Math.max(1, p.fps / rate(c)))
    // Seek to the first required sample for an in/out export. Keep the same
    // sampling grid as a full-length render even inside an animated transition.
    const first = this.still
      ? 0
      : Math.max(0, Math.floor((sourceTime(c, firstTime) - c.in) * this.sampleRate + 1e-5))
    this.origin = first
    const from = pictureTime(m, c.freeze ?? c.in + first / this.sampleRate)
    const filters: string[] = []
    const args = [...localInput, ...videoDecoder(m)]
    if (m.type !== 'image') {
      const seek = Math.max(0, from - Math.max(0.3, 2 / (m.fps || 24)))
      if (seek > 0) args.push('-ss', seek.toFixed(8))
      filters.push(
        'setpts=PTS-' + (from - seek).toFixed(8) + '/TB',
        'fps=fps=' + this.sampleRate + ':start_time=0:round=up:eof_action=pass',
      )
    }
    const hdr = toneMap(m)
    if (hdr) filters.push(hdr.slice(0, -1))
    if (m.nonSquare || dw !== sw || dh !== sh) filters.push('scale=' + dw + ':' + dh + ':flags=bicubic')
    filters.push('format=rgba')
    const count = this.still ? 1 : Math.ceil((c.out - from) * this.sampleRate) + 1
    args.push(
      '-i',
      original(m.id),
      '-map',
      '0:' + m.videoIndex,
      '-an',
      '-vf',
      filters.join(','),
      '-frames:v',
      String(count),
      '-c:v',
      'rawvideo',
      '-pix_fmt',
      'rgba',
      '-threads',
      '1',
      '-fps_mode',
      'passthrough',
      '-f',
      'rawvideo',
      'pipe:1',
    )
    this.decoder = launch(args)
    this.decoder.proc.stdin.end()
    this.reader = new Reader(this.decoder.proc.stdout)
  }
  async read(time: number) {
    const next = this.still
      ? 0
      : Math.max(
          0,
          Math.floor((sourceTime(this.c, time) - this.c.in) * this.sampleRate + 1e-5) - this.origin,
        )
    let update = false
    while (!this.ended && this.index < next) {
      const n = await this.reader.fill(this.data)
      if (n !== this.data.byteLength) {
        this.ended = true
        await this.decoder.done
        if (this.index === -1)
          throw new Error('No frames remained in ' + this.m.name + ' at the selected in point.')
        break
      }
      this.index++
      update = true
    }
    if (update) this.surface.getContext('2d').putImageData(this.pixels, 0, 0)
    return this.surface
  }
  stop() {
    this.decoder.proc.kill('SIGKILL')
  }
}

async function render({ id, project: p, assets, range, still }: Payload) {
  const s = scene(p, assets)
  const start = range?.firstFrame ?? 0
  const frameCount = (range?.endFrame ?? frameCeil(duration(p), p.fps)) - start
  if (!frameCount) throw new Error('Add at least one clip, sound or title before exporting.')
  for (const { alias } of fontFiles) {
    if (!GlobalFonts.registerFromPath(join(process.cwd(), 'dist/web/fonts', alias + '.woff2'), alias))
      throw Error('The title fonts could not be loaded.')
  }
  if (still != null) {
    await compose(s, still, 1, async canvas => {
      await writeFile(join(scratch, id + '.png'), await canvas.encode('png'))
    })
    return
  }
  await audio(s, id, frameCount / p.fps, start / p.fps)
  const useHardware =
    process.platform === 'darwin' &&
    p.width % 2 === 0 &&
    p.height % 2 === 0 &&
    p.width * p.height >= 921600 &&
    p.width <= 4096 &&
    p.height <= 4096
  if (useHardware) {
    try {
      await video(s, id, frameCount, true, start)
      return
    } catch (e) {
      stopChildren()
      console.warn('Retrying the video with x264:', (e as Error).message)
    }
  }
  await video(s, id, frameCount, false, start)
}
async function video(s: Scene, id: string, frameCount: number, hardware: boolean, start: number) {
  const { p } = s
  const pixfmt = p.width % 2 || p.height % 2 ? 'yuv444p' : 'yuv420p'
  const target = Math.round(
    p.width * p.height * p.fps * (p.quality === 'master' ? 0.38 : p.quality === 'compact' ? 0.095 : 0.21),
  )
  const codec = hardware
    ? ['-c:v', 'h264_videotoolbox', '-allow_sw', '0', '-profile:v', 'high', '-b:v', String(target)]
    : [
        '-c:v',
        'libx264',
        '-preset',
        'veryfast',
        '-threads',
        '4',
        '-crf',
        p.quality === 'master' ? '14' : p.quality === 'compact' ? '24' : '18',
      ]
  const chapters = chaptersFor(p, start, start + frameCount)
  const metadata = join(scratch, id + '.ffmeta')
  if (chapters.length) await writeFile(metadata, chapterMetadata(chapters))
  const chapterInput = chapters.length ? ['-f', 'ffmetadata', '-i', metadata] : []
  const encode = [
    ...codec,
    '-colorspace',
    'bt709',
    '-color_trc',
    'bt709',
    '-color_primaries',
    'bt709',
    '-g',
    String(Math.ceil(p.fps * 2)),
    '-c:a',
    'copy',
    '-movflags',
    '+faststart',
    tempOutput(id),
  ]
  if (start === 0 && frameCount === frameCeil(duration(p), p.fps) && nativeSupported(s)) {
    const { args, temp } = nativeGraph(s, id, frameCount, !!chapters.length)
    try {
      const fast = launch([
        '-stats_period',
        '0.2',
        '-progress',
        'pipe:1',
        '-i',
        pathOf(id),
        ...chapterInput,
        ...args,
        '-map_chapters',
        chapters.length ? '1' : '-1',
        ...encode,
      ])
      fast.proc.stdin.end()
      let frames = 0
      fast.proc.stdout.on('data', (chunk: Buffer) => {
        const current = chunk.toString().match(/(?:^|\n)frame=\s*(\d+)/)
        if (current) {
          frames = Number(current[1])
          progress(0.06 + (0.93 * frames) / frameCount)
        }
      })
      await fast.done
      if (frames === frameCount) return
      console.warn('Retrying with the compositor after unexpected frame count', frames, frameCount)
    } catch (e) {
      if (hardware) throw e
      console.warn('Rendering with the compositor instead:', (e as Error).message)
    } finally {
      for (const file of temp) rmSync(file, { force: true })
    }
  }
  const rawSize = p.width + 'x' + p.height
  const encoder = launch([
    '-f',
    'rawvideo',
    '-pix_fmt',
    'rgba',
    '-s:v',
    rawSize,
    '-framerate',
    String(p.fps),
    '-i',
    'pipe:0',
    '-i',
    pathOf(id),
    ...chapterInput,
    '-map_chapters',
    chapters.length ? '2' : '-1',
    '-map',
    '0:v:0',
    '-map',
    '1:a:0',
    '-vf',
    'scale=in_range=pc:out_range=tv:out_color_matrix=bt709,format=' + pixfmt + ',setsar=1',
    ...encode,
  ])
  await compose(s, start, frameCount, async (canvas, n) => {
    await write(encoder.proc.stdin, canvas.data(), encoder.done)
    progress(0.06 + (0.93 * (n + 1)) / frameCount)
  })
  encoder.proc.stdin.end()
  await encoder.done
}

// The still and motion pipelines share source decoding, compositing and text.
// The caller decides whether each completed frame feeds PNG or the encoder.
async function compose(
  s: Scene,
  start: number,
  frameCount: number,
  consume: (canvas: Canvas, n: number) => Promise<void>,
) {
  const { p, assets } = s
  const canvas = createCanvas(p.width, p.height)
  const ctx = canvas.getContext('2d')
  ctx.imageSmoothingEnabled = true
  // Bilinear sampling matches the playback canvas. Downscaling larger sources
  // already takes place in the decoder with bicubic filtering.
  ctx.imageSmoothingQuality = 'low'
  const sources = new Map<string, VideoSource>()
  const mattes = new Mattes((w, h) => createCanvas(w, h) as unknown as HTMLCanvasElement)
  for (let n = 0; n < frameCount; n++) {
    const time = (start + n) / p.fps
    const layers = picturesAt(s, time)
    for (const [key, src] of sources)
      if (!layers.some(l => l.clip.id === key)) {
        src.stop()
        sources.delete(key)
      }
    await Promise.all(
      layers.map(async ({ clip, time }) => {
        let src = sources.get(clip.id)
        if (!src) {
          src = new VideoSource(clip, assets[clip.mediaId], p, time)
          sources.set(clip.id, src)
        }
        await src.read(time)
      }),
    )
    if (mattes.buffers.size) mattes.prepare(layers.map(layer => layer.clip))
    paintScene(ctx as unknown as CanvasRenderingContext2D, s, time, layers, c => {
      const src = sources.get(c.id)!
      return mattes.apply(
        c,
        src.surface as unknown as CanvasImageSource,
        src.still,
        Math.max(p.width, p.height),
      )
    })
    await consume(canvas, n)
  }
  for (const src of sources.values()) src.stop()
}
function stop() {
  stopChildren()
  process.exit(1)
}
process.on('disconnect', stop)
process.on('SIGTERM', stop)
process.once('message', async (payload: Payload) => {
  try {
    await render(payload)
    process.send?.({ done: true }, () => process.exit(0))
  } catch (error) {
    stopChildren()
    console.error('Export failed:', error)
    const message = (error as Error).message
    process.send?.(
      {
        error:
          message.startsWith('No frames') || message.startsWith('Add at least')
            ? message
            : 'The video could not be rendered. Check the selected media and free space, then retry.',
      },
      () => process.exit(1),
    )
  }
})
