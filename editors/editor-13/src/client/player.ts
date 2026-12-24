import { levelAt } from '../shared/audio'
import { Mattes } from '../shared/chroma'
import { fontFiles } from '../shared/fonts'
import {
  type Asset,
  type Clip,
  activeAt,
  continuousSource,
  clamp,
  duration,
  envelope,
  gain,
  pictureTime,
  rate,
  sourceTime,
} from '../shared/model'
import { type Bounds, type Scene, paintScene, picturesAt, scene } from '../shared/scene'
import { playbackUrl, url } from './api'
import { EqualizerGraph } from './equalizer'
import { StereoBus } from './meters'
import { clock, notify, state, transport, useEditor, useTransport } from './store'

export const fontsReady = Promise.all(
  fontFiles.map(async ({ alias }) => {
    const f = new FontFace(alias, 'url(/fonts/' + alias + '.woff2)')
    const font = await f.load()
    document.fonts.add(font)
  }),
).catch(() => notify('Some title fonts could not be loaded. Reload to try again.', true))

type Stream = {
  el: HTMLMediaElement
  sound: boolean
  id: string
  start?: Promise<void>
  err?: boolean
  active: boolean
  track?: string
  nodes?: {
    mix: GainNode
    left: GainNode
    right: GainNode
    equalizer: EqualizerGraph
    out: ChannelMergerNode
  }
  used: number
  lastSeek: number
}
type PictureCanvas = HTMLVideoElement | HTMLImageElement
function playbackRuns(scene: Scene) {
  const result = new Map<string, string>()
  for (const sound of [false, true]) {
    const prefix = sound ? 's' : 'v'
    let previous: Scene['visual'][number] | undefined
    for (const layer of sound ? scene.sound : scene.visual) {
      const c = layer.clip
      if (
        previous &&
        previous.track.id === layer.track.id &&
        (sound || !c.transition) &&
        continuousSource(previous.clip, c)
      ) {
        const parent = prefix + previous.clip.id
        result.set(prefix + c.id, result.get(parent) ?? parent)
      }
      previous = layer
    }
  }
  return result
}
export class Player {
  s: Scene
  runs: Map<string, string>
  streams = new Map<string, Stream>()
  images = new Map<string, HTMLImageElement>()
  mattes = new Mattes((width, height) => Object.assign(document.createElement('canvas'), { width, height }))
  audio?: AudioContext
  master?: GainNode
  meter?: AnalyserNode
  mix?: StereoBus
  buses = new Map<string, StereoBus>()
  raf = 0
  origin = 0
  base = 0
  drawCount = 0
  targetFrame = -1
  requestDraw = true
  loading = false
  priming = false
  primeTime = 0
  stopped = false
  bounds: Bounds[] = []
  lastProblem = ''
  stopState: () => void
  stopTime: () => void
  constructor(
    public canvas: HTMLCanvasElement,
    public onLayout: (boxes: Bounds[]) => void,
    public onWaiting: (wait: boolean) => void,
  ) {
    this.s = scene(state().p, state().assets)
    this.runs = playbackRuns(this.s)
    this.stopState = useEditor.subscribe((s, old) => {
      if (
        s.p !== old.p ||
        s.assets !== old.assets ||
        s.editing !== old.editing ||
        s.sampling !== old.sampling
      ) {
        this.s = scene(s.p, s.assets)
        this.runs = playbackRuns(this.s)
        if (s.sampling) {
          this.s.titles = []
          this.s.visual = this.s.visual
            .filter(v => v.clip.id === s.sampling)
            .map(v => ({
              ...v,
              clip: {
                ...v.clip,
                chroma: undefined,
                backdrop: undefined,
                mask: undefined,
                brightness: 1,
                contrast: 1,
                hue: 0,
                saturation: 1,
                sepia: 0,
                blur: 0,
                vignette: 0,
                opacity: 1,
                fadeIn: 0,
                fadeOut: 0,
                mix: 'source-over',
              },
            }))
        }
        if (s.editing) this.s.titles = this.s.titles.filter(i => i.id !== s.editing)
        if (s.p.id !== old.p.id) this.clear()
        else if (s.assets !== old.assets) {
          for (const [key, stream] of this.streams)
            if (!s.assets[stream.id] || s.assets[stream.id].preview !== old.assets[stream.id]?.preview)
              this.release(key)
        }
        this.invalidate()
      }
      if (s.selection !== old.selection || s.guides !== old.guides) this.invalidate()
    })
    this.stopTime = useTransport.subscribe((s, old) => {
      if (s.playing && !old.playing) this.unlock()
      if (s.playing !== old.playing || s.revision !== old.revision) {
        this.origin = performance.now()
        this.base = s.time
        this.priming = s.playing && s.speed > 0
        this.primeTime = this.origin
        for (const stream of this.streams.values()) this.halt(stream)
        this.targetFrame = -1
        this.invalidate()
      }
      if (s.muted !== old.muted || s.volume !== old.volume) this.invalidate()
    })
    void fontsReady.then(() => this.invalidate())
    this.invalidate()
  }
  unlock() {
    if (!this.audio && window.AudioContext) {
      try {
        this.audio = new AudioContext({ latencyHint: 'interactive' })
        this.master = this.audio.createGain()
        this.mix = new StereoBus(this.audio, this.master)
        this.meter = this.audio.createAnalyser()
        this.meter.fftSize = 256
        this.master.connect(this.meter).connect(this.audio.destination)
      } catch {
        /* Browsers without Web Audio can still play at unity gain. */
      }
    }
    void this.audio?.resume().catch(() => {})
  }
  connect(v: Stream, track: string) {
    const ctx = this.audio
    if (!ctx || !this.mix || (v.nodes && v.track === track)) return
    let bus = this.buses.get(track)
    if (!bus) {
      bus = new StereoBus(ctx, this.mix.input)
      this.buses.set(track, bus)
    }
    v.track = track
    if (v.nodes) {
      v.nodes.out.disconnect()
      v.nodes.out.connect(bus.input)
      return
    }
    // A seek before the first user gesture may have set a fallback element
    // volume (including zero at the start of a fade). Once Web Audio owns
    // the mix, an element gain would attenuate the track a second time.
    v.el.volume = 1
    const source = ctx.createMediaElementSource(v.el)
    const mix = ctx.createGain()
    mix.channelCount = 2
    mix.channelCountMode = 'explicit'
    const left = ctx.createGain(),
      right = ctx.createGain(),
      split = ctx.createChannelSplitter(2),
      out = ctx.createChannelMerger(2)
    mix.connect(split)
    split.connect(left, 0)
    split.connect(right, 1)
    left.connect(out, 0, 0)
    right.connect(out, 0, 1)
    out.connect(bus.input)
    v.nodes = { equalizer: new EqualizerGraph(source, mix), mix, left, right, out }
  }
  halt(v: Stream) {
    if (!v.el.paused) v.el.pause()
    if (v.nodes) v.nodes.mix.gain.value = 0
    v.active = false
  }
  release(key: string) {
    const v = this.streams.get(key)
    if (!v) return
    this.halt(v)
    v.nodes?.equalizer.dispose()
    v.nodes?.out.disconnect()
    v.el.onloadeddata = v.el.onseeked = v.el.oncanplay = v.el.onerror = null
    v.el.removeAttribute('src')
    v.el.load()
    this.streams.delete(key)
  }
  clear() {
    for (const key of this.streams.keys()) this.release(key)
    for (const bus of this.buses.values()) bus.disconnect()
    this.buses.clear()
    this.images.clear()
    this.mattes.buffers.clear()
  }
  dispose() {
    this.stopped = true
    this.stopState()
    this.stopTime()
    cancelAnimationFrame(this.raf)
    this.clear()
    void this.audio?.close()
  }
  request() {
    if (!this.stopped && !this.raf) this.raf = requestAnimationFrame(this.tick)
  }
  invalidate = () => {
    this.requestDraw = true
    this.request()
  }
  image(m: Asset, poster = false) {
    const key = m.id + (poster ? '-p' : '')
    let img = this.images.get(key)
    if (!img) {
      img = new Image()
      img.decoding = 'async'
      img.onload = this.invalidate
      img.src = poster ? url(m.id, 'poster') : playbackUrl(m)
      this.images.set(key, img)
      if (this.images.size > 30) this.images.delete(this.images.keys().next().value!)
    }
    return img.complete && img.naturalWidth ? img : undefined
  }
  media(c: Clip, m: Asset, sound: boolean) {
    const item = (sound ? 's' : 'v') + c.id
    const key = this.runs.get(item) ?? item
    let v = this.streams.get(key)
    if (v && (v.id !== m.id || (!v.active && v.el.getAttribute('src') !== playbackUrl(m)))) {
      this.release(key)
      v = undefined
    }
    if (!v) {
      const el = document.createElement(sound ? 'audio' : 'video')
      el.preload = 'auto'
      if (!sound) {
        el.muted = true
        ;(el as HTMLVideoElement).playsInline = true
      }
      el.onloadeddata = el.oncanplay = el.onseeked = this.invalidate
      v = { el, id: m.id, used: performance.now(), lastSeek: -1000, sound, active: false }
      const entry = v
      el.onerror = () => {
        entry.err = true
        this.invalidate()
      }
      el.src = playbackUrl(m)
      this.streams.set(key, v)
    }
    v.used = performance.now()
    return v
  }
  sync(v: Stream, time: number, speed: number, run: boolean) {
    const el = v.el
    if (v.err) return false
    const end = Number.isFinite(el.duration) ? Math.max(0, el.duration - 0.001) : Infinity
    const target = clamp(time, 0, end)
    const diff = Math.abs(el.currentTime - target)
    const now = performance.now()
    const resync = run && v.active ? Math.max(0.085, 0.12 * speed) : 0.002
    if (!el.seeking && diff > resync && (!run || now - v.lastSeek > 16)) {
      el.currentTime = target
      v.lastSeek = now
    }
    if (!run) {
      this.halt(v)
    } else {
      const r = clamp(speed, 0.0625, 16)
      if (el.playbackRate !== r) el.playbackRate = r
      if (el.paused && !v.start && !el.ended) {
        v.start = el
          .play()
          .catch(e => {
            if (e.name !== 'AbortError' && !this.stopped && e.name !== 'NotSupportedError')
              this.warn('Playback was blocked. Press play again to resume.')
          })
          .finally(() => {
            v.start = undefined
          })
      }
      v.active = true
    }
    return el.readyState >= 2 && !el.seeking
  }
  warn(text: string) {
    if (text === this.lastProblem) return
    this.lastProblem = text
    notify(text, true)
  }
  tick = (now: number) => {
    this.raf = 0
    if (this.stopped) return
    const tr = clock(),
      s = this.s
    const { p, assets } = s,
      total = duration(p)
    const from = tr.range && tr.loop ? tr.range[0] : 0,
      to = tr.range && tr.loop ? Math.min(tr.range[1], total) : total
    let time = tr.time,
      playing = tr.playing && !!total
    if (playing && !this.priming) {
      time = this.base + ((now - this.origin) / 1000) * tr.speed
      if (tr.speed > 0 ? time >= to : time < from) {
        if (tr.loop) {
          time = tr.speed > 0 ? from : to
          this.base = time
          this.origin = now
        } else {
          time = clamp(time, 0, total)
          playing = false
        }
      }
      transport({ time, playing })
    }
    const frameNumber = clamp(
      Math.floor(time * p.fps + 1e-5),
      0,
      Math.max(0, Math.ceil(total * p.fps - 1e-5) - 1),
    )
    const t = frameNumber / p.fps
    const draw = this.requestDraw || this.targetFrame !== frameNumber
    this.targetFrame = frameNumber
    this.requestDraw = false
    const layers = picturesAt(s, t)
    const used = new Set<Stream>()
    const get = new Map<string, PictureCanvas>()
    let waiting = false
    const run = playing && tr.speed > 0 && !this.priming
    const baseVolume = tr.muted ? 0 : tr.volume
    if (this.master) this.master.gain.value = baseVolume
    if (this.mix) this.mix.input.gain.value = p.masterVolume ?? 1
    for (const { clip: c, time: layerTime, track } of layers) {
      const m = assets[c.mediaId]
      if (!m) continue
      let src: PictureCanvas | undefined
      if (m.preview === 'ready') {
        if (m.type === 'image') src = this.image(m)
        else {
          const stream = this.media(c, m, false)
          used.add(stream)
          const r =
            rate(c) *
            tr.speed *
            (layers.length > 1 &&
            track.group === 'clips' &&
            layers.filter(l => l.track.group === 'clips').length > 1
              ? 0.5
              : 1)
          const point = sourceTime(c, layerTime)
          const ready = this.sync(
            stream,
            pictureTime(m, point),
            r,
            run && c.freeze == null && (!m.pictureEnd || point < m.pictureEnd),
          )
          if (ready || stream.el.readyState >= 2) src = stream.el as HTMLVideoElement
          if (!ready && !stream.err) waiting = true
          if (stream.err) this.warn('Could not play ' + m.name + '. Check the file in the media library.')
        }
      }
      if (!src) {
        if (m.preview !== 'failed') waiting = true
        src = this.image(m, true)
      }
      if (src) get.set(c.id, src)
    }
    for (const { clip: c, track } of s.sound) {
      const m = assets[c.mediaId]
      const volume = gain(c, p, track, !this.mix)
      if (!activeAt(c, time) || !volume || !m || m.preview !== 'ready') continue
      const v = this.media(c, m, true)
      this.connect(v, track.id)
      used.add(v)
      const level = volume * envelope(c, time - c.start) * levelAt(c.levels, time - c.start)
      if (v.nodes) {
        v.nodes.equalizer.apply(c.equalizer)
        v.nodes.mix.gain.value = level
        v.nodes.left.gain.value = clamp(1 - (c.pan || 0))
        v.nodes.right.gain.value = clamp(1 + (c.pan || 0))
      } else if (run) v.el.volume = clamp(level * baseVolume)
      const ready = this.sync(v, sourceTime(c, time), rate(c) * tr.speed, run)
      if (!ready && !v.err && this.priming) waiting = true
    }
    // Have the next edit ready without opening every file in a long project.
    const lead = playing ? 1.35 : 0.8
    // Preload each upcoming stream once, at the first needed in point. A
    // chain of blade edits must never seek the playing element ahead.
    const primed = new Set<Stream>()
    for (const audio of [false, true]) {
      for (const { clip: c, track } of audio ? s.sound : s.visual) {
        const start = c.start - (audio ? 0 : (c.transition?.duration || 0) / 2)
        if (start <= time || start > time + lead || this.streams.size > 18) continue
        const m = assets[c.mediaId]
        if (!m || m.preview !== 'ready' || (audio && !gain(c, p, track, false))) continue
        if (m.type === 'image') this.image(m)
        else {
          const stream = this.media(c, m, audio)
          if (used.has(stream) || primed.has(stream)) continue
          primed.add(stream)
          const source = sourceTime(c, c.start)
          this.sync(stream, audio ? source : pictureTime(m, source), 1, false)
        }
      }
    }
    for (const [key, stream] of this.streams) {
      if (!used.has(stream)) {
        if (stream.active) this.halt(stream)
        if (now - stream.used > 5000 || this.streams.size > 16) this.release(key)
      }
    }
    if (draw) {
      const ctx = this.canvas.getContext('2d', { alpha: false })
      if (ctx) {
        try {
          if (this.mattes.buffers.size) this.mattes.prepare(layers.map(l => l.clip))
          const boxes = paintScene(ctx, s, t, layers, c => {
            const source = get.get(c.id)
            return (
              source &&
              this.mattes.apply(
                c,
                source,
                assets[c.mediaId].type === 'image' || c.freeze != null,
                Math.max(this.canvas.width, this.canvas.height),
              )
            )
          })
          this.drawCount++
          this.bounds = boxes
          this.onLayout(boxes)
        } catch (e) {
          if (!(e instanceof DOMException)) throw e
        }
      }
    }
    if (this.priming && (!waiting || now - this.primeTime > 1300)) {
      this.priming = false
      this.origin = now
    }
    if (waiting !== this.loading) {
      this.loading = waiting
      this.onWaiting(waiting)
    }
    if (playing) this.request()
  }
}
