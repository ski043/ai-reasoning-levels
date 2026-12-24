import { produce } from 'immer'
import type { LucideIcon } from 'lucide-react'
import { create } from 'zustand'
import type { Span } from '../shared/audio'
import {
  blank,
  clamp,
  duration,
  findItem,
  frame,
  frameCeil,
  projectMedia,
  uid,
  type AssetMap,
  type Group,
  type HistoryJob,
  type Item,
  type Project,
} from '../shared/model'
import { api, ApiError } from './api'
import { draftsFor, removeDraft, writeDraft, type Journal } from './drafts'

export type Panel = 'Media' | 'Audio' | 'Text' | 'Captions' | 'Transitions' | 'Effects' | 'Elements'
export type Dialog =
  | 'scenes'
  | 'loudness'
  | 'bin'
  | 'backup'
  | 'projects'
  | 'new'
  | 'settings'
  | 'export'
  | 'exports'
  | 'shortcuts'
  | 'record'
  | 'capture'
  | 'source'
  | 'confirm'
  | 'marker'
  | 'chapters'
  | 'history'
  | 'transcribe'
  | 'silence'
  | 'ducking'
export type Upload = { id: string; name: string; progress: number; abort: AbortController }
export type Context = {
  x: number
  y: number
  items: ({
    label: string
    hint?: string
    icon?: LucideIcon
    disabled?: boolean
    danger?: boolean
    run: () => void
  } | null)[]
}
export type Confirmation = {
  title: string
  description: string
  button: string
  action: () => void
  danger?: boolean
}
export type Point = { p: Project; selection: string[]; label: string }
export type State = {
  p: Project
  assets: AssetMap
  projects: Project[]
  loaded: boolean
  bootError: string
  capturing?: boolean
  bin?: string
  binRequest?: { items: string[]; rename?: string }
  backupFile?: File
  mixer?: boolean
  sampling?: string
  selection: string[]
  librarySelection: string[]
  editing?: string
  source?: string
  marker?: string
  uploads: Upload[]
  past: Point[]
  future: Point[]
  clipBoard: { group: Group; item: Item }[]
  panel: Panel
  inspector: string
  dialog?: Dialog
  confirm?: Confirmation
  context?: Context
  snap: boolean
  ripple: boolean
  tool: 'Select' | 'Blade' | 'Hand' | 'Slip' | 'Roll'
  zoom: number
  fit: number
  timelineHeight: number
  guides: boolean
  quality: 'Auto' | 'Full' | 'Half' | 'Quarter'
  canvasZoom: number
  toast?: { message: string; error: boolean; key: number }
  status: 'Saved' | 'Saving' | 'Offline' | 'Error'
  saveError?: string
  jobs: HistoryJob[]
  exporting?: string
  gesture?: Point
  jobView?: string
  snapTime?: number
  cutPreview?: Span[]
}
export const useEditor = create<State>(() => ({
  p: blank(),
  assets: {},
  projects: [],
  loaded: false,
  bootError: '',
  selection: [],
  librarySelection: [],
  uploads: [],
  past: [],
  future: [],
  clipBoard: [],
  panel: 'Media',
  inspector: '',
  snap: true,
  ripple: false,
  tool: 'Select',
  zoom: 1,
  fit: 30,
  timelineHeight: 0,
  guides: false,
  quality: 'Auto',
  canvasZoom: 1,
  status: 'Saved',
  jobs: [],
}))
export const state = useEditor.getState
export const set = useEditor.setState

// Keep the transport clock out of React's project tree. Only the playhead,
// meters and time displays need to update on every frame.
type Transport = {
  time: number
  playing: boolean
  loop: boolean
  muted: boolean
  volume: number
  speed: number
  revision: number
  range?: [number, number]
}
export const useTransport = create<Transport>(() => ({
  time: 0,
  playing: false,
  loop: false,
  muted: false,
  volume: 1,
  speed: 1,
  revision: 0,
}))
export const clock = useTransport.getState
export const transport = useTransport.setState
export function seek(t: number, snap = true) {
  const p = state().p
  const time = clamp(snap ? frame(t, p.fps) : t, 0, Math.max(duration(p), 0))
  transport(v => ({ time, revision: v.revision + 1 }))
}
// A fractional cut may fall between frames. Reveal the incoming picture.
export function seekStart(t: number) {
  const fps = state().p.fps
  seek(frameCeil(t, fps) / fps, false)
}
export function pause() {
  transport({ playing: false, speed: 1 })
}
export function play(speed = 1) {
  if (!duration(state().p)) {
    notify('Add media or text to start playback.')
    return
  }
  const { time, range, loop } = clock()
  if (speed > 0 && (time >= duration(state().p) - 1e-5 || (loop && range && time >= range[1])))
    seek(loop && range ? range[0] : 0)
  if (speed < 0 && time <= 0) seek(duration(state().p))
  transport(v => ({ playing: true, speed, revision: v.revision + 1 }))
}
export function toggle() {
  if (clock().playing) pause()
  else play()
}
export function step(n: number) {
  pause()
  seek(clock().time + n / state().p.fps)
}
export function notify(message: string, error = false) {
  const key = performance.now()
  set({ toast: { message, error, key } })
  setTimeout(
    () => {
      if (state().toast?.key === key) set({ toast: undefined })
    },
    error ? 6000 : 3000,
  )
}
export const message = (e: unknown) => (e instanceof Error ? e.message : String(e))
export function problem(e: unknown) {
  notify(message(e), true)
}
export function confirmAction(confirm: Confirmation) {
  set({ dialog: 'confirm', confirm })
}
export function closeDialog() {
  set({ dialog: undefined, backupFile: undefined, confirm: undefined, context: undefined })
}
export function select(ids: string[] | string = [], preserve = false) {
  const selection = typeof ids === 'string' ? [ids] : ids
  const old = state().selection.at(-1),
    next = selection.at(-1)
  set({
    selection,
    sampling: undefined,
    editing: undefined,
    context: undefined,
    ...(old === next || preserve ? {} : { inspector: '' }),
  })
}
export function updateAsset(id: string, assets: AssetMap) {
  set({ assets: { ...state().assets, [id]: assets[id] } })
}

let dirty = false,
  sequence = 0,
  version = 0,
  waiting: ReturnType<typeof setTimeout> | undefined
let pending: Promise<void> | undefined
let lastEdit = '',
  lastTime = 0
const sessionKey = 'cutroom.tab'
function stored(key: string, session = false) {
  try {
    return (session ? sessionStorage : localStorage).getItem(key)
  } catch {
    return null
  }
}
let tab = stored(sessionKey, true) || uid()
// Duplicating a tab can clone its session storage. Hold an exclusive lock while
// this document is alive so another editor never adopts a live writer's draft.
const lockName = (id: string) => 'cutroom.writer.' + id
let releaseWriter: (() => void) | undefined
async function claimWriter() {
  if (navigator.locks && !releaseWriter) {
    for (;;) {
      let held!: Promise<void>
      let release!: () => void
      held = new Promise<void>(r => {
        release = r
      })
      const acquired = await new Promise<boolean>((resolve, reject) => {
        navigator.locks
          .request(lockName(tab), { ifAvailable: true }, lock => {
            resolve(!!lock)
            if (lock) return held
          })
          .catch(reject)
      }).catch(() => null)
      if (acquired === null) break
      if (acquired) {
        releaseWriter = release
        break
      }
      tab = uid()
    }
  }
  try {
    sessionStorage.setItem(sessionKey, tab)
  } catch {}
}
const draftKey = (id: string) => 'cutroom.draft.' + id + '.' + tab
const viewKey = (id: string) => 'cutroom.view.' + id
function read<T>(key: string, session = false): T | undefined {
  try {
    return JSON.parse(stored(key, session) || 'null') ?? undefined
  } catch {
    return undefined
  }
}
let journalSafe = true,
  journalRevision = 0
let sent: Project | undefined
// A drag can be cancelled. Until pointer-up the committed state is the
// snapshot it began with, including when an earlier save is in flight.
function committed() {
  return state().gesture?.p ?? state().p
}
function writeJournal() {
  const p = committed()
  if (!p.id) return
  const revision = ++journalRevision
  // The current project and the in-flight request often share the same content.
  // Only a newer local edit needs a separate copy of the previous request.
  const result = writeDraft(draftKey(p.id), {
    p,
    base: version,
    sent: sent === p ? undefined : sent,
    at: Date.now(),
  })
  journalSafe = result === true
  if (typeof result !== 'boolean')
    void result.then(ok => {
      if (!dirty || journalRevision !== revision) return
      journalSafe = ok
      if (!ok) {
        set({ saveError: 'Browser storage is full. Keep this tab open until the project is saved.' })
        if (!pending && state().status === 'Saving') schedule(1)
      }
    })
}
function schedule(delay = 350) {
  clearTimeout(waiting)
  waiting = setTimeout(() => void flush().catch(() => {}), delay)
}
function changed() {
  dirty = true
  sequence++
  set({ status: 'Saving', saveError: undefined })
  writeJournal()
  schedule()
}
export function saveView() {
  const { p, selection, loaded, zoom } = state()
  if (!loaded) return
  try {
    localStorage.setItem(viewKey(p.id), JSON.stringify({ time: clock().time, selection, zoom }))
    const count = Math.min(25, Math.floor(1800000 / JSON.stringify(p).length))
    if (count > 0)
      sessionStorage.setItem(
        'cutroom.history.' + p.id,
        JSON.stringify({
          version,
          p,
          past: state().past.slice(-count),
          future: state().future.slice(-count),
        }),
      )
  } catch {
    /* The project journal always has priority over view preferences. */
  }
}
function point(label: string): Point {
  return { p: state().p, selection: state().selection, label }
}
function record(previous: Point, coalesce?: string) {
  const now = performance.now()
  const merge = coalesce && lastEdit === coalesce && now - lastTime < 700
  lastEdit = coalesce || ''
  lastTime = now
  set(s => ({ past: merge ? s.past : [...s.past.slice(-149), previous], future: [] }))
  changed()
}
function clampView() {
  const { p, selection, bin } = state()
  if (bin && !p.bins?.some(b => b.id === bin)) set({ bin: undefined, librarySelection: [] })
  if (clock().time > duration(p)) seek(duration(p), false)
  if (selection.some(id => !findItem(p, id))) set({ selection: selection.filter(id => findItem(p, id)) })
  if (clock().range && clock().range![1] > duration(p)) transport({ range: undefined })
}
export type Recipe = (p: Project) => void
export function edit(label: string, fn: Recipe, coalesce?: string) {
  if (state().gesture) finishGesture()
  const before = point(label)
  const p = produce(before.p, draft => {
    fn(draft)
  })
  if (p === before.p) return
  set({ p })
  record(before, coalesce)
  clampView()
}
export function beginGesture(label: string) {
  if (state().gesture) finishGesture()
  set({ gesture: point(label) })
}
export function previewGesture(fn: Recipe) {
  const g = state().gesture
  if (!g) return
  const p = produce(g.p, draft => {
    fn(draft)
  })
  set({ p })
}
export function finishGesture(cancel = false) {
  const g = state().gesture
  if (!g) return
  set({ gesture: undefined, snapTime: undefined })
  if (cancel) {
    set({ p: g.p, selection: g.selection })
    return
  }
  if (g.p !== state().p) {
    record(g)
    clampView()
  }
}
export function restore(redo = false, count = 1) {
  if (state().gesture) finishGesture(true)
  const { past, future } = state(),
    from = redo ? future : past,
    to = redo ? past : future
  if (!from.length) return
  const n = Math.min(from.length, count)
  const next = from[from.length - n]
  const moved = [...to]
  for (let j = 0; j < n; j++) {
    const item = from[from.length - j - 1]
    const current = j === 0 ? point(item.label) : { ...from[from.length - j], label: item.label }
    moved.push(current)
  }
  set({
    p: { ...next.p, version, id: state().p.id },
    selection: next.selection,
    editing: undefined,
    inspector: '',
    past: redo ? moved : from.slice(0, -n),
    future: redo ? from.slice(0, -n) : moved,
  })
  lastEdit = ''
  changed()
  clampView()
}
const same = (a: Project, b: Project) =>
  JSON.stringify({ ...a, version: 0 }) === JSON.stringify({ ...b, version: 0 })
const recoverCopy = (p: Project) => api.create({ ...p, name: p.name.slice(0, 480) + ' (recovered)' })
function setLocation(p: Project) {
  const url = new URL(location.href)
  url.searchParams.set('project', p.id)
  history.replaceState(null, '', url)
  try {
    localStorage.setItem('cutroom.last', p.id)
  } catch {}
  document.title = p.name + ' · Cutroom'
}
async function syncLoop() {
  while (dirty) {
    const p = committed()
    if (!p.id) return
    const stamp = sequence
    const input = { ...p, version }
    sent = p
    writeJournal()
    try {
      let result: Project
      try {
        result = await api.save(input)
      } catch (e) {
        if (!(e instanceof ApiError) || ![404, 409].includes(e.status)) throw e
        const latest = e.status === 409 ? await api.project(p.id) : undefined
        if (latest && same(latest, input)) result = latest
        else {
          result = await recoverCopy(input)
          set(s => ({
            p: { ...s.p, id: result.id, name: result.name },
            gesture: s.gesture
              ? { ...s.gesture, p: { ...s.gesture.p, id: result.id, name: result.name } }
              : undefined,
          }))
          setLocation(result)
          notify('This project changed elsewhere. Your edits are safe in a recovered copy.', true)
        }
      }
      sent = undefined
      version = result.version
      const current = state().p
      if (current.id !== result.id) return
      dirty = stamp !== sequence
      set(s => {
        const p = { ...s.p, version }
        const gesture = s.gesture
          ? { ...s.gesture, p: s.gesture.p === s.p ? p : { ...s.gesture.p, version } }
          : undefined
        return {
          p,
          gesture,
          status: dirty ? 'Saving' : 'Saved',
          saveError: undefined,
          projects: s.projects.some(v => v.id === result.id)
            ? s.projects.map(v => (v.id === result.id ? result : v))
            : [...s.projects, result],
        }
      })
      if (!dirty || result.id !== p.id) removeDraft(draftKey(p.id))
      if (dirty) writeJournal()
      document.title = current.name + ' · Cutroom'
    } catch (e) {
      const offline = !(e instanceof ApiError)
      set({
        status: offline ? 'Offline' : 'Error',
        saveError: offline
          ? journalSafe
            ? 'Server unavailable. Your edits are saved on this device and will sync automatically.'
            : 'Keep this tab open until the server reconnects. Local storage is unavailable.'
          : message(e),
      })
      if (offline) schedule(3000)
      throw e
    }
  }
}
export async function flush(): Promise<void> {
  clearTimeout(waiting)
  if (pending) await pending
  if (!dirty) return
  if (!pending)
    pending = syncLoop().finally(() => {
      pending = undefined
    })
  await pending
}

async function latestDraft(id: string): Promise<[string, Journal] | undefined> {
  const key = draftKey(id)
  const prefix = 'cutroom.draft.' + id + '.'
  const entries = await draftsFor(prefix)
  const own = entries.find(([k]) => k === key)
  if (own || !entries.length) return own
  const locks = await navigator.locks?.query().catch(() => undefined)
  const held = new Set(locks?.held?.map(v => v.name))
  return entries.find(
    ([k, d]) => !held.has(lockName(k.slice(prefix.length))) && (locks || Date.now() - d.at > 10000),
  )
}
async function loadProject(p: Project, assets: AssetMap, projects: Project[]) {
  clearTimeout(waiting)
  dirty = false
  sent = undefined
  version = p.version
  lastEdit = ''
  const local = await latestDraft(p.id)
  if (local) {
    const [key, j] = local
    if (!same(p, j.p)) {
      if (j.base === p.version || (j.sent && same(j.sent, p))) {
        p = { ...j.p, version: p.version }
        dirty = true
      } else {
        p = await recoverCopy(j.p)
        projects = [...projects, p]
        version = p.version
        notify('Restored unsynced work in a separate project.', true)
      }
    }
    if (!dirty) removeDraft(key)
    else if (key !== draftKey(p.id)) {
      if (await writeDraft(draftKey(p.id), { ...j, p, base: version })) removeDraft(key)
    }
  }
  const view = read<{ time: number; selection: string[]; zoom: number }>(viewKey(p.id))
  const memory = read<{ version: number; p?: Project; past: Point[]; future: Point[] }>(
    'cutroom.history.' + p.id,
    true,
  )
  const sameHistory = memory && (memory.p ? same(memory.p, p) : memory.version === p.version)
  const selection = view?.selection.filter(id => findItem(p, id)) ?? (p.clips.length ? [p.clips[0].id] : [])
  set({
    p,
    selection,
    loaded: true,
    projects,
    assets,
    librarySelection: [],
    inspector: '',
    panel: 'Media',
    source: undefined,
    editing: undefined,
    bin: undefined,
    binRequest: undefined,
    backupFile: undefined,
    mixer: false,
    sampling: undefined,
    dialog: undefined,
    gesture: undefined,
    context: undefined,
    saveError: undefined,
    tool: 'Select',
    zoom: view?.zoom ?? 1,
    canvasZoom: 1,
    status: dirty ? 'Saving' : 'Saved',
    bootError: '',
    past: sameHistory ? memory!.past : [],
    future: sameHistory ? memory!.future : [],
  })
  setLocation(p)
  transport(v => ({
    playing: false,
    time: clamp(view?.time ?? (p.starter ? 2.5 : 0), 0, duration(p)),
    speed: 1,
    revision: v.revision + 1,
    range: undefined,
  }))
  if (dirty) {
    writeJournal()
    schedule(1)
  }
}
export async function boot() {
  try {
    await claimWriter()
    let projects = await api.projects()
    const explicit = new URLSearchParams(location.search).get('project')
    const id = explicit || stored('cutroom.last')
    let p = projects.find(v => v.id === id)
    if (!p && id) {
      // A disconnected writer can outlive a remote deletion. Look for
      // that writer's pending work before switching to an unrelated edit.
      const local = await latestDraft(id)
      if (local && local[1].p.id === id) {
        const [key, draft] = local
        try {
          p = await recoverCopy(draft.p)
          projects = [...projects, p]
          removeDraft(key)
          notify('The original project was deleted. Restored your edits in a separate copy.', true)
        } catch (e) {
          if (!(e instanceof ApiError) || e.status !== 400) throw e
          notify('The original project is missing. Your draft is still on this device. ' + message(e), true)
        }
      } else if (explicit) notify('That project is unavailable. Opening the most recent project.', true)
    }
    p ??= projects.at(-1)
    if (!p) {
      p = await api.starter()
      projects = [p]
    }
    await loadProject(p, await api.assets(), projects)
    void refreshJobs()
  } catch (e) {
    set({ bootError: message(e) })
  }
}
export async function switchProject(id?: string, p?: Project, asSample = false) {
  try {
    pause()
    await flush()
    saveView()
    const next = asSample
      ? await api.starter(true)
      : id
        ? await api.project(id)
        : await api.create(p ?? blank())
    const [media, projects] = await Promise.all([api.assets(), api.projects()])
    await loadProject(next, media, projects)
  } catch (e) {
    problem(e)
  }
}
export async function retryPreview(id: string) {
  try {
    const m = await api.retry(id)
    set(s => ({ assets: { ...s.assets, [id]: m } }))
    notify('Preparing media again')
  } catch (e) {
    problem(e)
  }
}
export async function refreshMedia() {
  const assets = await api.assets()
  set({ assets })
}
export async function refreshJobs() {
  try {
    set({ jobs: await api.history() })
  } catch {
    /* Retry on the next poll. */
  }
}
export async function exportVideo(range?: [number, number]) {
  if (!duration(state().p)) return notify('Add something to the timeline before exporting.')
  try {
    await flush()
    const job = await api.render(state().p.id, range)
    set({ exporting: job.id, dialog: 'exports' })
    await refreshJobs()
  } catch (e) {
    problem(e)
  }
}
export function visibleAssets(p: Project, assets: AssetMap) {
  const ids = new Set([...projectMedia(p), ...(p.library || [])])
  return Object.values(assets).filter(m => ids.has(m.id) || (!m.sound && (!m.starter || p.starter)))
}
window.addEventListener('beforeunload', e => {
  if (dirty && !journalSafe) {
    e.preventDefault()
    e.returnValue = true
  }
})
window.addEventListener('pagehide', () => {
  if (state().gesture) finishGesture()
  saveView()
  if (dirty) {
    writeJournal()
    void flush().catch(() => {})
  }
  releaseWriter?.()
  releaseWriter = undefined
})
window.addEventListener('pageshow', e => {
  if (e.persisted) void claimWriter()
})
window.addEventListener('online', () => void flush().catch(() => {}))
document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    saveView()
    if (dirty) void flush().catch(() => {})
  }
})
