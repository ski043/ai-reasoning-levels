import type { Equalizer } from './equalizer'

export type Media = {
  id: string
  name: string
  type: 'video' | 'audio' | 'image'
  duration: number | null
  width: number | null
  height: number | null
  hasAudio: boolean
}

export type MediaInfo = {
  bytes: number
  mime: string
  fps?: number
  codec: string
  channels?: number
  videoIndex?: number
  pictureEnd?: number
  audioIndex?: number
  direct: boolean
  hdr?: boolean
  alpha?: boolean
  nonSquare?: boolean
  starter?: boolean
  sound?: string
  proxy?: 'ready' | 'processing' | 'failed'
  preview?: 'ready' | 'processing' | 'failed'
  thumbs?: number
  waveform?: boolean
}

export type Asset = Media & MediaInfo
export type AssetMap = Record<string, Asset>
export type LevelRange = [number, number]
export type Keyframe = {
  easeRange?: LevelRange
  at: number
  x: number
  y: number
  scale: number
  rotation: number
  opacity: number
}
export type Transform = Omit<Keyframe, 'at' | 'easeRange'>
export type ItemBase = {
  id: string
  start: number
  track?: string
  fadeInRange?: LevelRange
  fadeOutRange?: LevelRange
  fadeIn?: number
  fadeOut?: number
  disabled?: boolean
  label?: string
  groupId?: string
  scale?: number
  rotation?: number
  opacity?: number
  motion?: Keyframe[]
  easing?: 'linear' | 'smooth'
}
export type Transition = {
  type: 'dissolve' | 'wipe' | 'slide' | 'zoom' | 'dip' | 'flash' | 'iris'
  duration: number
}
export type Grade = {
  brightness?: number
  contrast?: number
  saturation?: number
  hue?: number
  sepia?: number
  blur?: number
  vignette?: number
}
export type Chroma = { color: string; tolerance: number; softness: number; spill: number }
export type Clip = ItemBase &
  Grade & {
    mediaId: string
    in: number
    out: number
    volume: number
    fadeIn: number
    fadeOut: number
    pan?: number
    trimDb?: number
    equalizer?: Equalizer
    levels?: { at: number; value: number }[]
    muted?: boolean
    speed?: number
    x?: number
    y?: number
    fit?: 'contain' | 'cover' | 'stretch'
    flipX?: boolean
    flipY?: boolean
    crop?: { left: number; top: number; right: number; bottom: number }
    transition?: Transition
    look?: string
    freeze?: number
    radius?: number
    chroma?: Chroma
    mask?: 'circle' | 'ellipse' | 'diamond'
    backdrop?: number
    mix?: 'screen' | 'multiply' | 'overlay' | 'lighten' | 'darken' | 'source-over'
  }
export type Title = ItemBase & {
  text: string
  end: number
  x: number
  y: number
  size: number
  color: string
  font?: string
  bold?: boolean
  italic?: boolean
  tracking?: number
  lineHeight?: number
  align?: 'left' | 'center' | 'right'
  stroke?: number
  strokeColor?: string
  shadow?: number
  background?: string
  bgOpacity?: number
  radius?: number
  padding?: number
  animation?: 'none' | 'rise' | 'pop' | 'slide' | 'type' | 'drift'
  animationDuration?: number
  animationWindow?: { offset: number; duration: number }
  caption?: boolean
  shape?: 'box' | 'circle' | 'arrow' | 'line' | 'triangle' | 'star' | 'heart' | 'ring' | 'check'
  width?: number
}
export type Item = Clip | Title
export type Group = 'titles' | 'clips' | 'overlays' | 'audio'
export type Track = {
  id: string
  group: Group
  name: string
  locked?: boolean
  hidden?: boolean
  muted?: boolean
  solo?: boolean
  volume?: number
}
export type Bin = { id: string; name: string; items: string[] }
export type Marker = { id: string; time: number; name: string; color?: string; chapter?: boolean }
export type Project = {
  id: string
  version: number
  name: string
  width: number
  height: number
  fps: number
  clips: Clip[]
  audio: Clip[]
  titles: Title[]
  overlays?: Clip[]
  tracks?: Track[]
  markers?: Marker[]
  background?: string
  masterVolume?: number
  quality?: 'compact' | 'high' | 'master'
  starter?: boolean
  favorites?: string[]
  library?: string[]
  bins?: Bin[]
}
export type SavedVersion = {
  version: number
  name: string
  created: number
  duration: number
  items: number
  missing: number
}
export type Job = {
  id: string
  projectId: string
  status: 'queued' | 'running' | 'done' | 'failed' | 'cancelled'
  progress: number
  error: string | null
}
export type HistoryJob = Job & {
  name: string
  created: number
  version: number
  width: number
  height: number
  duration: number
  bytes?: number
}

export const uid = (): string => {
  if (globalThis.crypto.randomUUID) return globalThis.crypto.randomUUID()
  // Browsers on a private network may expose getRandomValues without UUID.
  return Array.from(globalThis.crypto.getRandomValues(new Uint8Array(16)), v =>
    v.toString(16).padStart(2, '0'),
  ).join('')
}
export const clamp = (n: number, min = 0, max = 1) => Math.min(max, Math.max(min, n))
export const round = (n: number, digits = 6) => Number(n.toFixed(digits))
export const frame = (t: number, fps: number) => Math.round(t * fps) / fps
export const frameCeil = (t: number, fps: number) => Math.ceil(t * fps - 1e-5)
export const isTitle = (item: Item): item is Title => 'end' in item && !('mediaId' in item)
export const rate = (item: Item) => (isTitle(item) ? 1 : (item.speed ?? 1))
export const lengthOf = (item: Item) =>
  isTitle(item) ? item.end - item.start : (item.out - item.in) / rate(item)
export const endOf = (item: Item) => (isTitle(item) ? item.end : item.start + lengthOf(item))
// Adjacent pieces of the same recording can share a decoder and its clock.
// Use a tight tolerance so a deliberate one-frame slip starts a new run.
export function continuousSource(a: Clip, b: Clip) {
  return (
    a.mediaId === b.mediaId &&
    a.freeze == null &&
    b.freeze == null &&
    rate(a) === rate(b) &&
    Math.abs(a.out - b.in) < 1e-6 &&
    Math.abs(endOf(a) - b.start) < 1e-6
  )
}
export const activeAt = (item: Item, time: number) => time >= item.start - 1e-7 && time < endOf(item) - 1e-7
export const groups: Group[] = ['titles', 'overlays', 'clips', 'audio']
export const defaultNames: Record<Group, string> = {
  titles: 'Text',
  overlays: 'Overlay',
  clips: 'Video',
  audio: 'Audio',
}
export const trackId = (item: Item, group: Group) => item.track || group
export function allItems(p: Project): Item[] {
  return [...p.clips, ...p.audio, ...p.titles, ...(p.overlays || [])]
}
export function duration(p: Project) {
  let end = 0
  for (const g of groups) for (const item of p[g] || []) end = Math.max(end, endOf(item))
  return round(end, 9)
}
export function findItem(p: Project, id: string | undefined) {
  if (!id) return
  for (const group of groups) {
    const item = (p[group] as Item[] | undefined)?.find(i => i.id === id)
    if (item) return { group, item, track: trackId(item, group) }
  }
}
export function tracksOf(p: Project) {
  const tracks: Track[] = []
  for (const group of groups) {
    const inGroup = p.tracks?.filter(t => t.group === group).map(t => ({ ...t })) ?? []
    const ids = new Set((p[group] ?? []).map(i => trackId(i, group)))
    if (!inGroup.length && group !== 'overlays') ids.add(group)
    for (const id of ids)
      if (!inGroup.some(t => t.id === id)) inGroup.push({ id, group, name: defaultNames[group] })
    tracks.push(...inGroup)
  }
  return tracks
}
export function itemsOn(p: Project, t: Track): Item[] {
  return ((p[t.group] || []) as Item[])
    .filter(i => trackId(i, t.group) === t.id)
    .sort((a, b) => a.start - b.start)
}
export function mediaIds(p: Project) {
  return [...new Set([...p.clips, ...p.audio, ...(p.overlays || [])].map(i => i.mediaId))]
}
export function projectMedia(p: Project) {
  return [...new Set([...mediaIds(p), ...(p.bins || []).flatMap(bin => bin.items)])]
}
export function fadeGain(t: number, duration: number | undefined, range?: LevelRange) {
  if (!duration) return 1
  const amount = clamp(t / duration)
  return range ? range[0] + (range[1] - range[0]) * amount : amount
}
export function envelope(item: Item, local: number) {
  return (
    fadeGain(local, item.fadeIn, item.fadeInRange) *
    fadeGain(lengthOf(item) - local, item.fadeOut, item.fadeOutRange)
  )
}
export const sourceGain = (c: Clip) => c.volume * 10 ** ((c.trimDb ?? 0) / 20)
export function gain(item: Clip, p: Project, track: Track | undefined, withMaster = true) {
  return item.disabled || item.muted || track?.muted || track?.hidden || item.freeze != null
    ? 0
    : sourceGain(item) * (withMaster ? (p.masterVolume ?? 1) : 1) * (track?.volume ?? 1)
}
// Some recordings end with an audio tail. Hold the last decodable frame
// when seeking into the tail without changing the timeline's audio clock.
export function pictureTime(m: Asset, time: number) {
  return m.pictureEnd ? Math.min(time, Math.max(0, m.pictureEnd - 0.0001)) : time
}
export function sourceTime(i: Clip, t: number) {
  return i.freeze ?? clamp(i.in + (t - i.start) * rate(i), i.in, Math.max(i.in, i.out - 0.00001))
}
export function transformAt(i: Item, local: number): Transform {
  const initial = {
    x: i.x ?? 0.5,
    y: i.y ?? 0.5,
    scale: i.scale ?? 1,
    rotation: i.rotation ?? 0,
    opacity: i.opacity ?? 1,
  }
  if (!i.motion?.length) return initial
  const keys = i.motion
  const next = keys.findIndex(k => k.at > local)
  if (next === -1) {
    const { x, y, rotation, scale, opacity } = keys[keys.length - 1]
    return { x, y, rotation, scale, opacity }
  }
  const a = next ? keys[next - 1] : { ...initial, at: 0 },
    b = keys[next]
  const x = clamp((local - a.at) / (b.at - a.at || 1))
  let k = x
  if (i.easing === 'smooth') {
    const smooth = (v: number) => v * v * (3 - 2 * v)
    const [start, end] = b.easeRange ?? [0, 1]
    const span = smooth(end) - smooth(start)
    if (span > 1e-12) k = (smooth(start + x * (end - start)) - smooth(start)) / span
  }
  const value = (prop: keyof Transform) => a[prop] + (b[prop] - a[prop]) * k
  return {
    x: value('x'),
    y: value('y'),
    scale: value('scale'),
    rotation: value('rotation'),
    opacity: value('opacity'),
  }
}
export function timecode(t: number, fps = 30, short = false) {
  const pad = (n: number, count = 2) => String(n).padStart(count, '0')
  const frames = Math.max(0, Math.round(t * fps))
  const seconds = Math.floor((frames + 1e-6) / fps)
  const f = frames - Math.ceil(seconds * fps - 1e-6)
  return (
    (short && seconds < 3600 ? '' : pad(Math.floor(seconds / 3600)) + ':') +
    pad(Math.floor(seconds / 60) % 60) +
    ':' +
    pad(seconds % 60) +
    ':' +
    pad(Math.max(f, 0), fps > 100 ? 3 : 2)
  )
}
export function secondsLabel(t: number) {
  const n = Math.max(0, Math.floor(t + 0.00001))
  return (
    (n >= 3600 ? Math.floor(n / 3600) + ':' : '') +
    String(Math.floor(n / 60) % 60).padStart(2, '0') +
    ':' +
    String(n % 60).padStart(2, '0')
  )
}
export function parseTime(value: string, fps: number) {
  if (!value.trim()) return NaN
  const parts = value.split(':').map(Number)
  if (parts.length < 2) return Number(value)
  const frames = parts.length === 4 ? parts.pop() : undefined
  const seconds = parts.reduce((a, b) => a * 60 + b, 0)
  // At fractional rates the first frame in a second usually begins a little
  // after the second boundary. Count from the same frame as timecode().
  return frames == null ? seconds : (Math.ceil(seconds * fps - 1e-6) + frames) / fps
}
export function blank(name = 'Untitled project', width = 1920, height = 1080, fps = 30): Project {
  return { id: '', name, width, height, fps, version: 0, clips: [], audio: [], titles: [] }
}
