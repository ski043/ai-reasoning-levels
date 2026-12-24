export type Media = {
  id: string
  name: string
  type: 'video' | 'audio' | 'image'
  duration: number | null
  width: number | null
  height: number | null
  hasAudio: boolean
}
export type Transition = { type: 'dip' | 'dissolve' | 'wipe'; duration: number }
export type Clip = {
  transition?: Transition
  id: string
  mediaId: string
  start: number
  in: number
  out: number
  volume: number
  fadeIn: number
  fadeOut: number
  muted?: boolean
  speed?: number
  scale?: number
  x?: number
  y?: number
  rotation?: number
  flipX?: boolean
  opacity?: number
  brightness?: number
  contrast?: number
  saturation?: number
}
export type Title = {
  id: string
  text: string
  start: number
  end: number
  x: number
  y: number
  size: number
  color: string
  font?: string
  bold?: boolean
  italic?: boolean
  shadow?: boolean
  background?: string
  fadeIn?: number
  fadeOut?: number
}
export type Item = Clip | Title
export type Marker = { id: string; time: number; label: string }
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
  markers?: Marker[]
}
export type Track = 'clips' | 'audio' | 'titles' | 'overlays'
export const uid = () =>
  globalThis.crypto.randomUUID?.() ?? Math.random().toString(36).slice(2) + Date.now().toString(36)
export const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(value, max))
export const isTitle = (item: Item): item is Title => 'text' in item
export const duration = (item: Item) =>
  isTitle(item) ? item.end - item.start : (item.out - item.in) / (item.speed ?? 1)
export const end = (item: Item) => (isTitle(item) ? item.end : item.start + duration(item))
export const allItems = (p: Project): Item[] => [...p.clips, ...(p.overlays ?? []), ...p.audio, ...p.titles]
export const projectDuration = (p: Project) => allItems(p).reduce((t, c) => Math.max(t, end(c)), 0)
export const trackOf = (p: Project, id: string) =>
  (['clips', 'overlays', 'audio', 'titles'] as Track[]).find((k) => p[k]?.some((i) => i.id === id))
export const byId = (p: Project, id: string | null) => allItems(p).find((i) => i.id === id)
export const active = (c: Item, time: number) => time + 1e-7 >= c.start && time + 1e-7 < end(c)
export const fade = (c: Item, t: number) =>
  clamp(c.fadeIn ? (t - c.start) / c.fadeIn : 1, 0, 1) * clamp(c.fadeOut ? (end(c) - t) / c.fadeOut : 1, 0, 1)
export const snapFrame = (t: number, fps: number) => Math.round(t * fps) / fps
export const timecode = (time: number, fps: number = 30) => {
  const seconds = Math.floor(Math.max(0, time) + 1e-7)
  const frames = Math.floor((time - seconds) * fps + 1e-5)
  return [Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60, seconds % 60, Math.max(0, frames)]
    .map((v) => String(v).padStart(2, '0'))
    .join(':')
}
export const clockTime = (time: number) =>
  [Math.floor(time / 60), Math.floor(time % 60)].map((v) => String(v).padStart(2, '0')).join(':')
export const newProject = (
  name = 'Untitled project',
  width = 1920,
  height = 1080,
  fps = 30
): Omit<Project, 'id' | 'version'> => ({ name, width, height, fps, clips: [], audio: [], titles: [] })
export const makeClip = (m: Media, start: number): Clip => ({
  id: uid(),
  mediaId: m.id,
  start,
  in: 0,
  out: m.duration ?? 5,
  volume: 1,
  fadeIn: 0,
  fadeOut: 0
})
export const makeTitle = (start: number, style: Partial<Title> = {}): Title => ({
  id: uid(),
  start,
  end: start + 4,
  text: 'Your title',
  x: 0.5,
  y: 0.5,
  size: 0.1,
  color: '#ffffff',
  bold: true,
  shadow: true,
  ...style
})
export function timing(item: Item, start: number): Item {
  return isTitle(item) ? { ...item, start, end: start + duration(item) } : { ...item, start }
}
export function changeItem(project: Project, id: string, patch: Partial<Item>) {
  const track = trackOf(project, id)
  if (!track) return project
  return { ...project, [track]: project[track]!.map((i) => (i.id === id ? { ...i, ...patch } : i)) }
}
export function fitFades<T extends Item>(clip: T): T {
  const max = duration(clip)
  return { ...clip, fadeIn: clamp(clip.fadeIn ?? 0, 0, max), fadeOut: clamp(clip.fadeOut ?? 0, 0, max) }
}
export function sorted(clips: Clip[]) {
  return [...clips].sort((a, b) => a.start - b.start)
}
// Insert a whole shot, moving the following shots only as far as necessary.
export function insertShot(clips: Clip[], shot: Clip) {
  let cursor = end(shot)
  const result = sorted(clips).map((c) => {
    if (end(c) <= shot.start + 1e-7 || c.start >= cursor - 1e-7) return c
    const next = { ...c, start: cursor }
    cursor = end(next)
    return next
  })
  return sorted([...result, shot])
}
export function patchItem(p: Project, id: string, patch: Partial<Item>) {
  const track = trackOf(p, id)
  if (!track) return p
  const original = byId(p, id)!
  const item = fitFades({ ...original, ...patch } as Item)
  if (track === 'clips' && (duration(item) !== duration(original) || item.start !== original.start)) {
    const diff = end(item) - end(original)
    const clips = p.clips
      .filter((c) => c.id !== id)
      .map((c) => (c.start >= end(original) - 1e-6 ? { ...c, start: Math.max(0, c.start + diff) } : c))
    return { ...p, clips: insertShot(clips, item as Clip) }
  }
  return changeItem(p, id, item)
}
export function splitItem(p: Project, id: string, t: number, media: Media[]) {
  const i = byId(p, id),
    track = trackOf(p, id)
  if (!i || !track || Math.min(t - i.start, end(i) - t) < 0.999 / p.fps) return p
  const image = !isTitle(i) && media.find((m) => m.id === i.mediaId)?.type === 'image'
  const cut = isTitle(i) ? t : i.in + (t - i.start) * (i.speed ?? 1)
  const left = fitFades(isTitle(i) ? { ...i, end: t, fadeOut: 0 } : { ...i, out: cut, fadeOut: 0 })
  const right = fitFades({
    ...i,
    id: uid(),
    start: t,
    fadeIn: 0,
    ...(!isTitle(i) ? { transition: undefined } : {}),
    ...(isTitle(i) ? {} : image ? { in: 0, out: i.out - cut } : { in: cut })
  })
  return { ...p, [track]: p[track]!.flatMap<Item>((c) => (c.id === id ? [left, right] : [c])) }
}
