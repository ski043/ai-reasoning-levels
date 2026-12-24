import { Mixer } from '../../../shared/audio.ts'
import { parseCube, type Cube } from '../../../shared/color.ts'
import { Composer, type Env, type Frame } from '../../../shared/compose.ts'
import { allFaces } from '../../../shared/fonts.ts'
import type { Pixels } from '../../../shared/fx.ts'
import { clamp, endOf, exactFps, projectDuration, sourceTime, speedAt, transitionWindow } from '../../../shared/time.ts'
import type { Clip, MediaItem, Project } from '../../../shared/types.ts'
import { makePixels } from './pixels.ts'
import { BLOCK, RATE, SoundCache } from './sound.ts'
import { checkDecoder, ImageSource, VideoSource } from './video.ts'

const CHUNK = BLOCK * 10                 // 0.1 s of sound at a time
const AHEAD = 0.36                       // seconds of sound that are already waiting

interface Entry { item: Clip; from: number; to: number }
export interface Levels { l: number; r: number }

/** Plays a project: pictures from the shared Composer, sound from the shared Mixer. */
export class Player {
  project: Project
  media: Record<string, MediaItem> = {}
  time = 0
  playing = false
  buffering = false
  rate = 1
  loop = false
  range: { from: number | null; to: number | null } = { from: null, to: null }
  volume = 1
  muted = false
  scrubSound = true
  skipTitle: string | null = null
  composer!: Composer
  mini!: Composer
  video: VideoSource
  images: ImageSource
  sound: SoundCache
  stats = { drawn: 0, late: 0, dropped: 0, scale: 1 }

  private canvas: HTMLCanvasElement | null = null
  private g: CanvasRenderingContext2D | null = null
  private size: [number, number] = [2, 2]
  private mixer: Mixer
  private entries: Entry[] = []
  private pixels: Pixels = (c) => c
  private luts = new Map<string, Cube | null>()
  private ac: AudioContext | null = null
  private out: GainNode | null = null
  private playlist: { node: AudioBufferSourceNode; gain: GainNode; end: number }[] = []
  private anchor: { ctx: number; tl: number; wall: number } | null = null
  private nextSample = 0
  private nextAt = 0
  private run = 0
  private timer = 0
  private raf = 0
  private dirty = true
  private lastFrame = -1
  private waitSince = 0
  private meter: { at: number; l: number; r: number }[] = []
  private subs = new Set<(t: number) => void>()
  private states = new Set<() => void>()
  private ready: Promise<void> | null = null
  private drops: number[] = []

  constructor(p: Project) {
    this.project = p
    const wake = () => this.redraw()
    this.video = new VideoSource(wake)
    this.images = new ImageSource(wake)
    this.sound = new SoundCache((id) => this.media[id])
    this.mixer = new Mixer(p, this.sound)
  }

  init(): Promise<void> {
    this.ready ??= (async () => {
      const [px] = await Promise.all([makePixels(new URLSearchParams(location.search).get('pixels') === 'cpu' ? 'cpu' : undefined), checkDecoder()])
      this.pixels = px
      const env: Env = {
        newCanvas: (w, h) => { const canvas = document.createElement('canvas'); canvas.width = Math.max(1, Math.ceil(w)); canvas.height = Math.max(1, Math.ceil(h)); return { canvas, ctx: canvas.getContext('2d') } },
        frame: (item, src) => this.frame(item, src),
        pixels: (c, w, h, s) => this.pixels(c, w, h, s),
        lut: (id) => this.lut(id),
        snap: false,
      }
      this.composer = new Composer(env)
      // A second one for small previews in the panels, which never waits for media.
      this.mini = new Composer({ ...env, frame: (item) => { const m = this.media[item.mediaId], r = m?.type === 'image' ? this.images.get(m) : null; return r?.frame ?? this.stand(item) } })
      this.loadFonts()
      this.redraw()
    })()
    return this.ready
  }
  private fontsAsked = false
  private loadFonts() {
    if (this.fontsAsked) return
    this.fontsAsked = true
    const faces = allFaces()
    // The first ones are the most common, the rest follows a moment later.
    const load = (list: typeof faces) => Promise.all(list.map((f) => new FontFace(f.family, `url(/fonts/${f.file})`).load().then((x) => { document.fonts.add(x) }, () => {}))).then(() => { this.composer.reset(); this.redraw(); for (const s of this.states) s() })
    load(faces.slice(0, 3)).then(() => load(faces.slice(3)))
  }
  fontsReady() { return allFaces().every((f) => document.fonts.check(`20px "${f.family}"`)) }

  private lut(id: string): Cube | null {
    if (!this.luts.has(id)) {
      this.luts.set(id, null)
      fetch(`/api/luts/${id}`).then((r) => { if (!r.ok) throw new Error(); return r.text() }).then((t) => { this.luts.set(id, parseCube(t)); this.redraw() }).catch(() => {})
    }
    return this.luts.get(id) ?? null
  }

  // ---------------------------------------------------------------- project

  get duration() { return projectDuration(this.project) }
  get fps() { return exactFps(this.project.fps) }

  setProject(p: Project, media: Record<string, MediaItem>) {
    if (p === this.project && media === this.media) return
    const changed = p !== this.project
    this.project = p; this.media = media
    this.entries = []
    const add = (item: Clip, from: number, to: number) => { if (!item.off) this.entries.push({ item, from, to }) }
    p.clips.forEach((c, i) => {
      const a = transitionWindow(p.clips, i), b = transitionWindow(p.clips, i + 1)
      add(c, a?.prev ? a.from : c.start, b?.prev ? b.to : endOf(c))
    })
    for (const o of p.overlays ?? []) add(o, o.start, endOf(o))
    this.entries.sort((a, b) => a.from - b.from)
    this.mixer.update(p)
    if (changed && !this.playing) this.warmSound()
    this.redraw()
  }

  private frame(item: Clip, src: number): Frame | null {
    const m = this.media[item.mediaId]
    if (!m) return null
    if (m.type === 'image') { const r = this.images.get(m); if (!r.exact) this.missing = true; return r.frame }
    if (m.type !== 'video') return null
    const r = this.video.frame(item.id, m, clamp(src, 0, m.duration ?? 0), this.isBack(item))
    if (!r.exact) this.missing = true
    return r.frame
  }
  private missing = false
  private isBack(item: Clip) { return !!item.reverse !== (this.playing && this.rate < 0) }

  private plan(t: number) {
    const list: Parameters<VideoSource['plan']>[0] = []
    const dir = this.playing && this.rate < 0 ? -1 : 1, fast = Math.max(1, Math.abs(this.playing ? this.rate : 1))
    const reach = 1.6 * fast, far = 7 * fast
    for (const e of this.entries) {
      if (dir > 0 ? e.from > t + far : e.from > t + 0.01) { if (dir > 0) break; continue }
      const now = t >= e.from - 1e-4 && t < e.to - 1e-4
      if (!now && (dir > 0 ? e.to <= t : e.to < t - far)) continue
      const m = this.media[e.item.mediaId]
      if (!m) continue
      if (m.type === 'image') { this.images.get(m); continue }
      if (m.type !== 'video') continue
      const at = now ? t : dir > 0 ? e.from : e.to - 1 / this.fps, local = at - e.item.start, src = clamp(sourceTime(e.item, local), 0, m.duration ?? 0)
      const soon = dir > 0 ? e.from <= t + reach : e.to >= t - reach
      if (now || soon) list.push({ id: e.item.id, m, src, step: (speedAt(e.item, local) * (m.fps ?? 30) * fast) / this.fps, back: this.isBack(e.item), now })
      else this.video.preload(m, src)
    }
    list.sort((a, b) => Number(b.now) - Number(a.now))
    this.video.plan(list)
  }
  private framesReady(t: number): boolean {
    for (const e of this.entries) {
      if (e.from > t + 1e-4) break
      if (t >= e.to - 1e-4) continue
      const m = this.media[e.item.mediaId]
      if (m?.type === 'image' && !this.images.ready(m)) return false
      if (m?.type === 'video' && !this.video.ready(e.item.id, m, clamp(sourceTime(e.item, t - e.item.start), 0, m.duration ?? 0), this.isBack(e.item))) return false
    }
    return true
  }

  /** Stands in for a video in small previews: "a" and "b" are the two sides of a cut. */
  private stands = new Map<string, HTMLCanvasElement>()
  private stand(item: Clip): Frame {
    const k = item.id === 'b' ? 'b' : 'a'
    let c = this.stands.get(k)
    if (!c) {
      c = document.createElement('canvas'); c.width = 192; c.height = 108
      const g = c.getContext('2d') as CanvasRenderingContext2D, l = g.createLinearGradient(0, 0, 0, 108), dark = k === 'b'
      l.addColorStop(0, dark ? '#27364a' : '#e9a55c'); l.addColorStop(0.62, dark ? '#54708c' : '#f3cf94'); l.addColorStop(0.63, dark ? '#1a2530' : '#7c5a3c'); l.addColorStop(1, dark ? '#0f161d' : '#4b3524')
      g.fillStyle = l; g.fillRect(0, 0, 192, 108)
      g.fillStyle = dark ? '#dfe8f0' : '#fff3d6'; g.beginPath(); g.arc(dark ? 142 : 60, dark ? 28 : 44, dark ? 9 : 17, 0, 7); g.fill()
      g.fillStyle = dark ? '#0d1318' : '#5d4430'; g.beginPath(); g.moveTo(0, 72); g.lineTo(dark ? 60 : 120, dark ? 38 : 50); g.lineTo(192, 78); g.lineTo(192, 108); g.lineTo(0, 108); g.fill()
      this.stands.set(k, c)
    }
    return { img: c, w: 192, h: 108, opaque: true }
  }
  /** The picture as it is now, small, for previews of looks. */
  small(w: number): HTMLCanvasElement | null {
    if (!this.canvas || this.canvas.width < 4) return null
    const c = document.createElement('canvas'); c.width = w; c.height = Math.max(1, Math.round((w * this.canvas.height) / this.canvas.width))
    const g = c.getContext('2d') as CanvasRenderingContext2D; g.imageSmoothingQuality = 'medium'; g.drawImage(this.canvas, 0, 0, c.width, c.height)
    return c
  }
  apply(c: HTMLCanvasElement, w: number, h: number, s: Parameters<Pixels>[3]) { return this.pixels(c, w, h, s) as HTMLCanvasElement }
  loadLut(id: string) { return this.lut(id) }

  // ---------------------------------------------------------------- picture

  attach(c: HTMLCanvasElement | null) { this.canvas = c; this.g = c?.getContext('2d', { alpha: false }) ?? null; this.redraw() }
  /** The size at which the viewer shows the picture, in real pixels. */
  resize(w: number, h: number) { this.size = [w, h]; this.redraw() }
  private sizeNow(): [number, number] {
    const { width, height } = this.project
    const k = Math.min(1, this.size[0] / width, this.size[1] / height, 1920 / Math.max(width, height), 1080 / Math.min(width, height)) * (this.playing ? this.stats.scale : 1)
    return [Math.max(2, Math.round(width * k)), Math.max(2, Math.round(height * k))]
  }
  redraw() { this.dirty = true; this.wake() }
  /** Draws right away instead of with the next picture of the screen. */
  paint() { this.dirty = true; cancelAnimationFrame(this.raf); this.tick() }
  private wake() { if (!this.raf) this.raf = requestAnimationFrame(this.tick) }

  private tick = () => {
    this.raf = 0
    if (this.playing) {
      const t = this.position()
      const [a, b] = this.bounds()
      if (!this.buffering && (this.rate > 0 ? t >= b - 1e-4 : t <= a + 1e-4)) {
        if (this.loop && b > a) { this.anchor = null; this.time = this.rate > 0 ? a : b; this.begin() } else { this.pause(); this.time = clamp(this.rate > 0 ? b : a, 0, Math.max(0, this.duration)); this.dirty = true }
      } else this.time = t
      for (const f of this.subs) f(this.time)
      this.wake()
    }
    if (!this.g || !this.canvas || !this.composer) return
    const f = Math.floor((this.playing || this.peekAt === null ? this.time : this.peekAt) * this.fps + 0.01)
    if (!this.dirty && f === this.lastFrame) return
    const t = f / this.fps
    this.plan(t)
    if (this.playing && !this.buffering) {
      if (!this.framesReady(t)) {
        // Rather wait for a picture than run on with an old one for long.
        this.waitSince ||= performance.now()
        this.stats.late++
        if (performance.now() - this.waitSince > 350) { this.waitSince = 0; this.begin(); return }
      } else this.waitSince = 0
      const gap = f - this.lastFrame
      if (this.lastFrame >= 0 && gap > 1 && gap < 30 && this.rate === 1) { this.stats.dropped += gap - 1; this.drop(gap - 1) }
    }
    this.missing = false
    const [w, h] = this.sizeNow()
    if (this.canvas.width !== w || this.canvas.height !== h) { this.canvas.width = w; this.canvas.height = h }
    this.dirty = false
    this.lastFrame = f
    this.composer.render(this.g, w, h, this.project, t, this.skipTitle ? { skipTitle: this.skipTitle } : undefined)
    this.stats.drawn++
  }
  /** True if what is on the canvas is exactly the current frame. */
  get settled() { return !this.dirty && !this.missing && !!this.composer }

  private drop(n: number) {
    const now = performance.now()
    for (let i = 0; i < n; i++) this.drops.push(now)
    while (this.drops.length && now - this.drops[0] > 2000) this.drops.shift()
    if (this.drops.length > this.fps * 0.5 && this.stats.scale > 0.4) { this.stats.scale = Math.max(0.4, this.stats.scale * 0.75); this.drops = [] }
  }

  // ---------------------------------------------------------------- time

  onTime(f: (t: number) => void) { this.subs.add(f); return () => { this.subs.delete(f) } }
  onState(f: () => void) { this.states.add(f); return () => { this.states.delete(f) } }
  private changed() { for (const f of this.states) f() }

  private bounds(): [number, number] {
    const d = this.duration
    if (this.loop && this.range.from !== null && this.range.to !== null) return [Math.min(this.range.from, d), Math.min(this.range.to, d)]
    return [0, d]
  }
  private position(): number {
    const { anchor: a, ac } = this
    if (!a || this.buffering) return this.time
    const run = ac && ac.state === 'running' ? ac.currentTime - a.ctx - Math.min(0.25, ac.outputLatency || 0) : (performance.now() - a.wall) / 1000
    return a.tl + Math.max(0, run) * this.rate
  }

  seek(t: number, quiet = false) {
    t = clamp(t, 0, Math.max(this.duration, this.time, t))
    const f = Math.round(t * this.fps) / this.fps
    this.anchor = null
    this.time = f
    for (const s of this.subs) s(f)
    if (this.playing) this.begin(); else if (this.scrubSound && !quiet) this.blip(f)
    this.redraw()
  }
  private peekAt: number | null = null
  /** Shows another moment without moving the playhead. */
  peek(t: number | null, sound = false) { if (t === this.peekAt) return; this.peekAt = t; if (t !== null && sound && !this.playing && this.scrubSound) this.blip(t); this.redraw() }
  step(frames: number) { if (this.playing) this.pause(); this.seek(Math.max(0, Math.round(this.time * this.fps) + frames) / this.fps) }

  private context(): AudioContext {
    if (!this.ac) {
      this.ac = new AudioContext({ sampleRate: RATE, latencyHint: 'interactive' })
      this.out = this.ac.createGain()
      this.out.connect(this.ac.destination)
      this.applyVolume()
    }
    return this.ac
  }
  get audioContext() { return this.context() }
  applyVolume() { if (this.out && this.ac) this.out.gain.setTargetAtTime(this.muted ? 0 : this.volume ** 2, this.ac.currentTime, 0.01) }

  toggle() { if (this.playing) this.pause(); else this.play(1) }
  play(rate = 1) {
    const d = this.duration
    if (d <= 0) return
    if (this.playing) this.time = this.position()
    this.anchor = null
    const [a, b] = this.bounds()
    if (rate > 0 && this.time >= b - 0.5 / this.fps) this.time = a
    if (rate > 0 && this.time < a) this.time = a
    if (rate < 0 && this.time <= a) this.time = b
    this.rate = rate; this.playing = true
    this.stats.scale = Math.max(this.stats.scale, 0.75)
    const ac = this.context()
    ac.resume().catch(() => {})
    this.begin()
    this.changed()
    this.wake()
  }
  pause() {
    if (!this.playing) return
    this.time = clamp(this.position(), 0, this.duration)
    this.time = Math.round(this.time * this.fps) / this.fps
    this.playing = false; this.buffering = false; this.run++
    this.anchor = null
    this.silence()
    clearInterval(this.timer); this.timer = 0
    for (const s of this.subs) s(this.time)
    this.changed()
    this.redraw()
  }

  private silence() {
    const now = this.ac?.currentTime ?? 0
    for (const s of this.playlist) { try { s.gain.gain.setTargetAtTime(0, now, 0.004); s.node.stop(now + 0.03) } catch { /* has ended */ } }
    this.playlist = []
    this.meter = []
  }

  /** (Re)starts playing at this.time as soon as sound and picture are there. */
  private async begin() {
    const run = ++this.run
    this.time = clamp(this.position(), 0, this.duration)
    this.anchor = null
    this.silence()
    const from = Math.round((this.time * RATE) / BLOCK) * BLOCK
    this.buffering = true
    this.lastFrame = -1
    const until = performance.now() + 4000
    this.plan(this.time)
    const sound = this.hears() ? this.sound.want(this.mixer.needs(from, RATE * 0.5)) : null
    if (sound) await Promise.race([sound, new Promise((r) => setTimeout(r, 3000))])
    while (run === this.run && !this.framesReady(this.time) && performance.now() < until) await new Promise((r) => setTimeout(r, 8))
    if (run !== this.run || !this.playing) return
    const ac = this.context()
    if (ac.state !== 'running') await Promise.race([ac.resume(), new Promise((r) => setTimeout(r, 400))])
    if (run !== this.run || !this.playing) return
    const start = Math.round((ac.currentTime + 0.05) * RATE) / RATE
    this.anchor = { ctx: start, tl: this.time, wall: performance.now() + 50 }
    this.nextSample = from; this.nextAt = start
    this.buffering = false
    this.schedule()
    if (!this.timer) this.timer = window.setInterval(() => this.schedule(), 40)
    this.changed()
    this.wake()
  }
  private hears() { return this.rate > 0 && this.rate <= 2 }

  private schedule() {
    const { ac, out } = this
    if (!this.playing || this.buffering || !ac || !out || !this.hears() || ac.state !== 'running') return
    this.playlist = this.playlist.filter((s) => s.end > ac.currentTime)
    while (this.nextAt < ac.currentTime + AHEAD) {
      const parts = this.mixer.needs(this.nextSample, CHUNK)
      const wait = this.sound.want(parts)
      if (wait) {
        if (this.nextAt < ac.currentTime + 0.03) this.begin()
        return
      }
      if (this.nextAt < ac.currentTime) {
        // The page was busy for too long. Catch up without moving picture against sound.
        const skip = Math.ceil(((ac.currentTime + 0.02 - this.nextAt) * RATE * this.rate) / BLOCK) * BLOCK
        this.nextSample += skip; this.nextAt += skip / RATE / this.rate
        continue
      }
      const b = ac.createBuffer(2, CHUNK, RATE), l = b.getChannelData(0), r = b.getChannelData(1)
      const [pl, pr] = this.mixer.render(this.nextSample, l, r)
      for (let i = 0; i < CHUNK; i += BLOCK * 2) {
        let a = 0, c = 0
        for (let j = i; j < i + BLOCK * 2; j++) { const x = Math.abs(l[j]), y = Math.abs(r[j]); if (x > a) a = x; if (y > c) c = y }
        this.meter.push({ at: this.nextAt + i / RATE / this.rate, l: a, r: c })
      }
      void pl; void pr
      this.emit(ac, out, b, this.nextAt, this.rate)
      this.nextSample += CHUNK
      this.nextAt += CHUNK / RATE / this.rate
    }
    this.sound.want(this.mixer.needs(this.nextSample, RATE * 6 * Math.max(1, this.rate)))
  }
  private emit(ac: AudioContext, out: GainNode, b: AudioBuffer, at: number, rate: number) {
    const node = ac.createBufferSource(), gain = ac.createGain()
    node.buffer = b; node.playbackRate.value = rate
    node.connect(gain).connect(out)
    node.start(at)
    this.playlist.push({ node, gain, end: at + b.duration / rate })
  }

  private warm = 0
  /** Loads the sound around the playhead, so play starts at once. */
  private warmSound() { clearTimeout(this.warm); this.warm = window.setTimeout(() => { if (!this.playing) this.sound.want(this.mixer.needs(Math.round((this.time * RATE) / BLOCK) * BLOCK, RATE * 2)) }, 150) }

  private lastBlip = 0
  private scrub: Mixer | null = null
  /** A very short bit of sound while the playhead is moved. */
  private blip(t: number) {
    this.warmSound()
    if (!this.ac || this.ac.state !== 'running' || this.muted) return
    const now = performance.now()
    if (now - this.lastBlip < 55) return
    const from = Math.round((t * RATE) / BLOCK) * BLOCK
    if (this.sound.want(this.mixer.needs(from, BLOCK * 8))) return
    this.lastBlip = now
    this.scrub ??= new Mixer(this.project, this.sound)
    this.scrub.update(this.project)
    const n = BLOCK * 7, b = this.ac.createBuffer(2, n, RATE), l = b.getChannelData(0), r = b.getChannelData(1)
    this.scrub.render(from, l, r)
    for (let i = 0; i < 360; i++) { const g = i / 360; l[i] *= g; r[i] *= g; l[n - 1 - i] *= g; r[n - 1 - i] *= g }
    this.emit(this.ac, this.out as GainNode, b, this.ac.currentTime + 0.005, 1)
  }

  levels(): Levels {
    const now = (this.ac?.currentTime ?? 0) - Math.min(0.25, this.ac?.outputLatency || 0)
    let v: Levels = { l: 0, r: 0 }
    while (this.meter.length && this.meter[0].at < now - 0.03) this.meter.shift()
    if (this.playing && this.meter.length && this.meter[0].at <= now + 0.02) v = this.meter[0]
    return v
  }

  destroy() { this.pause(); this.run++; cancelAnimationFrame(this.raf); this.video.close(); this.ac?.close().catch(() => {}); this.subs.clear(); this.states.clear() }
}
