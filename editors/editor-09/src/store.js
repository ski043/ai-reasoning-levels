import { useSyncExternalStore } from 'react'
import {
  active,
  blank,
  byTime,
  clamp,
  duration,
  end,
  flags,
  items,
  lanes,
  length,
  speed,
  track,
  sliceMotion,
} from '../shared/model.js'
export const id = () =>
  crypto.randomUUID?.() || Date.now().toString(36) + Math.random().toString(36).slice(2)
export async function api(url, method = 'GET', payload) {
  const res = await fetch('/api/' + url, {
    method,
    headers: payload ? { 'Content-Type': 'application/json' } : {},
    body: payload ? JSON.stringify(payload) : undefined,
  })
  if (res.status === 204) return
  const value = await res.json()
  if (!res.ok) throw Object.assign(new Error(value.error), { status: res.status })
  return value
}
export const S = {
  p: null,
  library: [],
  jobs: [],
  uploads: [],
  sel: null,
  saved: 'Saved',
  playing: false,
  loop: false,
  snap: true,
  ripple: false,
  tool: 'select',
  zoom: 0,
  tab: 'Media',
  modal: '',
  undo: [],
  redo: [],
  monitor: 1,
}
const listeners = new Set()
let rev = 0
export function emit(change = {}) {
  Object.assign(S, change)
  rev++
  for (const fn of listeners) fn()
}
const subscribe = (fn) => {
  listeners.add(fn)
  return () => listeners.delete(fn)
}
export function useStudio() {
  useSyncExternalStore(subscribe, () => rev)
  return S
}
let to
export function toast(message) {
  emit({ notice: message })
  clearTimeout(to)
  to = setTimeout(() => emit({ notice: null }), 3600)
}
export const media = (id) => S.library.find((m) => m.id === id)
export const source = (m, part = 'file') => '/api/media/' + m.id + '/' + part
export const laneOf = (c, p = S.p) => lanes.find((k) => p[k]?.some((i) => i.id === c?.id))
export const find = (key = S.sel, p = S.p) => items(p).find((c) => c.id === key)
export const locked = (c) => c && flags(S.p, laneOf(c), c).locked
export function select(sel, extra = {}) {
  emit({ sel, ...extra })
}
const clockListeners = new Set()
export function watch(fn) {
  clockListeners.add(fn)
  fn(time.now)
  return () => clockListeners.delete(fn)
}
export const time = { now: 0, anchor: 0, start: 0 }
function tick() {
  for (const fn of clockListeners) fn(time.now)
}
export function seek(value) {
  time.now = clamp(value, 0, duration(S.p))
  time.anchor = time.now
  time.start = performance.now()
  tick()
}
let playbackRequest
function playLoop(now) {
  if (!S.playing) return
  time.now = time.anchor + (now - time.start) / 1000
  if (time.now >= duration(S.p)) {
    if (S.loop) seek(0)
    else {
      pause()
      seek(duration(S.p))
      return
    }
  }
  tick()
  playbackRequest = requestAnimationFrame(playLoop)
}
export function pause() {
  if (S.playing) {
    cancelAnimationFrame(playbackRequest)
    emit({ playing: false })
    tick()
  }
}
export function toggle() {
  if (S.playing) return pause()
  if (!duration(S.p)) return toast('Add a clip or a title to start playback.')
  emit({ playing: true })
  seek(time.now >= duration(S.p) - 0.0001 ? 0 : time.now)
  playbackRequest = requestAnimationFrame(playLoop)
}
export function step(n) {
  pause()
  seek((Math.round(time.now * S.p.fps) + n) / S.p.fps)
}
export function jump(dir) {
  const points = [0, ...items(S.p).flatMap((c) => [c.start, end(c)]), duration(S.p)].sort(
    (a, b) => (a - b) * dir,
  )
  seek(points.find((n) => (n - time.now) * dir > 0.0001) ?? (dir > 0 ? duration(S.p) : 0))
}
export function tc(t, fps = S.p?.fps || 30) {
  const n = Math.round(t * fps),
    base = Math.round(fps)
  return [
    Math.floor(n / base / 3600),
    Math.floor(n / base / 60) % 60,
    Math.floor(n / base) % 60,
    n % base,
  ]
    .map((x) => String(x).padStart(2, '0'))
    .join(':')
}
export function stamp(t) {
  return [Math.floor(t / 60), Math.floor(t) % 60].map((v) => String(v).padStart(2, '0')).join(':')
}
const draftKey = (p) => 'rivet:draft:' + p.id
let savedVersion = 0,
  dirty = 0,
  timer,
  saving,
  group = '',
  lastEdit = 0
function remember() {
  try {
    localStorage.setItem(draftKey(S.p), JSON.stringify({ ...S.p, version: savedVersion }))
  } catch {}
}
function schedule() {
  dirty++
  remember()
  clearTimeout(timer)
  timer = setTimeout(() => flush().catch(() => {}), 260)
  S.saved = 'Saving'
}
export async function flush() {
  clearTimeout(timer)
  if (saving) await saving
  if (!dirty) return
  saving = (async () => {
    while (dirty) {
      const snapshot = { ...S.p, version: savedVersion },
        serial = dirty
      let saved
      try {
        saved = await api('projects/' + snapshot.id, 'PUT', snapshot)
      } catch (e) {
        if (e.status !== 409 && e.status !== 404) throw e
        saved = await api('projects', 'POST', { ...snapshot, name: snapshot.name + ' (recovered)' })
        localStorage.removeItem(draftKey(snapshot))
        setAddress(saved.id)
        toast('Another session changed this project. Your edits are saved in a separate copy.')
      }
      savedVersion = saved.version
      S.p = { ...S.p, id: saved.id, version: saved.version }
      if (serial === dirty) {
        dirty = 0
        localStorage.removeItem(draftKey(S.p))
      } else remember()
    }
    emit({ saved: 'Saved' })
  })()
  try {
    await saving
  } catch (e) {
    emit({ saved: 'Retry save' })
    toast(e.message)
    if (!e.status || e.status >= 500) timer = setTimeout(() => flush().catch(() => {}), 3500)
    throw e
  } finally {
    saving = null
  }
}
window.addEventListener('pagehide', () => {
  if (!dirty || saving) return
  try {
    fetch('/api/projects/' + S.p.id, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      keepalive: true,
      body: JSON.stringify({ ...S.p, version: savedVersion }),
    }).catch(() => {})
  } catch {}
})
function setAddress(key) {
  localStorage.setItem('rivet:last', key)
  history.replaceState(null, '', '/?project=' + key)
}
export async function openProject(p) {
  pause()
  await flush()
  const draft = JSON.parse(localStorage.getItem(draftKey(p)) || 'null')
  if (draft) {
    if (draft.version === p.version) p = draft
    else if (JSON.stringify({ ...draft, version: p.version }) !== JSON.stringify(p)) {
      p = await api('projects', 'POST', { ...draft, name: draft.name + ' (recovered)' })
      toast('Your unsaved changes were recovered into a new project.')
    }
    localStorage.removeItem(draftKey(draft))
  }
  if (items(p).some((c) => c.mediaId && !media(c.mediaId))) await refreshMedia()
  setAddress(p.id)
  savedVersion = p.version
  S.p = p
  group = ''
  if (draft) schedule()
  time.now = 0
  emit({
    p,
    sel: p.clips[0]?.id || null,
    undo: [],
    redo: [],
    zoom: 0,
    modal: '',
    tab: 'Media',
    menu: null,
    tool: 'select',
  })
  document.title = p.name + ' — Rivet'
  seek(0)
}
export async function createProject(data) {
  await openProject(await api('projects', 'POST', data))
}
async function hydrate(m) {
  try {
    const status = await api('media/' + m.id + '/preview')
    if (status.peaks && !m.samples) m.samples = await api('media/' + m.id + '/peaks')
    Object.assign(m, status)
    emit()
    if (status.pending) setTimeout(() => hydrate(m), 700)
  } catch {}
}
export async function refreshMedia() {
  const { media: files } = await api('media')
  emit({ library: files })
  files.forEach(hydrate)
}
export async function jobs() {
  const { exports } = await api('exports')
  emit({ jobs: exports })
  clearTimeout(jobs.timer)
  if (exports.some((j) => ['running', 'queued'].includes(j.status)))
    jobs.timer = setTimeout(() => jobs().catch(() => {}), 650)
}
export async function init() {
  try {
    const key = new URLSearchParams(location.search).get('project') || localStorage.getItem('rivet:last')
    let p
    if (key)
      try {
        p = await api('projects/' + encodeURIComponent(key))
      } catch (e) {
        if (e.status !== 404) throw e
      }
    if (!p) {
      p = (await api('projects')).projects.at(-1)
      if (!p)
        p =
          (await api('media')).media.length || key
            ? await api('projects', 'POST', blank())
            : await api('starter', 'POST')
      if (key) toast('That project no longer exists. Opened the latest project.')
    }
    await refreshMedia()
    await openProject(p)
    jobs()
  } catch (e) {
    emit({ fatal: e.message })
  }
}
export function commit(next, sel = S.sel, key = '') {
  if (next === S.p) return
  if (!key || key !== group || Date.now() - lastEdit > 600) {
    S.undo.push({ p: S.p, sel: S.sel })
    if (S.undo.length > 150) S.undo.shift()
  }
  lastEdit = Date.now()
  group = key
  S.p = next
  S.sel = sel
  S.redo = []
  schedule()
  emit()
  if (time.now > duration(next)) seek(duration(next))
  else tick()
}
export function undo(redo = false) {
  const source = redo ? S.redo : S.undo,
    dest = redo ? S.undo : S.redo
  if (!source.length) return
  dest.push({ p: S.p, sel: S.sel })
  const { p, sel } = source.pop()
  S.p = { ...p, id: S.p.id, version: savedVersion }
  S.sel = sel
  group = ''
  schedule()
  emit()
  seek(time.now)
}
export function changeClip(p, c, patch) {
  const k = laneOf(c, p)
  return { ...p, [k]: p[k].map((v) => (c.id === v.id ? { ...v, ...patch } : v)) }
}
export function patch(c, props, key = '') {
  if (!c || locked(c) || !find(c.id)) return
  commit(changeClip(S.p, c, props), c.id, key && c.id + key)
}
export function previewChange(p) {
  S.p = p
  emit()
  tick()
}
export function finishChange(base, p, sel = S.sel) {
  S.p = base
  commit(p, sel)
}
export function remove(c = find(), ripple = S.ripple) {
  if (!c || locked(c)) return
  const k = laneOf(c),
    list = S.p[k].filter((x) => x.id !== c.id)
  commit(
    {
      ...S.p,
      [k]:
        ripple && k === 'clips'
          ? list.map((v) => (v.start >= end(c) - 1e-7 ? { ...v, start: v.start - length(c) } : v))
          : list,
    },
    null,
  )
}
export function split(c = find(), t = time.now) {
  if (!c || !active(c, t)) c = S.p.clips.find((x) => active(x, t)) || items(S.p).find((x) => active(x, t))
  if (!c || locked(c) || t - c.start < 0.00001 || end(c) - t < 0.00001)
    return toast('Place the playhead inside an unlocked clip to split it.')
  const k = laneOf(c),
    left = { ...c, ...sliceMotion(c, c.start, t), fadeOut: 0, soundOut: 0 },
    right = { ...c, ...sliceMotion(c, t, end(c)), id: id(), start: t, fadeIn: 0 }
  if (k === 'titles') left.end = t
  else {
    left.out = c.in + (t - c.start) * speed(c)
    if (media(c.mediaId).type === 'image') right.out = c.out - left.out
    else right.in = left.out
  }
  commit({ ...S.p, [k]: S.p[k].flatMap((v) => (v === c ? [left, right] : [v])) }, right.id)
}
export function fitMain(list, c) {
  const rest = list.filter((i) => i.id !== c.id).sort(byTime)
  let start = c.start
  for (const v of rest) {
    if (start < end(v) - 1e-7 && start + length(c) > v.start + 1e-7) start = end(v)
  }
  return [...rest, { ...c, start }].sort(byTime)
}
export function place(k, c, focus = true) {
  if (flags(S.p, k, c).locked) return toast('Unlock this track to edit it.')
  const list = S.p[k] || []
  let next
  if (k === 'clips') {
    next = fitMain(list, c)
    if (next.find((x) => x.id === c.id).start > c.start + 0.0001) {
      // Insert at the nearest edit and push the following shots along.
      const target = list.find((v) => active(v, c.start))
      const at = target
        ? c.start < target.start + length(target) / 2
          ? target.start
          : end(target)
        : c.start
      next = [
        ...list.map((x) => (x.start >= at - 1e-7 ? { ...x, start: x.start + length(c) } : x)),
        { ...c, start: at },
      ].sort(byTime)
    }
  } else {
    while (
      list.some(
        (x) => (x.track || 0) === (c.track || 0) && end(x) > c.start + 1e-7 && x.start < end(c) - 1e-7,
      )
    )
      c = { ...c, track: (c.track || 0) + 1 }
    next = [...list, c]
  }
  commit({ ...S.p, [k]: next }, c.id)
  if (focus) {
    pause()
    seek(find().start)
  }
}
export function addMedia(m, k = m.type === 'audio' ? 'audio' : 'clips', start, track = 0, trim = {}) {
  if (k === 'audio' && !m.hasAudio) return toast('This file has no audio.')
  if (m.type === 'audio') k = 'audio'
  if (start == null) start = k === 'clips' ? Math.max(0, ...S.p.clips.map(end)) : time.now
  const c = {
    id: id(),
    mediaId: m.id,
    start,
    in: 0,
    out: m.duration ?? 5,
    volume: 1,
    fadeIn: 0,
    fadeOut: 0,
    track,
    ...trim,
  }
  if (k === 'overlays') Object.assign(c, { scale: 0.4, x: 0.73, y: 0.3 })
  place(k, c)
}
export function addTitle(style = {}) {
  const start = time.now
  place('titles', {
    id: id(),
    text: 'Your title',
    x: 0.5,
    y: 0.5,
    size: 0.1,
    color: '#ffffff',
    font: 'Modern',
    start,
    end: start + 4,
    ...style,
  })
}
export function duplicate(c = find(), start = c && end(c), k = laneOf(c)) {
  if (!c) return
  const copy = { ...c, id: id(), start }
  if (k === 'titles') copy.end = start + length(c)
  place(k, copy)
}
export function detach(c) {
  if (!c || locked(c) || !media(c.mediaId)?.hasAudio) return
  const copy = { ...c, id: id(), track: 0, muted: false }
  while (
    S.p.audio.some(
      (x) => track('audio', copy) === track('audio', x) && end(x) > copy.start && x.start < end(copy),
    )
  )
    copy.track++
  commit({ ...changeClip(S.p, c, { muted: true }), audio: [...S.p.audio, copy] }, copy.id)
}
export function importFiles(files, drop) {
  const queue = Array.from(files),
    projectId = S.p.id
  emit({ tab: 'Media' })
  async function worker() {
    while (queue.length) {
      const file = queue.shift(),
        job = { name: file.name, percent: 0 }
      S.uploads.push(job)
      emit()
      try {
        const m = await new Promise((resolve, reject) => {
          const x = new XMLHttpRequest()
          x.open('POST', '/api/media?name=' + encodeURIComponent(file.name))
          x.upload.onprogress = (e) => {
            job.percent = Math.round((100 * e.loaded) / e.total)
            emit()
          }
          x.responseType = 'json'
          x.onload = () =>
            x.status === 201 ? resolve(x.response) : reject(Error(x.response?.error || 'Import failed.'))
          x.onerror = () => reject(Error('Upload interrupted.'))
          x.send(file)
        })
        S.library = [m, ...S.library]
        hydrate(m)
        if (drop && projectId === S.p.id) {
          addMedia(m, drop.k, drop.start, drop.track)
          if (drop.k === 'clips' && m.type !== 'audio') drop.start += m.duration ?? 5
        }
      } catch (e) {
        toast(file.name + ' — ' + e.message)
      }
      S.uploads = S.uploads.filter((j) => j !== job)
      emit()
    }
  }
  worker()
  if (!drop) worker()
}
