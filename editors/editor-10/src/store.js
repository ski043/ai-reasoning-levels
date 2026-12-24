import { useSyncExternalStore } from 'react'
import {
  position,
  arrays,
  length,
  duration,
  end,
  trackState,
  all,
  clamp,
  round,
} from '../shared/model.js'
export const uid = () => crypto.randomUUID?.() || Date.now() + '-' + Math.random()
export const fileUrl = (id, kind = 'play') => '/api/media/' + encodeURIComponent(id) + '/' + kind
export const pretty = (n, frames = false, fps = 30) => {
  n = Math.max(0, n || 0)
  const pad = (i) => String(i).padStart(2, '0')
  const s = Math.floor(n + 0.000001)
  return (
    (frames || s >= 3600 ? pad(Math.floor(s / 3600)) + ':' : '') +
    pad(Math.floor(s / 60) % 60) +
    ':' +
    pad(s % 60) +
    (frames ? ':' + pad(Math.floor((n - s + 0.00001) * fps)) : '')
  )
}
export const blank = (name = 'Untitled project', width = 1920, height = 1080, fps = 30) => ({
  name,
  width,
  height,
  fps,
  clips: [],
  audio: [],
  titles: [],
})
export async function api(url, method = 'GET', body) {
  const response = await fetch('/api/' + url, {
    method,
    body: body ? JSON.stringify(body) : undefined,
    headers: body ? { 'Content-Type': 'application/json' } : {},
  })
  const json = response.status === 204 ? null : await response.json()
  if (!response.ok) throw Object.assign(new Error(json.error), { status: response.status })
  return json
}
const listeners = new Set()
export let S = {
  project: null,
  media: [],
  byId: {},
  selection: null,
  history: [],
  future: [],
  panel: 'Media',
  tool: 'select',
  snap: true,
  ripple: false,
  zoom: 0,
  playing: false,
  save: 'Saved',
  uploads: [],
  modal: null,
  tab: 'Video',
  notice: '',
  jobs: [],
  monitor: 1,
  loop: false,
}
const subscribe = (fn) => {
  listeners.add(fn)
  return () => listeners.delete(fn)
}
export const useStore = () => useSyncExternalStore(subscribe, () => S)
export function set(v) {
  S = { ...S, ...v }
  for (const fn of listeners) fn()
}
let noticeTimer
export function toast(notice) {
  set({ notice })
  clearTimeout(noticeTimer)
  noticeTimer = setTimeout(() => set({ notice: '' }), 3800)
}
export function updateMedia(media) {
  set({ media, byId: Object.fromEntries(media.map((m) => [m.id, m])) })
}

export const clock = {
  time: 0,
  subs: new Set(),
  preview: null,
  listen(fn) {
    this.subs.add(fn)
    return () => this.subs.delete(fn)
  },
  position(t) {
    this.time = clamp(t, 0, length(S.project))
    for (const fn of this.subs) fn(this.time)
  },
  seek(t) {
    this.position(t)
    this.preview?.sync(true)
  },
  pause() {
    if (S.playing) {
      set({ playing: false })
      this.preview?.sync()
    }
  },
  play() {
    this.preview?.toggle()
  },
}
export function modal(name) {
  clock.pause()
  set({ modal: name })
}
export function locate(id = S.selection, p = S.project) {
  if (id && p)
    for (const k of arrays) {
      const c = p[k]?.find((c) => c.id === id)
      if (c) return { k, c, m: S.byId[c.mediaId], locked: !!trackState(p, k, c).locked }
    }
  return {}
}
export function select(id, seek = false) {
  const { k, c } = locate(id)
  set({ selection: id, tab: k === 'titles' ? 'Text' : k === 'audio' ? 'Audio' : 'Video' })
  if (seek && c && (clock.time < c.start || clock.time >= end(c)))
    clock.seek(c.start + Math.min(0.35, duration(c) / 2))
}
let version = 0,
  revision = 0,
  saved = 0,
  timer,
  pending,
  merge = '',
  lastEdit = 0
const draftKey = (id) => 'cutline.draft.' + id
function draft() {
  try {
    localStorage.setItem(draftKey(S.project.id), JSON.stringify({ ...S.project, version }))
  } catch {}
}
function changed(p, extra = {}) {
  revision++
  set({ project: p, save: 'Saving', ...extra })
  draft()
  if (clock.time > length(p)) clock.seek(length(p))
  clearTimeout(timer)
  timer = setTimeout(() => flush().catch(() => {}), 350)
}
export function edit(fn, group = '') {
  const p = structuredClone(S.project)
  fn(p)
  if (JSON.stringify(p) === JSON.stringify(S.project)) return
  const now = Date.now()
  const history =
    group && group === merge && (group.startsWith('drag') || now - lastEdit < 700)
      ? S.history
      : [...S.history.slice(-149), { project: S.project, selection: S.selection, tab: S.tab }]
  lastEdit = now
  merge = group
  changed(p, { history, future: [] })
}
export function undo(redo = false) {
  const [key, other] = redo ? ['future', 'history'] : ['history', 'future']
  if (!S[key].length) return
  clock.pause()
  merge = ''
  const { project: p, selection, tab } = S[key].at(-1)
  changed(
    { ...p, id: S.project.id, version },
    {
      [key]: S[key].slice(0, -1),
      [other]: [...S[other], { project: S.project, selection: S.selection, tab: S.tab }],
      selection,
      tab,
    },
  )
}
const equal = (a, b) => JSON.stringify({ ...a, version: 0 }) === JSON.stringify({ ...b, version: 0 })
export async function flush() {
  clearTimeout(timer)
  if (pending) {
    await pending
    return flush()
  }
  if (saved === revision) return S.project.id
  const sent = revision
  const p = { ...S.project, version }
  set({ save: 'Saving' })
  pending = (async () => {
    let result
    try {
      result = await api('projects/' + p.id, 'PUT', p)
    } catch (e) {
      if (![409, 404].includes(e.status)) throw e
      const other = e.status === 409 ? await api('projects/' + p.id) : null
      if (other && equal(other, p)) result = other
      else {
        result = await api('projects', 'POST', { ...p, name: p.name + ' (recovered)' })
        set({ project: { ...S.project, id: result.id, name: result.name } })
        remember(result.id)
        toast('Another edit was saved first. Your changes are in a recovered copy.')
      }
    }
    saved = sent
    version = result.version
    if (saved === revision) {
      try {
        localStorage.removeItem(draftKey(p.id))
      } catch {}
      set({ save: 'Saved' })
    } else draft()
  })()
  try {
    await pending
  } catch (e) {
    set({ save: 'Retry save' })
    toast('Save failed. ' + e.message)
    clearTimeout(timer)
    timer = setTimeout(() => flush().catch(() => {}), 5000)
    throw e
  } finally {
    pending = null
  }
  return flush()
}
function remember(id) {
  try {
    localStorage.setItem('cutline.last', id)
  } catch {}
  window.history.replaceState({}, '', '/?project=' + encodeURIComponent(id))
}
function assignLane(p, k, c, others = p[k] || []) {
  if (k === 'clips') return
  let lane = c.lane || 0
  while (
    others.some(
      (v) =>
        v.id !== c.id && (v.lane || 0) === lane && v.start < end(c) - 1e-6 && end(v) > c.start + 1e-6,
    ) ||
    trackState(p, k, { lane }).locked
  )
    lane++
  c.lane = lane
}
export function openProject(p) {
  clock.pause()
  for (const k of ['audio', 'titles', 'overlays']) {
    const items = p[k] || []
    for (let i = 0; i < items.length; i++)
      if (items[i].lane == null && !trackState(p, k, items[i]).locked)
        assignLane(p, k, items[i], items.slice(0, i))
  }
  version = p.version
  revision = saved = 0
  merge = ''
  remember(p.id)
  let local
  try {
    local = JSON.parse(localStorage.getItem(draftKey(p.id)))
  } catch {}
  const welcome = p.clips[0]?.id === 'scene-0'
  clock.time = welcome ? 2.25 : 0
  set({
    project: p,
    selection: p.clips[0]?.id || p.titles[0]?.id || p.audio[0]?.id || null,
    tab: p.clips.length ? 'Video' : p.titles.length ? 'Text' : 'Audio',
    modal: null,
    save: 'Saved',
    history: [],
    future: [],
    zoom: 0,
    tool: 'select',
    panel: 'Media',
  })
  if (local && !equal(local, p)) {
    version = local.version
    changed(local)
  } else if (local) localStorage.removeItem(draftKey(p.id))
  clock.seek(clock.time)
}
export async function init() {
  try {
    const id = new URLSearchParams(location.search).get('project')
    let [{ media }, { projects }] = await Promise.all([api('media'), api('projects')])
    if (!projects.length && !media.length && !id) {
      await api('welcome', 'POST')
      ;[{ media }, { projects }] = await Promise.all([api('media'), api('projects')])
    }
    updateMedia(media)
    const chosen = id || localStorage.getItem('cutline.last')
    let p = projects.find((p) => p.id === chosen)
    if (id && !p) toast('Project not found. Opened the most recent project.')
    openProject(p || projects.at(-1) || (await api('projects', 'POST', blank())))
    refreshJobs()
  } catch (e) {
    set({ error: e.message })
  }
}
window.addEventListener('pagehide', () => {
  if (saved !== revision) draft()
})
export function patch(changes, group = '', id = S.selection) {
  const { c, k, locked } = locate(id)
  if (!c) return
  if (locked) return toast('Unlock this track to edit it.')
  edit(
    (p) => {
      const item = locate(id, p).c
      const before = end(item)
      Object.assign(item, changes)
      fixFades(item)
      const shift = end(item) - before
      if (k === 'clips' && shift !== 0)
        for (const x of p.clips)
          if (x.id !== id && x.start >= before - 1e-6) x.start = round(x.start + shift)
    },
    group ? (group.startsWith('drag') ? group : id + group) : '',
  )
}
function fixFades(c) {
  for (const k of ['fadeIn', 'fadeOut', 'audioFadeOut']) if (c[k]) c[k] = clamp(c[k], 0, duration(c))
}
export function frame(t) {
  return Math.round(t * S.project.fps) / S.project.fps
}
export function magnet(t, id, p = S.project) {
  let result = frame(t)
  if (S.snap) {
    let dist = 8 / (S.pps || 40)
    for (const x of [
      0,
      clock.time,
      ...all(p)
        .filter((c) => c.id !== id)
        .flatMap((c) => [c.start, end(c)]),
      ...(p.markers || []).map((m) => m.time),
    ]) {
      if (Math.abs(x - t) < dist) {
        dist = Math.abs(x - t)
        result = x
      }
    }
  }
  return Math.max(0, result)
}
export function place(p, k, c, at, insert = true) {
  const d = duration(c)
  const old = c.start
  c.start = Math.max(0, round(at))
  if (c.end != null) c.end = round(c.start + d)
  if (k === 'clips') {
    const others = p.clips.filter((v) => v.id !== c.id).sort((a, b) => a.start - b.start)
    if (others.some((v) => v.start < end(c) - 1e-6 && end(v) > c.start + 1e-6)) {
      if (!insert) {
        for (const v of others) if (v.start >= old + d - 1e-6) v.start = round(v.start - d)
      }
      const before = others.find((v) => v.start + duration(v) / 2 > (insert ? at : at + d / 2))
      c.start = before ? before.start : others.length ? end(others.at(-1)) : 0
      for (const v of others) if (v.start >= c.start - 1e-6) v.start = round(v.start + d)
    }
  }
  if (insert) assignLane(p, k, c)
  ;(p[k] ??= []).push(c)
  p[k].sort((a, b) => a.start - b.start)
}
export function addMedia(m, at, k, lane = 0, trim = {}) {
  if (!m) return
  k = k || (m.type === 'audio' ? 'audio' : 'clips')
  if (k === 'titles' || (k === 'audio' && !m.hasAudio) || (m.type === 'audio' && k !== 'audio'))
    return toast('Choose a compatible track.')
  if (trackState(S.project, k, { lane }).locked) return toast('Unlock this track first.')
  if (at == null)
    at = k === 'clips' ? S.project.clips.reduce((t, c) => Math.max(t, end(c)), 0) : clock.time
  const c = {
    id: uid(),
    mediaId: m.id,
    start: 0,
    in: 0,
    out: m.duration ?? 5,
    volume: 1,
    fadeIn: 0,
    fadeOut: 0,
    lane,
    ...trim,
  }
  edit((p) => place(p, k, c, at))
  select(c.id, true)
}
export function addTitle(opts = {}) {
  const start = frame(clock.time)
  const c = {
    id: uid(),
    text: 'Your title',
    x: 0.5,
    y: 0.5,
    color: '#ffffff',
    font: 'Modern',
    size: 0.09,
    start,
    end: start + 3,
    shadow: true,
    ...opts,
  }
  if (trackState(S.project, 'titles', c).locked) return toast('Unlock the text track first.')
  edit((p) => {
    assignLane(p, 'titles', c)
    p.titles.push(c)
  })
  select(c.id, true)
}
export function split(id = S.selection, time = clock.time) {
  const { c, k, m, locked } = locate(id)
  const t = frame(time)
  if (locked) return toast('Unlock this track to split.')
  if (!c || t <= c.start + 0.0001 || t >= end(c) - 0.0001)
    return toast('Move the playhead inside the selected clip.')
  const part = { ...c, id: uid(), start: t, fadeIn: 0 }
  edit((p) => {
    const item = locate(id, p).c
    item.fadeOut = 0
    if (item.audioFadeOut) delete item.audioFadeOut
    if (k === 'titles') item.end = t
    else if (m.type === 'image') {
      item.out = (t - c.start) * (c.speed || 1)
      part.out = c.out - item.out
    } else item.out = part.in = c.in + (t - c.start) * (c.speed || 1)
    if (c.pan) {
      const pos = position(c, t)
      item.endX = part.x = pos.x
      item.endY = part.y = pos.y
    }
    fixFades(part)
    fixFades(item)
    p[k].splice(p[k].findIndex((a) => a.id === id) + 1, 0, part)
  })
  select(part.id)
}
export function remove(ripple = S.ripple) {
  const { c, k, locked } = locate()
  if (!c) return
  if (locked) return toast('Unlock this track first.')
  edit((p) => {
    p[k] = p[k].filter((x) => x.id !== c.id)
    if (ripple)
      for (const x of p[k])
        if (x.start >= end(c) - 1e-6 && (x.lane || 0) === (c.lane || 0)) {
          x.start = round(x.start - duration(c))
          if (x.end != null) x.end = round(x.end - duration(c))
        }
  })
  select(null)
}
export function duplicate(source = locate(), at) {
  if (!source.c || (!S.byId[source.c.mediaId] && source.k !== 'titles')) return
  const { k, c } = source
  if (trackState(S.project, k, c).locked) return toast('Unlock this track first.')
  const next = { ...c, id: uid() }
  edit((p) => place(p, k, next, at ?? end(c)))
  select(next.id, true)
}
export function detach() {
  const { m, c, locked } = locate()
  if (locked || !m?.hasAudio || trackState(S.project, 'audio', {}).locked)
    return toast('Check the track locks and source audio.')
  const next = { ...c, id: uid(), lane: 0, muted: false }
  edit((p) => {
    locate(c.id, p).c.muted = true
    assignLane(p, 'audio', next)
    p.audio.push(next)
  })
  select(next.id)
}
export function dragClip(base, id, action, delta, k, lane, group) {
  const { k: orig, c, m } = locate(id, base)
  const min = Math.min(1 / base.fps, duration(c)),
    speed = c.speed ?? 1
  const next = structuredClone(base)
  const item = locate(id, next).c
  if (action === 'move') {
    if (k !== orig && !(['clips', 'overlays'].includes(k) && ['clips', 'overlays'].includes(orig)))
      k = orig
    if (trackState(base, k, { lane }).locked) return
    next[orig] = next[orig].filter((x) => x.id !== id)
    item.lane = k === 'clips' ? 0 : lane
    const raw = c.start + delta
    let t = frame(raw)
    if (S.snap) {
      let best = 8 / S.pps
      for (const boundary of [
        0,
        clock.time,
        ...all(base)
          .filter((v) => v.id !== id)
          .flatMap((v) => [v.start, end(v)]),
        ...(base.markers || []).map((v) => v.time),
      ]) {
        for (const candidate of [boundary, boundary - duration(c)]) {
          if (candidate >= 0 && Math.abs(candidate - raw) < best) {
            best = Math.abs(candidate - raw)
            t = candidate
          }
        }
      }
    }
    place(next, k, item, Math.max(0, t), orig !== k)
  } else if (action === 'left') {
    const low =
      orig === 'clips' ? Math.max(0, ...base.clips.filter((x) => end(x) <= c.start + 1e-6).map(end)) : 0
    const isMedia = m && m.type !== 'image'
    const t = clamp(
      magnet(c.start + delta, id, base),
      Math.max(low, isMedia ? c.start - c.in / speed : 0),
      end(c) - min,
    )
    item.start = t
    if (isMedia) item.in = Math.max(0, c.in + (t - c.start) * speed)
    else if (m) item.out = (end(c) - t) * speed
  } else {
    const max =
      orig === 'clips'
        ? Math.min(Infinity, ...base.clips.filter((x) => x.start >= end(c) - 1e-6).map((x) => x.start))
        : Infinity
    const t = clamp(magnet(end(c) + delta, id, base), c.start + min, max)
    if (m) item.out = Math.min(m.duration ?? Infinity, c.in + (t - c.start) * speed)
    else item.end = t
  }
  fixFades(item)
  edit((p) => Object.assign(p, next), group)
}
export function closeGaps() {
  if (trackState(S.project, 'clips', {}).locked) return toast('Unlock the main track first.')
  edit((p) => {
    let cursor = 0
    for (const c of p.clips.sort((a, b) => a.start - b.start)) {
      c.start = cursor
      cursor = end(c)
    }
  })
}
export function addMarker() {
  const t = frame(clock.time)
  edit((p) => {
    p.markers ??= []
    const i = p.markers.findIndex((m) => Math.abs(m.time - t) < 0.5 / p.fps)
    if (i === -1) p.markers.push({ time: t, name: 'Marker ' + (p.markers.length + 1) })
    else p.markers.splice(i, 1)
  })
}
export async function refreshJobs() {
  try {
    const { exports: jobs } = await api('exports')
    set({ jobs })
    if (jobs.some((r) => ['running', 'queued'].includes(r.status))) scheduleJobs()
  } catch {
    scheduleJobs()
  }
}
let poll
function scheduleJobs() {
  clearTimeout(poll)
  poll = setTimeout(refreshJobs, 900)
}
export async function startExport() {
  try {
    const id = await flush()
    await api('projects/' + id + '/exports', 'POST')
    await refreshJobs()
  } catch (e) {
    toast(e.message)
  }
}
function upload(file, id) {
  return new Promise((resolve, reject) => {
    const r = new XMLHttpRequest()
    r.open('POST', '/api/media?name=' + encodeURIComponent(file.name))
    r.upload.onprogress = (e) =>
      set({ uploads: S.uploads.map((v) => (v.id === id ? { ...v, progress: e.loaded / e.total } : v)) })
    r.responseType = 'json'
    r.onload = () =>
      r.status === 201 ? resolve(r.response) : reject(new Error(r.response?.error || 'Import failed.'))
    r.onerror = () => reject(new Error('Connection interrupted.'))
    r.send(file)
  })
}
export async function importFiles(list, drop) {
  const files = Array.from(list).map((file) => ({ file, id: uid(), progress: 0 }))
  set({ uploads: [...S.uploads, ...files], panel: 'Media' })
  const projectId = S.project.id
  for (const { file, id } of files) {
    try {
      const item = await upload(file, id)
      updateMedia([...S.media, item])
      if (drop && S.project.id === projectId) {
        addMedia(item, drop.at, item.type === 'audio' ? 'audio' : drop.k, drop.lane)
        drop.at += item.duration ?? 5
      } else if (!length(S.project) && S.project.id === projectId) addMedia(item, 0)
    } catch (e) {
      toast(file.name + ' · ' + e.message)
    } finally {
      set({ uploads: S.uploads.filter((x) => x.id !== id) })
    }
  }
}
