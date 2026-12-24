import { useSyncExternalStore } from 'react'
import { clamp, contains, duration, end, lanes, lengthOf } from '../shared/edit.js'

export type Lane = 'clips' | 'overlays' | 'titles' | 'audio'
export type Media = {
  id: string
  name: string
  type: 'audio' | 'video' | 'image'
  width: number | null
  height: number | null
  duration: number | null
  hasAudio: boolean
}
export type Item = {
  id: string
  start: number
  end?: number
  mediaId?: string
  in?: number
  out?: number
  volume?: number
  fadeIn?: number
  fadeOut?: number
  text?: string
  size?: number
  color?: string
  font?: string
  x?: number
  y?: number
  opacity?: number
  scale?: number
  rotation?: number
  cropTop?: number
  cropRight?: number
  cropLeft?: number
  cropBottom?: number
  flipX?: boolean
  flipY?: boolean
  fit?: string
  brightness?: number
  contrast?: number
  saturation?: number
  sepia?: number
  speed?: number
  transition?: string
  transitionTime?: number
  tail?: number
  mixIn?: number
  mixOut?: number
  pushIn?: number
  pushOut?: number
  motion?: string
  shadow?: boolean
  stroke?: string
  outline?: number
  align?: string
  tracking?: number
  background?: string | null
  shape?: string
  ratio?: number
  radius?: number
  caption?: boolean
  muted?: boolean
  hidden?: boolean
}
export type Project = {
  id: string
  version: number
  name: string
  width: number
  height: number
  fps: number
  clips: Item[]
  overlays: Item[]
  titles: Item[]
  audio: Item[]
  hidden?: Lane[]
  locked?: Lane[]
  muted?: Lane[]
  markers?: { id: string; name: string; time: number }[]
}
export type Choice = { lane: Lane; id: string }
export type Tab = 'Media' | 'Audio' | 'Text' | 'Captions' | 'Elements' | 'Filters'
export type Modal = 'projects' | 'create' | 'settings' | 'exports' | 'keys' | 'record' | 'rename' | null
export type Job = {
  id: string
  name: string
  status: string
  progress: number
  error: string | null
  projectId: string
}
export type Look = Pick<Item, 'brightness' | 'contrast' | 'saturation' | 'sepia'>
export const original = { brightness: 1, contrast: 1, saturation: 1, sepia: 0 }
export const looks: Record<string, Look> = {
  Original: original,
  Cinema: { brightness: 0.97, contrast: 1.2, saturation: 0.74 },
  Amber: { brightness: 1.06, contrast: 1.1, saturation: 1.28, sepia: 0.39 },
  Noir: { saturation: 0, contrast: 1.38, brightness: 1.05 },
  Dusk: { saturation: 0.6, brightness: 0.81, contrast: 0.93, sepia: 0.16 },
  Pop: { saturation: 1.56, contrast: 1.12 },
  Vintage: { sepia: 0.76, brightness: 1.02, contrast: 1.2 },
  Soft: { brightness: 1.12, saturation: 0.85, contrast: 0.84 },
}
export const uid = () => crypto.randomUUID()
export const snap = (n: number, fps: number) => Math.max(0, Math.round(n * fps) / fps)
export const normalize = (p: Project) => ({ ...p, overlays: p.overlays || [] })
export const clock = (n: number, fps?: number) => {
  const rate = Math.round(fps || 1)
  const f = fps ? Math.round(n * fps) : Math.floor(n)
  const total = Math.floor(f / rate)
  const opts = [Math.floor(total / 60) % 60, total % 60]
  if (total >= 3600) opts.unshift(Math.floor(total / 3600))
  if (fps) opts.push(f % rate)
  return opts.map((v) => String(v).padStart(2, '0')).join(':')
}
export const asset = (id: string, kind = 'preview') => '/api/media/' + id + '/' + kind
export const basename = (name: string) => name.replace(/\.[^.]+$/, '')
export const lanesList = lanes as Lane[]
export function find(p: Project, s: Choice | null) {
  return s ? p[s.lane].find((c) => c.id === s.id) : undefined
}
export function makeClip(m: Media, t = 0): Item {
  return { id: uid(), mediaId: m.id, start: t, in: 0, out: m.duration ?? 5, volume: 1, fadeIn: 0, fadeOut: 0 }
}
export function move(i: Item, t: number): Item {
  const start = Math.max(0, t)
  return i.end != null ? { ...i, start, end: start + duration(i) } : { ...i, start }
}
export function limitFades(i: Item): Item {
  const d = duration(i)
  return { ...i, fadeIn: Math.min(i.fadeIn || 0, d), fadeOut: Math.min(i.fadeOut || 0, d) }
}
export function trim(i: Item, side: 'left' | 'right', t: number, m: Media | undefined, fps: number) {
  const left = side === 'left',
    v = i.speed ?? 1,
    min = Math.min(duration(i), 1 / fps)
  let a = i.start,
    b = end(i)
  if (left) a = clamp(t, m?.duration != null ? Math.max(0, i.start - i.in! / v) : 0, b - min)
  else b = clamp(t, a + min, m?.duration != null ? i.start + (m.duration - i.in!) / v : 86400)
  if (i.end != null) return limitFades({ ...i, start: a, end: b })
  const from = m?.type === 'image' ? 0 : Math.max(0, i.in! + (a - i.start) * v)
  return limitFades({ ...i, start: a, in: from, out: Math.min(m?.duration ?? Infinity, from + (b - a) * v) })
}
export const order = (arr: Item[]) => arr.slice().sort((a, b) => a.start - b.start)
// Collision-free insert. Moving into another shot swaps the running order and
// keeps existing gaps outside the affected range.
export function arrange(arr: Item[], i: Item, existing = false) {
  const rest = order(arr.filter((c) => c.id !== i.id))
  const collides = rest.some((c) => end(c) > i.start + 1e-7 && c.start < end(i) - 1e-7)
  if (!collides) return order([...rest, i])
  const old = existing ? arr.find((c) => c.id === i.id) : undefined
  if (old) {
    const prev = order(arr),
      from = prev.findIndex((c) => c.id === i.id)
    let to = prev.findIndex((c) => contains(c, i.start + duration(i) / 2))
    if (to < 0) to = prev.findIndex((c) => c.start > i.start)
    if (to < 0) to = prev.length - 1
    if (from === to) return prev
    const a = Math.min(from, to),
      b = Math.max(from, to)
    const next = prev.slice()
    next.splice(from, 1)
    next.splice(to, 0, i)
    let t = prev[a].start
    for (let j = a; j <= b; j++) {
      next[j] = move(next[j], t)
      t = end(next[j])
    }
    return next
  }
  let start = i.start
  const target = rest.find((c) => contains(c, start))
  if (target) start = start > target.start + duration(target) / 2 ? end(target) : target.start
  const after = rest.find((c) => c.start >= start - 1e-8)
  const shift = after ? Math.max(0, start + duration(i) - after.start) : 0
  return order([...rest.map((c) => (c.start >= start - 1e-8 ? move(c, c.start + shift) : c)), move(i, start)])
}
export function replace(p: Project, lane: Lane, i: Item) {
  const arr = p[lane].map((c) => (c.id === i.id ? i : c))
  if (lane !== 'clips') return { ...p, [lane]: arr }
  const sorted = order(arr)
  for (let k = 1; k < sorted.length; k++) {
    if (sorted[k].start < end(sorted[k - 1])) sorted[k] = move(sorted[k], end(sorted[k - 1]))
  }
  return { ...p, clips: sorted }
}
export async function api<T>(path: string, method = 'GET', body?: unknown): Promise<T> {
  const res = await fetch('/api/' + path, {
    method,
    headers: body ? { 'Content-Type': 'application/json' } : {},
    body: body ? JSON.stringify(body) : undefined,
  })
  if (res.status === 204) return undefined as T
  const result = await res.json()
  if (!res.ok) throw Object.assign(Error(result.error), { status: res.status })
  return result
}
function blank(name = 'Untitled project', width = 1920, height = 1080, fps = 30) {
  return { name, width, height, fps, clips: [], overlays: [], audio: [], titles: [] } as unknown as Project
}
export const stockFiles = [
  'Lookout.mp4',
  'High Sierra.mp4',
  'Red Valley.mp4',
  'Blue Hour.mp4',
  'Golden Coast.jpg',
  'Daybreak.m4a',
  'In Transit.m4a',
  'Drifting.m4a',
]
async function example() {
  const stock = await Promise.all(
    stockFiles.slice(0, 6).map((n) => api<Media>('studio/' + encodeURIComponent(n), 'POST')),
  )
  const p = blank('Wildlands', 1920, 1080, 24)
  p.clips = [0, 1, 2, 3].map((k) => ({ ...makeClip(stock[k], k * 6), out: 6, fadeOut: k === 3 ? 0.85 : 0 }))
  p.audio = [{ ...makeClip(stock[5]), out: 24, volume: 0.78, fadeIn: 0.45, fadeOut: 1.6 }]
  p.titles = [
    {
      id: uid(),
      text: 'WILDLANDS',
      start: 0,
      end: 5,
      x: 0.5,
      y: 0.535,
      size: 0.104,
      tracking: 0.135,
      shadow: true,
      font: 'Modern',
      color: '#fffaf0',
      fadeOut: 0.48,
    },
    {
      id: uid(),
      text: 'A film by Vela',
      start: 19,
      end: 23.5,
      x: 0.5,
      y: 0.74,
      size: 0.052,
      font: 'Serif',
      color: '#fffaf0',
      fadeIn: 0.55,
      fadeOut: 0.55,
      motion: 'rise',
    },
  ]
  return { p, stock }
}

type Frame = { p: Project; selection: Choice | null }
type Transfer = { name: string; progress: number; request: XMLHttpRequest }
export class Studio {
  p!: Project
  media: Media[] = []
  assets = new Map<string, Media>()
  selected: Choice | null = null
  past: Frame[] = []
  future: Frame[] = []
  clipboard?: { lane: Lane; item: Item }
  group = ''
  groupTime = 0
  tab: Tab = 'Media'
  modal: Modal = null
  notice = ''
  failure = ''
  busy = false
  jobs: Job[] = []
  uploads: Transfer[] = []
  tool: 'pointer' | 'blade' = 'pointer'
  magnetic = true
  loop = false
  quiet = false
  guides = false
  zoom = 0
  time = 0
  playing = false
  speed = 1
  private revision = 0
  private subscribers = new Set<() => void>()
  private clocks = new Set<() => void>()
  private saveTask?: Promise<void>
  private timer = 0
  private noticeTimer = 0
  private serial = 0
  private saved = 0
  private nextJobs = 0
  private version = 0
  private error = ''
  private draftKey = ''
  onSeek?: () => void
  playMedia?: () => void
  onScroll?: (t: number) => void
  openFile?: () => void
  fullScreen?: () => void
  get current() {
    return find(this.p, this.selected)
  }
  get total() {
    return lengthOf(this.p)
  }
  get dirty() {
    return this.serial !== this.saved
  }
  get status() {
    return this.error ? 'Retry save' : this.dirty ? 'Saving…' : 'Saved'
  }
  get running() {
    return this.jobs.filter((j) => ['queued', 'running'].includes(j.status))
  }
  get locked() {
    return this.selected && this.p.locked?.includes(this.selected.lane)
  }
  update = () => {
    this.revision++
    this.subscribers.forEach((cb) => cb())
  }
  listen = (cb: () => void) => {
    this.subscribers.add(cb)
    return () => {
      this.subscribers.delete(cb)
    }
  }
  tick = (cb: () => void) => {
    this.clocks.add(cb)
    return () => {
      this.clocks.delete(cb)
    }
  }
  getVersion = () => this.revision
  getTime = () => this.time
  setTime = (v: number) => {
    this.time = clamp(v, 0, this.total)
    this.clocks.forEach((cb) => cb())
  }
  seek = (v: number, scroll = false) => {
    this.setTime(v)
    this.onSeek?.()
    if (scroll) this.onScroll?.(this.time)
  }
  pause = () => {
    if (this.playing) {
      this.playing = false
      this.update()
      this.onSeek?.()
    }
  }
  play = (speed = 1) => {
    if (!this.total) return this.toast('Add something to your timeline to play it.')
    if (this.time >= this.total - 1e-6) this.seek(0, true)
    this.playing = true
    this.speed = speed
    this.playMedia?.()
    this.update()
  }
  toggle = () => (this.playing ? this.pause() : this.play())
  show = (modal: Modal) => {
    this.modal = modal
    if (modal) this.pause()
    this.update()
  }
  toast = (message: string) => {
    clearTimeout(this.noticeTimer)
    this.notice = message
    this.update()
    this.noticeTimer = window.setTimeout(() => {
      this.notice = ''
      this.update()
    }, 4100)
  }
  handle = (err: unknown) => this.toast(err instanceof Error ? err.message : String(err))
  setMedia(list: Media[]) {
    this.media = list
    this.assets = new Map(list.map((m) => [m.id, m]))
    this.update()
  }
  async refreshMedia() {
    const { media } = await api<{ media: Media[] }>('media')
    this.setMedia(media)
  }
  async init() {
    try {
      const id = new URL(location.href).searchParams.get('project')
      const [list, { media }] = await Promise.all([
        id
          ? api<Project>('projects/' + encodeURIComponent(id)).then((p) => [p])
          : api<{ projects: Project[] }>('projects').then((v) => v.projects),
        api<{ media: Media[] }>('media'),
      ])
      this.setMedia(media)
      let p = list.find((p) => p.id === localStorage.getItem('vela.last')) || list.at(-1)
      if (!p) {
        if (!media.length) {
          const sample = await example()
          this.setMedia(sample.stock)
          p = await api<Project>('projects', 'POST', sample.p)
          localStorage.setItem('vela.example', p.id)
        } else p = await api<Project>('projects', 'POST', blank())
      }
      this.load(p)
      this.poll()
      addEventListener('pagehide', this.persist)
      addEventListener('focus', () => {
        this.refreshMedia().catch(() => {})
      })
    } catch (e) {
      this.failure = (e as Error).message
      this.update()
    }
  }
  private load(p: Project) {
    this.p = normalize(p)
    this.version = p.version
    this.serial = this.saved = 0
    this.error = ''
    this.modal = null
    this.past = []
    this.future = []
    this.group = ''
    this.zoom = 0
    this.draftKey = 'vela.draft.' + p.id
    const draft = localStorage.getItem(this.draftKey)
    if (draft) {
      try {
        const data = JSON.parse(draft)
        if (
          data.p.id === p.id &&
          JSON.stringify({ ...data.p, version: p.version }) !== JSON.stringify(this.p)
        ) {
          this.p = normalize(data.p)
          this.version = data.version
          this.changed()
          this.toast('Recovered your local changes.')
        } else localStorage.removeItem(this.draftKey)
      } catch {}
    }
    const isSample = p.id === localStorage.getItem('vela.example')
    this.time = Math.min(
      this.total,
      Number(sessionStorage.getItem('vela.time.' + p.id) ?? (isSample ? 2.25 : 0)),
    )
    const active = this.p.clips.find((c) => contains(c, this.time)) || this.p.clips[0]
    this.selected = active ? { lane: 'clips', id: active.id } : null
    const previous = sessionStorage.getItem('vela.selection.' + p.id)
    if (previous)
      try {
        const selected = JSON.parse(previous)
        if (find(this.p, selected)) this.selected = selected
      } catch {}
    localStorage.setItem('vela.last', p.id)
    history.replaceState(null, '', '/?project=' + encodeURIComponent(p.id))
    document.title = this.p.name + ' · Vela'
    this.update()
    this.seek(this.time, true)
  }
  private backup() {
    try {
      localStorage.setItem(this.draftKey, JSON.stringify({ p: this.p, version: this.version }))
    } catch {}
  }
  persist = () => {
    sessionStorage.setItem('vela.selection.' + this.p.id, JSON.stringify(this.selected))
    sessionStorage.setItem('vela.time.' + this.p.id, String(this.time))
    if (this.dirty) {
      this.backup()
      void this.flush().catch(() => {})
    }
  }
  private changed() {
    this.serial++
    this.backup()
    clearTimeout(this.timer)
    this.timer = window.setTimeout(() => this.flush().catch(() => {}), 280)
    this.update()
  }
  flush = (): Promise<void> => {
    if (this.saveTask) return this.saveTask.then(() => (this.dirty ? this.flush() : undefined))
    if (!this.dirty) return Promise.resolve()
    this.error = ''
    const task = async () => {
      while (this.dirty) {
        const sent = this.serial,
          p = { ...this.p, version: this.version }
        try {
          const result = await api<Project>('projects/' + p.id, 'PUT', p)
          this.version = result.version
        } catch (e) {
          if ([409, 404].includes((e as any).status)) {
            const newName = p.name + ' (recovered)'
            const recovered = await api<Project>('projects', 'POST', { ...p, name: newName })
            this.version = recovered.version
            const old = this.draftKey
            this.p = { ...this.p, name: newName, id: recovered.id }
            this.draftKey = 'vela.draft.' + recovered.id
            this.backup()
            localStorage.removeItem(old)
            history.replaceState(null, '', '/?project=' + recovered.id)
            localStorage.setItem('vela.last', recovered.id)
            this.toast('Another session changed the project. Saved your edits in a separate copy.')
          } else throw e
        }
        this.saved = sent
        if (!this.dirty) localStorage.removeItem(this.draftKey)
        else this.backup()
      }
    }
    this.saveTask = task()
      .catch((e) => {
        this.error = e.message
        this.toast('Could not save. ' + e.message)
        if (!e.status || e.status >= 500)
          this.timer = window.setTimeout(() => this.flush().catch(() => {}), 3500)
        throw e
      })
      .finally(() => {
        this.saveTask = undefined
        this.update()
      })
    return this.saveTask
  }
  async open(id?: string, data?: Partial<Project>) {
    try {
      this.pause()
      await this.flush()
      const p = id
        ? await api<Project>('projects/' + id)
        : await api<Project>('projects', 'POST', { ...blank(), ...data })
      await this.refreshMedia()
      this.load(p)
    } catch (e) {
      this.handle(e)
    }
  }
  async sample() {
    const sample = await example()
    await this.open(undefined, sample.p)
  }
  private frame(): Frame {
    return { p: this.p, selection: this.selected }
  }
  commit(p: Project, group = '', selection = this.selected) {
    if (p === this.p) return
    if (!group || this.group !== group || Date.now() - this.groupTime > 700) {
      this.past.push(this.frame())
      if (this.past.length > 180) this.past.shift()
    }
    this.group = group
    this.groupTime = Date.now()
    this.future = []
    this.p = p
    this.selected = selection
    this.changed()
    if (this.time > this.total) this.seek(this.total)
    document.title = this.p.name + ' · Vela'
  }
  undo = (forward = false) => {
    const from = forward ? this.future : this.past,
      to = forward ? this.past : this.future
    const f = from.pop()
    if (!f) return
    this.pause()
    this.group = ''
    to.push(this.frame())
    this.p = { ...f.p, id: this.p.id }
    this.selected = f.selection
    this.changed()
    this.seek(this.time)
    document.title = this.p.name + ' · Vela'
  }
  select = (choice: Choice | null, focus = false) => {
    this.selected = choice
    this.group = ''
    if (focus && this.current && !contains(this.current, this.time)) this.seek(this.current.start, true)
    this.update()
  }
  canEdit(lane: Lane) {
    if (this.p.locked?.includes(lane)) {
      this.toast('Unlock this track to edit it.')
      return false
    }
    return true
  }
  change = (patch: Partial<Item>, group = '') => {
    const i = this.current,
      l = this.selected?.lane
    if (!i || !l || !this.canEdit(l)) return
    this.commit(replace(this.p, l, limitFades({ ...i, ...patch })), group ? group + i.id : '')
  }
  insert(lane: Lane, i: Item, focus = true) {
    if (!this.canEdit(lane)) return
    this.pause()
    const arr = lane === 'clips' ? arrange(this.p.clips, i) : [...this.p[lane], i]
    this.commit({ ...this.p, [lane]: arr }, '', { lane, id: i.id })
    if (focus && this.current) this.seek(this.current.start, true)
  }
  addMedia = (m: Media, lane: Lane = m.type === 'audio' ? 'audio' : 'clips', at?: number) => {
    if (lane === 'audio' && !m.hasAudio) return this.toast('This source has no sound.')
    if (lane !== 'audio' && m.type === 'audio') lane = 'audio'
    const start =
      at ??
      (lane === 'clips' ? this.p.clips.reduce((t, i) => Math.max(end(i), t), 0) : snap(this.time, this.p.fps))
    const i = makeClip(m, start)
    if (lane === 'overlays') Object.assign(i, { scale: 0.36, x: 0.75, y: 0.72 })
    this.insert(lane, i)
  }
  addTitle = (patch: Partial<Item> = {}, at = snap(this.time, this.p.fps)) => {
    this.insert('titles', {
      id: uid(),
      text: 'Your title',
      x: 0.5,
      y: 0.5,
      color: '#ffffff',
      size: 0.078,
      font: 'Modern',
      start: at,
      end: at + 3,
      ...patch,
    })
  }
  remove = (ripple = false) => {
    const i = this.current,
      l = this.selected?.lane
    if (!i || !l || !this.canEdit(l)) return
    const p = { ...this.p, [l]: this.p[l].filter((c) => c !== i) }
    if (ripple) {
      for (const lane of lanesList)
        if (!p.locked?.includes(lane))
          p[lane] = p[lane].map((c) => (c.start >= end(i) - 1e-7 ? move(c, c.start - duration(i)) : c))
      p.clips = order(p.clips)
      for (let k = 1; k < p.clips.length; k++)
        if (p.clips[k].start < end(p.clips[k - 1])) p.clips[k] = move(p.clips[k], end(p.clips[k - 1]))
    }
    this.commit(p, '', null)
  }
  split = (at = this.time, selection = this.selected) => {
    const t = snap(at, this.p.fps)
    let c = find(this.p, selection)
    if (!c || !contains(c, t)) {
      for (const l of lanesList) {
        c = this.p[l].find((i) => contains(i, t) && !this.p.locked?.includes(l))
        if (c) {
          selection = { lane: l, id: c.id }
          break
        }
      }
    }
    if (!c || !selection || c.start + 1 / this.p.fps - 1e-6 > t || end(c) - 1 / this.p.fps + 1e-6 < t)
      return this.toast('Place the playhead inside a clip to split it.')
    const lane = selection.lane
    if (!this.canEdit(lane)) return
    const m = this.assets.get(c.mediaId!)
    const a = { ...trim(c, 'right', t, m, this.p.fps), fadeOut: 0 }
    const b = { ...trim(c, 'left', t, m, this.p.fps), id: uid(), fadeIn: 0, motion: 'none', transition: 'cut' }
    this.commit({ ...this.p, [lane]: this.p[lane].flatMap((i) => (i === c ? [a, b] : [i])) }, '', {
      lane,
      id: b.id,
    })
    this.seek(t)
  }
  duplicate = (paste = false) => {
    const item = paste ? this.clipboard?.item : this.current,
      l = paste ? this.clipboard?.lane : this.selected?.lane
    if (item && l) this.insert(l, { ...move(item, paste ? snap(this.time, this.p.fps) : end(item)), id: uid() })
  }
  compact = () => {
    if (!this.canEdit('clips')) return
    let cursor = 0
    const original = order(this.p.clips)
    const clips = original.map((c) => {
      const shot = move(c, cursor)
      cursor = end(shot)
      return shot
    })
    if (!clips.some((c, k) => Math.abs(c.start - original[k].start) > 0.00001))
      return this.toast('The video track has no gaps.')
    this.commit({ ...this.p, clips })
  }
  stack = (up: boolean) => {
    const l = this.selected?.lane,
      i = this.current
    if ((l !== 'overlays' && l !== 'titles') || !i || !this.canEdit(l)) return
    const other = this.p[l].filter((c) => c !== i)
    this.commit({ ...this.p, [l]: up ? [...other, i] : [i, ...other] })
  }
  detach = () => {
    const c = this.current,
      l = this.selected?.lane
    if (
      !c ||
      !l ||
      !this.assets.get(c.mediaId!)?.hasAudio ||
      l === 'audio' ||
      !this.canEdit(l) ||
      !this.canEdit('audio')
    )
      return
    const a = { ...c, id: uid(), muted: false }
    this.commit({ ...replace(this.p, l, { ...c, muted: true }), audio: [...this.p.audio, a] }, '', {
      lane: 'audio',
      id: a.id,
    })
  }
  marker = () => {
    const time = snap(this.time, this.p.fps),
      markers = this.p.markers ?? []
    const cur = markers.find((m) => Math.abs(m.time - time) < 0.5 / this.p.fps)
    this.commit({
      ...this.p,
      markers: cur
        ? markers.filter((m) => m !== cur)
        : [...markers, { id: uid(), time, name: 'Marker ' + (markers.length + 1) }],
    })
  }
  async stock(n: string) {
    const m = await api<Media>('studio/' + encodeURIComponent(n), 'POST')
    if (!this.assets.has(m.id)) this.setMedia([...this.media, m])
    return m
  }
  async import(files: File[], onAdd?: (m: Media) => void) {
    this.tab = 'Media'
    this.update()
    for (const f of files) {
      const request = new XMLHttpRequest(),
        transfer: Transfer = { name: f.name, progress: 0, request }
      this.uploads.push(transfer)
      this.update()
      try {
        const m = await new Promise<Media>((resolve, reject) => {
          request.open('POST', '/api/media?name=' + encodeURIComponent(f.name))
          request.responseType = 'json'
          request.upload.onprogress = (e) => {
            transfer.progress = e.loaded / (e.total || f.size)
            this.update()
          }
          request.onload = () =>
            request.status === 201
              ? resolve(request.response)
              : reject(Error(request.response?.error || 'Import failed.'))
          request.onerror = () => reject(Error('Could not reach the server.'))
          request.onabort = () => reject(Error('Import cancelled.'))
          request.send(f)
        })
        this.setMedia([...this.media.filter((x) => x.id !== m.id), m])
        onAdd?.(m)
      } catch (e) {
        this.toast(f.name + ' — ' + (e as Error).message)
      } finally {
        this.uploads = this.uploads.filter((x) => x !== transfer)
        this.update()
      }
    }
  }
  poll = async () => {
    clearTimeout(this.nextJobs)
    try {
      this.jobs = (await api<{ exports: Job[] }>('exports')).exports
      this.update()
      if (this.running.length) this.nextJobs = window.setTimeout(this.poll, 650)
    } catch {
      this.nextJobs = window.setTimeout(this.poll, 3000)
    }
  }
  export = async () => {
    if (this.busy || !this.total) return
    this.busy = true
    this.update()
    try {
      await this.flush()
      await api('projects/' + this.p.id + '/exports', 'POST')
      this.show('exports')
      await this.poll()
    } catch (e) {
      this.handle(e)
    } finally {
      this.busy = false
      this.update()
    }
  }
}
export const s = new Studio()
export const useStudio = () => {
  useSyncExternalStore(s.listen, s.getVersion)
  return s
}
export const useTime = () => useSyncExternalStore(s.tick, s.getTime)
