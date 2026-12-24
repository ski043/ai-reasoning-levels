import { trimCurve, type Span } from '../shared/audio'
import { slipWindow, type Roll } from '../shared/edits'
import { groupCopies, includeGroups, pruneGroups, selectionDetails } from '../shared/grouping'
import {
  activeAt,
  allItems,
  clamp,
  defaultNames,
  duration,
  endOf,
  findItem,
  groups,
  isTitle,
  lengthOf,
  rate,
  round,
  sourceTime,
  trackId,
  tracksOf,
  transformAt,
  uid,
  type Asset,
  type Clip,
  type Grade,
  type Group,
  type Item,
  type Project,
  type Title,
  type Track,
  type Transform,
  type Transition,
} from '../shared/model'
import { cutRanges, removeRanges } from '../shared/ranges'
import { gradeDefaults } from '../shared/scene'
import { sliceMotion, sliceEnvelope } from '../shared/slice'
import { api, upload } from './api'
import { addToBin } from './Bins'
import {
  clock,
  edit,
  notify,
  pause,
  problem,
  refreshMedia,
  seek,
  seekStart,
  select,
  set,
  state,
  transport,
  type Recipe,
  type Upload,
} from './store'

export const byStart = (a: Item, b: Item) => a.start - b.start
export function list(p: Project, g: Group): Item[] {
  if (g === 'overlays') p.overlays ??= []
  return p[g]!
}
function canEdit(p: Project, id: string) {
  const found = findItem(p, id)
  return !!found && !p.tracks?.some(t => t.id === found.track && t.locked)
}
export function locked(id: string) {
  return !canEdit(state().p, id)
}
export function newTrack(p: Project, group: Group, name?: string) {
  p.tracks ??= tracksOf(p)
  const n = p.tracks.filter(t => t.group === group).length
  const id = n ? uid() : group
  const track: Track = { id, group, name: name || defaultNames[group] + (n ? ' ' + (n + 1) : '') }
  if (group === 'overlays' || group === 'titles') p.tracks.unshift(track)
  else p.tracks.push(track)
  return track
}
export function changeTrack(id: string, values: Partial<Track>) {
  edit(
    'Change track',
    p => {
      p.tracks ??= tracksOf(p)
      const t = p.tracks.find(t => t.id === id)
      if (t) Object.assign(t, values)
    },
    values.name !== undefined
      ? 'trackname' + id
      : values.volume !== undefined
        ? 'trackvolume' + id
        : undefined,
  )
}
export function trackFor(
  p: Project,
  group: Group,
  start: number,
  end: number,
  preferred?: string,
  exclude?: string,
) {
  const tracks = tracksOf(p).filter(t => t.group === group && !t.locked)
  if (preferred) tracks.sort((a, b) => Number(b.id === preferred) - Number(a.id === preferred))
  const found = tracks.find(
    t =>
      !(p[group] || []).some(
        i =>
          i.id !== exclude &&
          trackId(i, group) === t.id &&
          endOf(i) > start + 0.000001 &&
          i.start < end - 0.000001,
      ),
  )
  if (found) return found.id
  p.tracks = tracksOf(p)
  return newTrack(p, group).id
}
export function removeTrack(id: string) {
  edit('Remove track', p => {
    const t = tracksOf(p).find(t => t.id === id)
    if (!t || t.locked || t.group === 'clips') return
    p.tracks = tracksOf(p).filter(t => t.id !== id)
    const items = list(p, t.group)
    for (let j = items.length - 1; j >= 0; j--) if (trackId(items[j], t.group) === id) items.splice(j, 1)
  })
}
function shift(i: Item, delta: number) {
  if (isTitle(i)) i.end += delta
  i.start += delta
}
export function moveStart(i: Item, to: number) {
  shift(i, Math.max(0, to) - i.start)
}
function shiftAfter(p: Project, time: number, delta: number, others: boolean, except?: string) {
  for (const g of groups) {
    if (!others && g !== 'clips') continue
    for (const i of p[g] ?? []) {
      if (i.id === except || i.start < time - 1e-6) continue
      if (g !== 'clips' && p.tracks?.some(t => t.id === trackId(i, g) && t.locked)) continue
      moveStart(i, i.start + delta)
    }
  }
  if (others)
    for (const m of p.markers ?? []) if (m.time >= time - 1e-6) m.time = Math.max(0, m.time + delta)
}
export function mainEnd(p: Project) {
  return p.clips.reduce((sum, c) => Math.max(sum, endOf(c)), 0)
}
export function lastEnd(items: Item[]) {
  return items.reduce((sum, c) => Math.max(sum, endOf(c)), 0)
}
// Non-overlap is maintained while dragging as well as on commit. Dropping over
// an occupied position inserts at the closest cut and shifts later clips.
function insertMain(p: Project, c: Clip, at: number, ripple: boolean) {
  const sorted = p.clips.sort(byStart)
  const hit = sorted.find(i => i.start < at + lengthOf(c) - 1e-6 && endOf(i) > at + 1e-6)
  if (hit) {
    if (at >= hit.start && at > hit.start + lengthOf(hit) / 2) at = endOf(hit)
    else if (at > hit.start) at = hit.start
  }
  const next = sorted.find(i => i.start >= at - 1e-6)
  if (next && endOf({ ...c, start: at }) > next.start + 1e-6)
    shiftAfter(p, next.start, at + lengthOf(c) - next.start, ripple)
  c.start = Math.max(0, at)
  delete c.track
  sorted.push(c)
  sorted.sort(byStart)
}
export type Place = { group?: Group; track?: string; at?: number; sourceIn?: number; sourceOut?: number }
export function addAsset(m: Asset, opts: Place = {}, jump = true) {
  pause()
  const group = m.type === 'audio' ? 'audio' : (opts.group ?? 'clips')
  if (group === 'audio' && !m.hasAudio) {
    notify('This file has no audio track.')
    return
  }
  if (group === 'titles') return
  const p = state().p
  if (p.tracks?.some(t => t.locked && (t.id === opts.track || (group === 'clips' && t.group === 'clips'))))
    return notify('Unlock this track to edit it.')
  const at = opts.at ?? (group === 'clips' ? mainEnd(p) : clock().time)
  const item: Clip = {
    id: uid(),
    mediaId: m.id,
    start: Math.max(0, at),
    in: opts.sourceIn ?? 0,
    out: opts.sourceOut ?? m.duration ?? 5,
    volume: 1,
    fadeIn: 0,
    fadeOut: 0,
    ...(group === 'overlays' ? { scale: 0.48, x: 0.68, y: 0.34 } : {}),
  }
  edit('Add ' + m.name, draft => {
    if (group === 'clips') insertMain(draft, item, at, state().ripple)
    else {
      item.track = trackFor(draft, group, at, at + lengthOf(item), opts.track)
      list(draft, group).push(item)
    }
    if ((m.sound || m.starter) && !draft.library?.includes(m.id)) (draft.library ??= []).push(m.id)
  })
  select(item.id)
  if (jump) seekStart(item.start)
  return item
}
export function canReplace(m: Asset, id = state().selection.at(-1)) {
  const hit = findItem(state().p, id)
  return (
    !!hit &&
    !isTitle(hit.item) &&
    !locked(hit.item.id) &&
    (hit.group === 'audio' ? m.hasAudio : m.type !== 'audio')
  )
}
export function replaceClip(
  m: Asset,
  id = state().selection.at(-1),
  from = 0,
  to = m.duration ?? Infinity,
) {
  if (!id || !canReplace(m, id)) return notify('Select an unlocked clip on a compatible track.')
  pause()
  let short = false
  edit('Replace source', p => {
    const hit = findItem(p, id)!
    const c = hit.item as Clip
    const old = endOf(c)
    const before = lengthOf(c)
    if (m.type === 'image') {
      c.in = 0
      c.out = before
      delete c.speed
    } else {
      c.in = from
      c.out = Math.min(to, from + before * rate(c))
    }
    delete c.freeze
    c.mediaId = m.id
    if (lengthOf(c) < before - 1e-6) {
      short = true
      trimKeys(c, 0, lengthOf(c))
      c.fadeIn = Math.min(c.fadeIn, lengthOf(c))
      c.fadeOut = Math.min(c.fadeOut, lengthOf(c))
      if (hit.group === 'clips' && state().ripple) shiftAfter(p, old, endOf(c) - old, true, c.id)
    }
  })
  const c = findItem(state().p, id)!.item
  select(id)
  if (!activeAt(c, clock().time)) seekStart(c.start)
  notify(
    short ? 'Replaced clip and shortened it to fit the new source.' : 'Replaced clip and kept its timing.',
  )
}
export function addTitle(values: Partial<Title> = {}, at = clock().time, track?: string) {
  pause()
  const caption = !!values.caption
  const t: Title = {
    id: uid(),
    text: caption ? 'New caption' : 'Your text',
    start: at,
    end: at + (caption ? 2.5 : 4),
    x: 0.5,
    y: caption ? 0.84 : 0.5,
    size: caption ? 0.045 : 0.092,
    color: '#ffffff',
    font: 'inter',
    bold: true,
    shadow: 0.36,
    ...(caption ? { background: '#121214', bgOpacity: 0.76 } : {}),
    ...values,
  }
  edit(t.shape ? 'Add graphic' : caption ? 'Add caption' : 'Add title', p => {
    t.track = trackFor(p, 'titles', t.start, t.end, track)
    p.titles.push(t)
  })
  select(t.id)
  seek(
    at + (t.fadeIn || (t.animation && t.animation !== 'none') ? Math.min(0.7, lengthOf(t) / 2) : 0),
    false,
  )
  return t
}
export function patch(id: string, values: Partial<Clip & Title>, label = 'Edit clip', group = true) {
  if (locked(id)) return
  edit(
    label,
    p => {
      const target = findItem(p, id)
      if (target) {
        if ('fadeIn' in values) delete target.item.fadeInRange
        if ('fadeOut' in values) delete target.item.fadeOutRange
        if (isTitle(target.item) && ('animation' in values || 'animationDuration' in values))
          delete target.item.animationWindow
        Object.assign(target.item, values)
      }
    },
    group ? id + Object.keys(values).join('-') : undefined,
  )
}
export function setTransform(p: Project, id: string, values: Partial<Transform>, t: number) {
  const item = findItem(p, id)?.item
  if (!item) return
  if (!item.motion?.length) {
    Object.assign(item, values)
    return
  }
  const at = clamp(t - item.start, 0, lengthOf(item))
  const key = item.motion.find(k => Math.abs(k.at - at) < 0.5 / p.fps)
  if (key) Object.assign(key, values)
  else {
    item.motion.push({ ...transformAt(item, at), ...values, at })
    item.motion.sort((a, b) => a.at - b.at)
  }
}
export function changeTransform(id: string, values: Partial<Transform>) {
  if (locked(id)) return
  edit(
    'Transform',
    p => setTransform(p, id, values, clock().time),
    id + 'transform' + Object.keys(values).join('-'),
  )
}
export function keyframe(id: string) {
  if (locked(id)) return
  edit('Toggle keyframe', p => {
    const item = findItem(p, id)?.item
    if (!item) return
    const at = clamp(clock().time - item.start, 0, lengthOf(item))
    const keys = (item.motion ??= [])
    const current = keys.findIndex(k => Math.abs(k.at - at) < 0.5 / p.fps)
    if (current >= 0) keys.splice(current, 1)
    else {
      keys.push({ ...transformAt(item, at), at })
      keys.sort((a, b) => a.at - b.at)
    }
  })
}
export function applyLook(id: string, name: string, grade: Grade) {
  const v = findItem(state().p, id)
  if (!v || v.group === 'audio' || v.group === 'titles') {
    notify('Choose a video or image first.')
    return
  }
  if (locked(id)) return
  patch(id, { ...gradeDefaults, ...grade, look: name }, 'Apply ' + name, false)
  select(id, true)
  if (!activeAt(v.item, clock().time)) seek(v.item.start + lengthOf(v.item) / 2)
  set({ inspector: 'Adjust' })
}
export function cutAvailable(p: Project, id: string) {
  const sorted = [...p.clips].sort(byStart),
    j = sorted.findIndex(c => c.id === id)
  return j > 0 && Math.abs(endOf(sorted[j - 1]) - sorted[j].start) < 1e-5
}
export function applyTransition(id: string, effect?: Transition, jump = true) {
  const p = state().p
  if (effect && !cutAvailable(p, id)) {
    notify('Choose a cut between two adjacent video clips.')
    return
  }
  if (locked(id)) return
  patch(id, { transition: effect }, effect ? 'Apply transition' : 'Remove transition', false)
  select(id, true)
  const c = findItem(p, id)?.item
  if (jump && c) seekStart(c.start)
  set({ inspector: 'Video' })
}
export function transitionTarget() {
  const { selection, p } = state()
  const sorted = [...p.clips].sort(byStart)
  const j = sorted.findIndex(c => selection.includes(c.id))
  if (j > 0 && cutAvailable(p, sorted[j].id)) return sorted[j].id
  if (j >= 0 && sorted[j + 1] && cutAvailable(p, sorted[j + 1].id)) return sorted[j + 1].id
  return sorted
    .filter(c => cutAvailable(p, c.id))
    .sort((a, b) => Math.abs(a.start - clock().time) - Math.abs(b.start - clock().time))[0]?.id
}
export function groupSelection(ungroup = false) {
  const { p, selection } = state()
  const info = selectionDetails(p, selection)
  if (info.blocked) return notify('Unlock all tracks in the group first.')
  if (ungroup && !info.canUngroup) return notify('Select grouped clips to ungroup them.')
  if (!ungroup && !info.canGroup) return notify('Select two or more items to group them.')
  const ids = includeGroups(p, selection)
  const targets = new Set(ids)
  const id = uid()
  edit(ungroup ? 'Ungroup' : 'Group', draft => {
    for (const item of allItems(draft))
      if (targets.has(item.id)) {
        if (ungroup) delete item.groupId
        else item.groupId = id
      }
  })
  select(ids)
}
export function remove(ids = state().selection, ripple = state().ripple) {
  const info = selectionDetails(state().p, ids)
  if (info.links.size && info.blocked) return notify('Unlock the grouped tracks first.')
  const editable = ids.filter(id => !info.locked.has(id))
  if (!editable.length) {
    if (ids.length) notify('Unlock the track first.')
    return
  }
  edit(ripple ? 'Ripple delete' : 'Delete', p => {
    const removed = p.clips
      .filter(i => editable.includes(i.id))
      .sort(byStart)
      .reverse()
    for (const group of groups) {
      const values = p[group]
      if (!values) continue
      for (let i = values.length - 1; i >= 0; i--) if (editable.includes(values[i].id)) values.splice(i, 1)
    }
    pruneGroups(p, info.links)
    if (ripple) for (const c of removed) shiftAfter(p, endOf(c), -lengthOf(c), true)
  })
  select([])
}
export function closeGaps() {
  if (state().p.tracks?.some(t => t.group === 'clips' && t.locked)) return
  edit('Close video gaps', p => {
    let end = 0
    for (const c of p.clips.sort(byStart)) {
      c.start = end
      end = endOf(c)
    }
  })
}
export function cutTimeline(ripple: boolean, passages?: Span[]) {
  const { p, assets } = state()
  const range = clock().range
  const spans = passages ?? (range ? [{ start: range[0], end: range[1] }] : [])
  const cuts = cutRanges(spans, p.fps, duration(p))
  if (!cuts.length) {
    notify('Mark the section first with I and O.')
    return false
  }
  pause()
  try {
    const changes = removeRanges(p, assets, cuts, ripple)
    if (!Object.keys(changes).length) {
      notify('No unlocked material in this edit.')
      return false
    }
    edit(passages ? 'Cut by transcript' : ripple ? 'Extract range' : 'Lift range', draft => {
      Object.assign(draft, changes)
    })
    select([])
    transport({ range: undefined, loop: false })
    seek(cuts[0].start, false)
    const seconds = round(
      cuts.reduce((n, c) => n + c.end - c.start, 0),
      3,
    )
    notify((ripple ? 'Removed ' : 'Lifted ') + seconds + ' s from unlocked tracks')
    return true
  } catch (e) {
    problem(e)
    return false
  }
}
function trimKeys(item: Item, left: number, right: number) {
  if (!isTitle(item) && item.levels?.length) item.levels = trimCurve(item.levels, left, right)
  if (item.motion?.length) item.motion = sliceMotion(item, left, right)
}
function isStill(c: Clip, asset?: Asset) {
  return c.freeze != null || asset?.type === 'image'
}
export function splitItem(p: Project, g: Group, item: Item, t: number) {
  const delta = t - item.start,
    len = lengthOf(item)
  if (delta < 1 / p.fps - 1e-6 || len - delta < 1 / p.fps - 1e-6) return
  const right = { ...item, id: uid(), start: t, ...sliceEnvelope(item, delta, len) } as Item
  Object.assign(item, sliceEnvelope(item, 0, delta))
  trimKeys(right, delta, len)
  trimKeys(item, 0, delta)
  if (isTitle(item)) {
    item.end = t
  } else {
    delete (right as Clip).transition
    if (isStill(item, state().assets[item.mediaId])) {
      item.out = delta * rate(item)
      ;(right as Clip).out = (len - delta) * rate(item)
    } else {
      item.out = item.in + delta * rate(item)
      ;(right as Clip).in = item.out
    }
  }
  list(p, g).push(right)
  list(p, g).sort(byStart)
  return right
}
export function split(t = clock().time, ids = state().selection, all = false) {
  pause()
  const { p } = state()
  const candidates = allItems(p).filter(i => activeAt(i, t) && canEdit(p, i.id))
  const selected = new Set(ids)
  let targets = candidates.filter(i => all || selected.has(i.id))
  if (!targets.length && !all) targets = candidates.slice(0, 1)
  const next: string[] = []
  const { links, blocked } = selectionDetails(
    p,
    targets.map(t => t.id),
  )
  if (links.size && blocked) return notify('Unlock the grouped tracks first.')
  const splitGroups = new Set<string>()
  for (const link of links)
    if (all || allItems(p).every(i => i.groupId !== link || selected.has(i.id))) splitGroups.add(link)
  edit('Split', draft => {
    const changes = new Map<string, string>()
    for (const i of targets) {
      const hit = findItem(draft, i.id)
      if (!hit) continue
      const right = splitItem(draft, hit.group, hit.item, t)
      if (!right) continue
      if (i.groupId && splitGroups.has(i.groupId)) changes.set(i.groupId, uid())
      else delete right.groupId
      next.push(right.id)
    }
    if (changes.size) {
      for (const item of allItems(draft)) {
        const link = item.groupId && changes.get(item.groupId)
        if (link && item.start >= t - 1e-7) item.groupId = link
      }
      pruneGroups(draft, new Set([...changes.keys(), ...changes.values()]))
    }
  })
  if (next.length) select(includeGroups(state().p, next))
  else notify('Place the playhead inside a clip to split it.')
}
export function detach(id: string) {
  const hit = findItem(state().p, id)
  if (!hit || locked(id) || isTitle(hit.item) || hit.group === 'audio') return
  const c = hit.item
  if (!state().assets[c.mediaId]?.hasAudio || c.freeze != null) {
    notify('This clip has no sound.')
    return
  }
  const audio: Clip = {
    id: uid(),
    mediaId: c.mediaId,
    in: c.in,
    out: c.out,
    start: c.start,
    volume: c.volume,
    fadeIn: c.fadeIn,
    fadeOut: c.fadeOut,
    fadeInRange: c.fadeInRange,
    fadeOutRange: c.fadeOutRange,
    speed: c.speed,
    pan: c.pan,
    trimDb: c.trimDb,
    equalizer: c.equalizer,
    levels: c.levels,
  }
  edit('Detach audio', p => {
    audio.track = trackFor(p, 'audio', c.start, endOf(c))
    p.audio.push(audio)
    ;(findItem(p, id)!.item as Clip).muted = true
  })
  select(audio.id)
}
export function freezeFrame(id: string) {
  const hit = findItem(state().p, id)
  if (!hit || locked(id) || isTitle(hit.item) || hit.group !== 'clips') return
  const c = hit.item,
    t = clock().time
  if (!activeAt(c, t)) return notify('Place the playhead on the frame to hold.')
  if (isStill(c, state().assets[c.mediaId])) return
  const still: Clip = {
    ...c,
    id: uid(),
    freeze: sourceTime(c, t),
    in: 0,
    out: 2,
    speed: 1,
    fadeIn: 0,
    fadeOut: 0,
    transition: undefined,
    muted: true,
    motion: undefined,
    ...transformAt(c, t - c.start),
  }
  pause()
  edit('Hold frame', p => {
    const src = findItem(p, id)!.item
    const right = splitItem(p, 'clips', src, t)
    insertMain(p, still, right ? t : t - src.start < 1 / p.fps ? src.start : endOf(src), true)
  })
  select(still.id)
  seekStart(still.start)
}
export function changeSpeed(id: string, speed: number) {
  if (locked(id)) return
  edit(
    'Change speed',
    p => {
      const hit = findItem(p, id)
      if (!hit || isTitle(hit.item)) return
      const c = hit.item,
        old = endOf(c),
        before = rate(c)
      c.speed = clamp(speed, 0.25, 4)
      if (c.motion) for (const k of c.motion) k.at *= before / c.speed
      if (c.levels) for (const k of c.levels) k.at *= before / c.speed
      if (hit.group === 'clips') shiftAfter(p, old, endOf(c) - old, state().ripple, id)
      c.fadeIn = Math.min(c.fadeIn, lengthOf(c))
      c.fadeOut = Math.min(c.fadeOut, lengthOf(c))
    },
    'rate' + id,
  )
}
export function copy(ids = state().selection) {
  const clipBoard = ids
    .map(id => findItem(state().p, id))
    .filter(x => !!x)
    .map(({ item, group }) => ({ item, group }))
  if (clipBoard.length) set({ clipBoard })
}
// Paste appearance only. The destination retains its media, text and timing.
export function pasteStyle() {
  const { clipBoard, selection } = state()
  const src: Item | undefined = clipBoard.at(-1)?.item
  if (!src || !selection.length) return notify('Copy a clip first, then select one or more destinations.')
  let count = 0
  const visual = [
    'fit',
    'crop',
    'flipX',
    'flipY',
    'mix',
    'radius',
    'look',
    'chroma',
    'backdrop',
    'mask',
    ...Object.keys(gradeDefaults),
  ]
  const text = [
    'font',
    'size',
    'bold',
    'italic',
    'tracking',
    'lineHeight',
    'align',
    'stroke',
    'strokeColor',
    'shadow',
    'background',
    'bgOpacity',
    'padding',
    'color',
    'animation',
    'animationDuration',
    'radius',
  ]
  edit('Paste attributes', p => {
    for (const id of selection) {
      const hit = findItem(p, id)
      if (!hit || !canEdit(p, id)) continue
      const dst = hit.item
      const assign = (keys: string[]) =>
        Object.assign(dst, Object.fromEntries(keys.map(key => [key, Reflect.get(src, key)])))
      if (isTitle(src)) {
        if (!isTitle(dst) || !!src.shape !== !!dst.shape) continue
        assign(text)
        delete dst.animationWindow
      } else {
        if (isTitle(dst)) continue
        const fromAudio = clipBoard.at(-1)!.group === 'audio'
        if (fromAudio || hit.group === 'audio') {
          if (!state().assets[src.mediaId]?.hasAudio || !state().assets[dst.mediaId]?.hasAudio) continue
          assign(['volume', 'trimDb', 'pan', 'muted', 'equalizer'])
          if (src.levels)
            dst.levels = src.levels.map(k => ({ ...k, at: (k.at / lengthOf(src)) * lengthOf(dst) }))
        } else assign(visual)
      }
      dst.fadeInRange = src.fadeInRange
      dst.fadeOutRange = src.fadeOutRange
      dst.fadeIn = Math.min(lengthOf(dst), src.fadeIn || 0)
      dst.fadeOut = Math.min(lengthOf(dst), src.fadeOut || 0)
      if (hit.group !== 'audio') {
        assign(['x', 'y', 'scale', 'rotation', 'opacity', 'easing'])
        dst.motion = src.motion?.map(k => ({ ...k, at: (k.at / lengthOf(src)) * lengthOf(dst) }))
      }
      count++
    }
  })
  notify(
    count
      ? 'Applied attributes to ' + count + ' item' + (count > 1 ? 's' : '')
      : 'Choose a compatible clip to receive these attributes.',
  )
}
export function paste(at = clock().time, duplicate = false) {
  const { clipBoard } = state()
  if (!clipBoard.length) return
  const before = state().p
  if (
    clipBoard.some(e => e.group === 'clips') &&
    tracksOf(before).some(t => t.group === 'clips' && t.locked)
  )
    return notify('Unlock the video track before pasting.')
  if (clipBoard.some(({ item }) => !isTitle(item) && !state().assets[item.mediaId]))
    return notify('A copied source is no longer in the library.', true)
  const entries = clipBoard
    .map(({ item, group }) => ({ item: { ...item, id: uid() } as Item, group }))
    .sort((a, b) => byStart(a.item, b.item))
  const copies = entries.map(e => e.item)
  groupCopies(copies)
  const from = copies[0].start
  const main = entries.filter(e => e.group === 'clips').map(e => e.item as Clip)
  // Reserve the span of a multi-clip insert once. Snapping each shot separately
  // would change gaps between cuts and desynchronize the other grouped tracks.
  let anchor = Math.max(0, at)
  edit(duplicate ? 'Duplicate' : 'Paste', p => {
    if (main.length) {
      const offset = main[0].start - from
      const requested = anchor + offset
      const hit = p.clips.find(i => i.start < requested - 1e-6 && endOf(i) > requested + 1e-6)
      if (hit)
        anchor =
          (requested > hit.start + lengthOf(hit) / 2 || hit.start < offset ? endOf(hit) : hit.start) -
          offset
      const end = anchor + lastEnd(main) - from
      const next = p.clips.sort(byStart).find(i => i.start >= anchor + offset - 1e-6)
      if (next && next.start < end - 1e-6) shiftAfter(p, next.start, end - next.start, state().ripple)
    }
    for (const { item, group } of entries) {
      const start = anchor + item.start - from
      moveStart(item, start)
      if (group === 'clips') delete item.track
      else item.track = trackFor(p, group, start, endOf(item), item.track)
      list(p, group).push(item)
    }
    if (main.length) p.clips.sort(byStart)
  })
  select(copies.map(item => item.id))
  seek(anchor, false)
}
export function duplicate() {
  if (!state().selection.length) return
  copy()
  paste(lastEnd(state().clipBoard.map(x => x.item)), true)
}
export function trimRecipe(
  id: string,
  side: 'left' | 'right',
  to: number,
  ripple = state().ripple,
): Recipe {
  return p => {
    const hit = findItem(p, id)
    if (!hit || !canEdit(p, id)) return
    const i = hit.item,
      old = endOf(i),
      len = lengthOf(i)
    const a = isTitle(i) ? undefined : state().assets[i.mediaId]
    const still = isTitle(i) || isStill(i, a)
    const minLength = Math.min(len, 1 / p.fps)
    const rippleStart = hit.group === 'clips' && ripple && side === 'left'
    let min = still ? 0 : Math.max(0, i.start - (i as Clip).in / rate(i))
    let max = still ? 604800 : old + Math.max(0, a!.duration! - (i as Clip).out) / rate(i)
    if (hit.group === 'clips')
      for (const c of p.clips) {
        if (!rippleStart && c.start < i.start) min = Math.max(min, endOf(c))
        if (c.start > i.start && !ripple) max = Math.min(max, c.start)
      }
    if (side === 'left') {
      const start = clamp(to, min, old - minLength),
        delta = start - i.start
      if (Math.abs(delta) < 1e-8) return
      trimKeys(i, delta, len)
      if (!isTitle(i)) {
        if (still) i.out = (old - start) * rate(i)
        else i.in = Math.max(0, i.in + delta * rate(i))
      }
      if (rippleStart) shiftAfter(p, old, -delta, true, id)
      else i.start = start
    } else {
      const end = clamp(to, i.start + minLength, max)
      if (Math.abs(end - old) < 1e-8) return
      trimKeys(i, 0, end - i.start)
      if (isTitle(i)) i.end = end
      else i.out = i.in + (end - i.start) * rate(i)
      if (hit.group === 'clips' && ripple) shiftAfter(p, old, end - old, true, id)
    }
    if (i.fadeIn) i.fadeIn = Math.min(i.fadeIn, lengthOf(i))
    if (i.fadeOut) i.fadeOut = Math.min(i.fadeOut, lengthOf(i))
  }
}
export function rollRecipe(pair: Roll, time: number): Recipe {
  return p => {
    if (!canEdit(p, pair.left) || !canEdit(p, pair.right)) return
    const cut = clamp(time, pair.min, pair.max)
    if (Math.abs(cut - pair.cut) < 1e-7) return
    // Shorten the outgoing/incoming shot first so the ordinary trim limits
    // still prevent overlaps during the second operation.
    const left = trimRecipe(pair.left, 'right', cut, false)
    const right = trimRecipe(pair.right, 'left', cut, false)
    if (cut < pair.cut) {
      left(p)
      right(p)
    } else {
      right(p)
      left(p)
    }
  }
}
export function slipRecipe(id: string, delta: number): Recipe {
  return p => {
    const c = findItem(p, id)?.item
    if (!c || isTitle(c) || !canEdit(p, id)) return
    const m = state().assets[c.mediaId]
    if (!m?.duration || c.freeze != null) return
    Object.assign(c, slipWindow(c, m.duration, delta, m.fps || p.fps))
  }
}
export function moveRecipe(
  ids: string[],
  primary: string,
  start: number,
  target?: Track,
  magnetic = state().ripple,
): Recipe {
  return p => {
    const hit = findItem(p, primary)
    if (!hit || !canEdit(p, primary)) return
    const i = hit.item
    const delta = start - i.start
    if (ids.length > 1) {
      if (ids.some(id => !canEdit(p, id))) return
      const editable = ids.map(id => findItem(p, id)).filter(x => x && canEdit(p, x.item.id))
      let earliest = -Infinity,
        latest = Infinity
      for (const x of editable) {
        if (!x) continue
        earliest = Math.max(earliest, -x.item.start)
        if (x.group === 'clips')
          for (const c of p.clips)
            if (!ids.includes(c.id)) {
              if (c.start < x.item.start) earliest = Math.max(earliest, endOf(c) - x.item.start)
              else latest = Math.min(latest, c.start - endOf(x.item))
            }
      }
      for (const x of editable) if (x) shift(x.item, clamp(delta, earliest, latest))
      return
    }
    const g = hit.group
    const validTarget =
      target &&
      !target.locked &&
      (target.group === g ||
        (['clips', 'overlays'].includes(target.group) && ['clips', 'overlays'].includes(g)))
    const dest = validTarget ? target!.group : g
    if (g === 'clips' && dest === 'clips') {
      const sorted = p.clips.sort(byStart)
      const n = sorted.findIndex(j => j.id === primary)
      const cl = sorted[n]
      const end = start + lengthOf(cl)
      const intersects = sorted.some(
        j => j.id !== primary && endOf(j) > start + 1e-5 && j.start < end - 1e-5,
      )
      if (!intersects && !magnetic) {
        cl.start = Math.max(0, start)
        sorted.sort(byStart)
        return
      }
      // Use the leading edge in the direction of travel. A long clip can then
      // move before a short first clip without crossing time zero.
      let pos = n
      if (start < cl.start) {
        while (pos > 0 && start <= sorted[pos - 1].start + lengthOf(sorted[pos - 1]) / 2) pos--
      } else {
        while (pos + 1 < sorted.length && end >= sorted[pos + 1].start + lengthOf(sorted[pos + 1]) / 2)
          pos++
      }
      if (pos === n) return
      const first = Math.min(pos, n),
        last = Math.max(pos, n),
        base = sorted[first].start
      const spaces = sorted.slice(first, last).map((c, k) => sorted[first + k + 1].start - endOf(c))
      sorted.splice(n, 1)
      sorted.splice(pos, 0, cl)
      let at = base
      for (let j = first; j <= last; j++) {
        sorted[j].start = at
        at = endOf(sorted[j]) + (spaces[j - first] || 0)
      }
      return
    }
    if (g !== dest) {
      const arr = list(p, g)
      arr.splice(
        arr.findIndex(x => x.id === primary),
        1,
      )
      if (dest === 'clips') {
        insertMain(p, i as Clip, Math.max(0, start), magnetic)
        return
      }
      list(p, dest).push(i)
    }
    moveStart(i, start)
    if (validTarget) i.track = target!.id
  }
}
export function setStart(id: string, to: number) {
  edit('Move clip', moveRecipe([id], id, Math.max(0, to), undefined, false))
}
export function nudge(delta: number) {
  const { selection, p } = state()
  if (!selection.length) return
  const id = selection[0],
    m = findItem(p, id)
  if (m)
    edit('Nudge', moveRecipe(selection, id, m.item.start + delta / p.fps, undefined, false), 'nudge' + id)
}
export function marker(time = clock().time, open = false) {
  const id = uid()
  edit('Add marker', p => {
    ;(p.markers ??= []).push({ id, time, name: 'Marker ' + (p.markers!.length + 1), color: '#ffb74b' })
  })
  if (open) set({ dialog: 'marker', marker: id })
}
export async function addSound(key: string, at?: number) {
  try {
    const m = await api.sound(key)
    set(s => ({ assets: { ...s.assets, [m.id]: m } }))
    addAsset(m, { at: at ?? clock().time })
  } catch (e) {
    problem(e)
  }
}
export async function importFiles(input: File[] | FileList, place?: Place) {
  const files = Array.from(input)
  if (!files.length) return
  const originalProject = state().p.id,
    bin = state().bin
  const autoAdd = !!place || !allItems(state().p).length
  set({ panel: 'Media' })
  const uploads: Upload[] = files.map(file => ({
    id: uid(),
    name: file.name,
    progress: 0,
    abort: new AbortController(),
  }))
  set(s => ({ uploads: [...s.uploads, ...uploads] }))
  const results: (Asset | undefined)[] = []
  let next = 0
  const worker = async () => {
    while (next < files.length) {
      const n = next++,
        file = files[n],
        task = uploads[n]
      try {
        const m = await upload(
          file,
          progress => {
            set(s => ({ uploads: s.uploads.map(v => (v.id === task.id ? { ...v, progress } : v)) }))
          },
          task.abort.signal,
        )
        const asset = await api.media(m.id)
        results[n] = asset
        set(s => ({ assets: { ...s.assets, [asset.id]: asset } }))
      } catch (e) {
        if (!task.abort.signal.aborted) problem(Error(file.name + ' · ' + (e as Error).message))
      } finally {
        set(s => ({ uploads: s.uploads.filter(v => v.id !== task.id) }))
      }
    }
  }
  await Promise.all(Array.from({ length: Math.min(files.length, 3) }, worker))
  const added = results.filter((m): m is Asset => !!m)
  if (!added.length || state().p.id !== originalProject) return
  if (bin)
    addToBin(
      bin,
      added.map(m => m.id),
    )
  if (autoAdd) {
    let position = place?.at ?? 0,
      audio = position
    const ids: string[] = []
    for (const m of added) {
      const isAudio = m.type === 'audio' || place?.group === 'audio'
      const c = addAsset(
        m,
        {
          ...place,
          group: place?.group === 'titles' ? undefined : place?.group,
          at: isAudio ? audio : position,
        },
        false,
      )
      if (!c) continue
      ids.push(c.id)
      if (isAudio) audio = endOf(c)
      else position = endOf(c)
    }
    if (ids.length) {
      select(ids[0])
      seekStart(findItem(state().p, ids[0])!.item.start)
    }
  } else notify(added.length === 1 ? 'Imported ' + added[0].name : 'Imported ' + added.length + ' files')
  set({ librarySelection: added.map(m => m.id) })
  void refreshMedia().catch(() => {})
  return added
}

export function removePauses(id: string, spans: Span[]) {
  const hit = findItem(state().p, id)
  if (!hit || isTitle(hit.item) || !spans.length || locked(id)) return
  const src = hit.item
  const speed = rate(src)
  let at = src.start
  const segments = spans.map(({ start, end }, j) => {
    const segment: Clip = {
      ...src,
      id: j ? uid() : src.id,
      start: at,
      in: start,
      out: end,
      fadeIn: j ? 0 : src.fadeIn,
      fadeOut: j === spans.length - 1 ? src.fadeOut : 0,
      transition: j ? undefined : src.transition,
    }
    trimKeys(segment, (start - src.in) / speed, (end - src.in) / speed)
    at = endOf(segment)
    return segment
  })
  edit('Remove silence', p => {
    const clips = list(p, hit.group)
    const old = endOf(src),
      delta = at - old
    clips.splice(
      clips.findIndex(i => i.id === src.id),
      1,
      ...segments,
    )
    if (hit.group === 'clips') shiftAfter(p, old, delta, state().ripple, id)
    else
      for (const c of clips)
        if (trackId(c, hit.group) === hit.track && c.start >= old - 0.000001) moveStart(c, c.start + delta)
    clips.sort(byStart)
  })
  select(segments[0].id)
  seekStart(src.start)
  notify('Removed ' + round(endOf(src) - at, 2) + 's of silence')
}

// Split once for the whole list so a long recording takes one undo step and
// does not require repeated sorting or re-indexing of the entire timeline.
export function splitScenes(id: string, points: number[]) {
  if (!points.length || locked(id)) return
  const ids: string[] = []
  edit('Split scenes', p => {
    const hit = findItem(p, id)
    if (!hit || isTitle(hit.item) || hit.group === 'audio') return
    const c = hit.item
    const list = p[hit.group] as Clip[]
    const boundaries = [c.start, ...points, endOf(c)]
    const shots: Clip[] = []
    for (let n = 0; n < boundaries.length - 1; n++) {
      const start = boundaries[n],
        stop = boundaries[n + 1]
      const part = { ...c, id: n === 0 ? id : uid() }
      trimKeys(part, start - c.start, stop - c.start)
      part.start = start
      part.in = c.in + (start - c.start) * rate(c)
      part.out = n === points.length ? c.out : c.in + (stop - c.start) * rate(c)
      if (n) delete part.transition
      Object.assign(part, sliceEnvelope(c, start - c.start, stop - c.start))
      ids.push(part.id)
      shots.push(part)
    }
    list.splice(
      list.findIndex(i => i.id === id),
      1,
      ...shots,
    )
  })
  if (ids.length) {
    select(ids[0])
    seek(points[0], false)
  }
}

// A screen take remains editable. Camera and narration come in on independent
// tracks, grouped with the screen in a single undoable transaction.
export function insertRecording(
  inputs: { kind: 'Screen' | 'Camera' | 'Microphone'; asset: Asset }[],
  at: number,
  overlay: boolean,
) {
  const screen = inputs.find(v => v.kind === 'Screen')
  const hasPicture = inputs.some(v => v.asset.type === 'video')
  if (!overlay && hasPicture && tracksOf(state().p).some(t => t.group === 'clips' && t.locked))
    throw Error('Unlock the video track or place the recording as an overlay.')
  const ids: string[] = [],
    groupId = inputs.length > 1 ? uid() : undefined
  const start = overlay ? at : mainEnd(state().p)
  const duration = screen?.asset.duration ?? inputs[0].asset.duration!
  edit('Add recording', p => {
    for (const { kind, asset } of inputs) {
      const audio = asset.type === 'audio'
      const pip = kind === 'Camera' && (overlay || !!screen)
      const group = audio ? 'audio' : pip || overlay ? 'overlays' : 'clips'
      const item: Clip = {
        id: uid(),
        mediaId: asset.id,
        start,
        in: 0,
        out: Math.min(duration, asset.duration!),
        volume: 1,
        fadeIn: 0,
        fadeOut: 0,
        groupId,
        ...(pip ? { scale: 0.305, x: 0.815, y: 0.79, radius: 0.055 } : {}),
      }
      if (group === 'clips') insertMain(p, item, start, false)
      else {
        item.track =
          pip && overlay && screen
            ? newTrack(p, 'overlays', 'Camera').id
            : trackFor(p, group, start, endOf(item))
        list(p, group).push(item)
      }
      ids.push(item.id)
    }
  })
  set({ panel: 'Media', librarySelection: inputs.map(v => v.asset.id) })
  select(ids)
  seekStart(start)
}
