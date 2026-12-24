import type { MediaItem, Project } from '../../../shared/types.ts'
import { usable } from '../../../shared/validate.ts'
import { api, ApiError, upload } from '../api.ts'
import { Player } from '../engine/player.ts'
import { normalize, patch, uid } from '../model/ops.ts'
import { blank, dismiss, get, live, set, toast, useStore } from './store.ts'

// Opening, saving and uploading. The server holds the truth; a copy of what has not
// been saved yet lies in the browser, so a reload or a crash never loses work.

interface Draft { base: number; rev: string; sent: string[]; project: Project; at: number }
const draftKey = (id: string) => `kerf:draft:${id || 'new'}`
const readDraft = (id: string): Draft | null => { try { const d = JSON.parse(localStorage.getItem(draftKey(id)) ?? 'null'); return d?.project ? d : null } catch { return null } }
const dropDraft = (id: string) => { try { localStorage.removeItem(draftKey(id)) } catch { /* no storage */ } }

let savedProject: Project | null = null    // what the server has, as our own object
let version = 0
let rev = ''
let sent: string[] = []
let timer = 0, running = false, retry = 0, draftTimer = 0, creating: Promise<void> | null = null

const plain = (p: Project): Project => { const { createdAt, updatedAt, ...r } = p; void createdAt; void updatedAt; return r }
const isDirty = () => get().project !== savedProject

function writeDraft() {
  clearTimeout(draftTimer); draftTimer = 0
  const p = get().project
  if (!isDirty() || !get().ready) return
  try { localStorage.setItem(draftKey(p.id), JSON.stringify({ base: version, rev, sent: sent.slice(-20), project: p, at: Date.now() } satisfies Draft)) } catch { /* too large or not allowed: the server copy follows in a moment */ }
}

function changed() {
  if (!get().ready) return
  rev = uid()
  if (!draftTimer) draftTimer = window.setTimeout(writeDraft, 120)
  if (get().save !== 'conflict') { set({ save: 'waiting' }); clearTimeout(timer); timer = window.setTimeout(saveNow, 450) }
}

/** Sends the project to the server. Only one request at a time, always with the newest state. */
export async function saveNow(): Promise<void> {
  clearTimeout(timer)
  if (running || !get().ready || get().save === 'conflict' || !isDirty()) return
  running = true
  const p = get().project, r = rev
  set({ save: 'saving' })
  try {
    if (!p.id) {
      const made = await api.createProject({ ...plain(p), editorRev: r } as Project)
      version = made.version
      dropDraft('')
      const now = get().project, next = { ...now, id: made.id, version }
      savedProject = now === p ? next : savedProject
      set({ project: next })
      window.history.replaceState(null, '', `/?project=${made.id}`)
      localStorage.setItem('kerf:last', made.id)
    } else {
      sent.push(r)
      const got = await api.saveProject({ ...plain(p), version, editorRev: r })
      version = got.version
      savedProject = p
    }
    retry = 0
    if (isDirty()) set({ save: 'waiting' }); else { set({ save: 'saved', saveError: null }); clearTimeout(draftTimer); draftTimer = 0; dropDraft(get().project.id) }
  } catch (e) {
    const err = e as ApiError
    if (err.status === 409) await clash(p)
    else if (err.status === 404 && p.id) {
      // Somebody deleted the project. The work on screen is kept as a new one.
      set({ project: { ...get().project, id: '', version: 0 } }); savedProject = null
      toast('This project was deleted elsewhere. Your version is saved as a new project.')
    } else {
      const off = err.status === 0 || err.status >= 500 || err.status === undefined
      set({ save: off ? 'offline' : 'error', saveError: err.message })
      retry = Math.min(retry + 1, 6)
      timer = window.setTimeout(saveNow, off ? 700 * retry : 8000)
    }
  } finally { running = false }
  if (isDirty() && get().save === 'waiting') timer = window.setTimeout(saveNow, 300)
}

/** The server has another version than the one we know. */
async function clash(p: Project) {
  const theirs = await api.project(p.id).catch(() => null)
  if (!theirs) { set({ save: 'offline' }); timer = window.setTimeout(saveNow, 1500); return }
  if (theirs.editorRev && sent.includes(theirs.editorRev)) { version = theirs.version; set({ save: 'waiting' }); return }   // our own save, whose answer got lost
  set({ save: 'conflict' })
}
export async function resolveClash(how: 'mine' | 'theirs' | 'copy') {
  const p = get().project
  if (how === 'copy') { set({ project: { ...p, id: '', version: 0, name: `${p.name} (copy)` }, save: 'waiting' }); savedProject = null; await saveNow(); return }
  const theirs = await api.project(p.id)
  version = theirs.version
  if (how === 'theirs') { await loadMedia(); take(theirs); return }
  set({ save: 'waiting' }); await saveNow()
}

/** Puts a project from the server on screen. */
function take(p: Project) {
  version = p.version
  const media = get().media
  p = usable(p, (id) => media[id])
  const n = normalize({ ...blank(), ...plain(p), overlays: p.overlays ?? [], shapes: p.shapes ?? [], effects: p.effects ?? [], markers: p.markers ?? [], tracks: p.tracks ?? {} })
  savedProject = n; rev = p.editorRev ?? ''; sent = []
  dropDraft(p.id)
  set({ project: n, past: [], future: [], sel: [], cut: null, gap: null, save: 'saved', saveError: null, editing: null, cropping: null })
}

export async function start() {
  const id = new URLSearchParams(location.search).get('project') ?? ''
  const player = new Player(get().project)
  live.player = player
  player.onState(() => set({ playing: player.playing, buffering: player.buffering, rate: player.rate }))
  const { prefs } = get()
  Object.assign(player, { volume: prefs.volume, muted: prefs.muted, scrubSound: prefs.scrubSound })
  const engine = player.init()
  api.info().then((i) => set({ transcribe: i.transcribe })).catch(() => {})
  try {
    const [media, p] = await Promise.all([api.media(), id ? api.project(id) : null])
    set({ media: Object.fromEntries(media.map((m) => [m.id, m])) })
    const d = readDraft(id)
    if (p) {
      take(p)
      localStorage.setItem('kerf:last', p.id)
      if (d && d.rev !== p.editorRev) {
        const own = d.base === p.version || (p.editorRev && d.sent.includes(p.editorRev))
        const restore = () => { set({ project: { ...d.project, id: p.id }, past: [{ project: get().project, sel: [], label: 'Restore unsaved work', at: 0 }], ready: true }); rev = d.rev; changed() }
        if (own) { set({ ready: true }); restore() } else toast('There is unsaved work from another window.', 'info', { label: 'Use it', run: restore })
      }
    } else if (d && (d.project.clips.length || d.project.audio.length || d.project.titles.length || d.project.bin?.length)) { set({ project: { ...d.project, id: '' }, ready: true }); savedProject = null; changed() } else { savedProject = get().project; set({ save: 'new' }) }
  } catch (e) {
    const err = e as ApiError
    set({ missing: err.status === 404 ? 'This project does not exist. It may have been deleted.' : err.message })
  }
  await engine
  set({ ready: true })
  feed()
  useStore.subscribe((s, o) => {
    if (s.project !== o.project || s.media !== o.media || s.source !== o.source || s.cropping !== o.cropping) feed()
    if (s.project !== o.project && isDirty()) changed()
    if (s.loop !== o.loop) player.loop = s.loop
    if (s.range !== o.range) player.range = s.range
    if (s.editing !== o.editing) { player.skipTitle = s.editing; player.redraw() }
    if (s.prefs !== o.prefs) { player.volume = s.prefs.volume; player.muted = s.prefs.muted; player.scrubSound = s.prefs.scrubSound; player.applyVolume() }
  })
  if (isDirty() && get().project.id) saveNow()
  window.addEventListener('pagehide', leave)
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') leave(); else refresh() })
  window.addEventListener('online', () => saveNow())
  window.addEventListener('focus', refresh)
  watchPreparation()
}
/** Hands the project to the player, or the file that is being looked at. */
let before = 0
function feed() {
  const s = get(), { player } = live
  if (s.source) {
    const m = s.media[s.source.id]
    if (!m) return
    const still = m.type === 'image', out = still ? 5 : m.duration ?? 0
    if (player.project.id !== `source:${m.id}`) {
      if (!player.project.id.startsWith('source:')) before = player.time
      if (player.playing) player.pause()
      const base = { id: 's', mediaId: m.id, start: 0, in: 0, out, volume: 1, fadeIn: 0, fadeOut: 0 }
      player.setProject({ ...blank(), id: `source:${m.id}`, width: m.width ?? 1920, height: m.height ?? 1080, fps: m.fps && m.fps <= 120 ? m.fps : 30, clips: m.type === 'audio' ? [] : [base], audio: m.type === 'audio' ? [base] : [] }, s.media)
      player.seek(0, true)
    } else player.setProject(player.project, s.media)
    return
  }
  const p = s.cropping ? patch(s.project, [s.cropping], (i) => ({ ...i, crop: undefined })) : s.project
  const back = player.project.id.startsWith('source:')
  if (back && player.playing) player.pause()
  player.setProject(p, s.media)
  if (back) player.seek(before, true)
}

/** Last chance to save when the page goes away. */
function leave() {
  writeDraft()
  const p = get().project
  if (!isDirty() || !p.id || running || get().save === 'conflict') return
  const body = JSON.stringify({ ...plain(p), version, editorRev: rev })
  if (body.length > 60_000) return                       // browsers refuse more here; the draft is kept instead
  sent.push(rev)
  writeDraft()
  fetch(`/api/projects/${p.id}`, { method: 'PUT', body, headers: { 'content-type': 'application/json' }, keepalive: true }).then((r) => { if (r.ok) { version++; if (get().project === p) { savedProject = p; dropDraft(p.id); set({ save: 'saved' }) } } }, () => {})
}
/** Shows changes that were made in another window, if there is nothing of our own to lose. */
async function refresh() {
  const p = get().project
  if (!p.id || isDirty() || running) return
  const now = await api.project(p.id).catch(() => null)
  if (now && now.version !== version && !isDirty() && !running && get().project.id === now.id) { const t = live.player.time; await loadMedia(); take(now); live.player.seek(t, true); toast('Updated with changes from another window.') }
}

export async function loadMedia() { const media = await api.media(); set({ media: Object.fromEntries(media.map((m) => [m.id, m])) }) }

/** Leaves the page for another project, but never before everything is saved. */
export async function openProject(id: string) { await flush(); location.href = id ? `/?project=${id}` : '/' }
export async function flush() { for (let i = 0; i < 40 && isDirty() && get().save !== 'conflict'; i++) { await saveNow(); if (isDirty()) await new Promise((r) => setTimeout(r, 100)) } writeDraft() }
/** Makes sure the project exists on the server. */
export async function ensureSaved(): Promise<string> {
  if (!get().project.id) { creating ??= (async () => { savedProject = null; await saveNow() })().finally(() => { creating = null }); await creating }
  await flush()
  if (get().save === 'conflict') throw new Error('This project was changed in another window. Decide first which version to keep.')
  if (isDirty() || !get().project.id) throw new Error('The project could not be saved yet.')
  return get().project.id
}

// ---------------------------------------------------------------- media

const known = /^(video|audio|image)\//
let slots = 3
const waiting: (() => void)[] = []
/** Uploads files and puts them into the library of this project. */
export async function importFiles(files: File[], after?: (m: MediaItem, index: number) => void): Promise<MediaItem[]> {
  const good = files.filter((f) => f.size > 0 && !/^\./.test(f.name) && (known.test(f.type) || /\.\w{2,5}$/.test(f.name)))
  if (!good.length) { if (files.length) toast('These files cannot be used.', 'error'); return [] }
  const jobs = good.map((f) => { const stop = new AbortController(); return { f, stop, u: { id: uid(), name: f.name, size: f.size, progress: 0, stop: () => stop.abort() } } })
  set({ uploads: [...get().uploads, ...jobs.map((j) => j.u)] })
  const change = (id: string, x: object) => set({ uploads: get().uploads.map((u) => (u.id === id ? { ...u, ...x } : u)) })
  const done: (MediaItem | null)[] = await Promise.all(jobs.map(async ({ f, stop, u }, i) => {
    if (slots <= 0) await new Promise<void>((r) => waiting.push(r)); else slots--
    try {
      if (stop.signal.aborted) throw new DOMException('Stopped', 'AbortError')
      let m: MediaItem | null = null
      for (let n = 0; !m; n++) try { m = await upload(f, f.name, (p) => change(u.id, { progress: p }), stop.signal) } catch (e) {
        if (n >= 3 || !(e instanceof ApiError) || (e.status !== 0 && e.status < 502)) throw e
        await new Promise((r) => setTimeout(r, 900 * (n + 1)))
      }
      addMedia(m)
      after?.(m, i)
      set({ uploads: get().uploads.filter((x) => x.id !== u.id) })
      return m
    } catch (e) {
      if ((e as Error).name === 'AbortError') set({ uploads: get().uploads.filter((x) => x.id !== u.id) })
      else { change(u.id, { error: (e as Error).message, stop: undefined }); setTimeout(() => set({ uploads: get().uploads.filter((x) => x.id !== u.id) }), 12_000) }
      return null
    } finally { const next = waiting.shift(); if (next) next(); else slots++ }
  }))
  watchPreparation()
  return done.filter((m) => m !== null)
}
export function addMedia(m: MediaItem) {
  const s = get()
  // Adding a file is not an edit: undo must not take it away again.
  set({ media: { ...s.media, [m.id]: m }, project: { ...s.project, bin: [...(s.project.bin ?? []).filter((x) => x !== m.id), m.id] } })
}

let watching = 0
/** Follows the background work on new files until previews and sound waves are done. */
function watchPreparation() {
  clearTimeout(watching)
  const open = Object.values(get().media).filter((m) => m.prep && (!m.prep.audio || m.prep.preview < 1))
  if (!open.length) return
  watching = window.setTimeout(async () => {
    const now = await Promise.all(open.slice(0, 12).map((m) => api.mediaItem(m.id).catch(() => null)))
    const media = { ...get().media }
    let ch = false
    for (const m of now) if (m && media[m.id] && JSON.stringify(media[m.id].prep) !== JSON.stringify(m.prep)) { media[m.id] = { ...media[m.id], prep: m.prep }; ch = true }
    if (ch) set({ media })
    watchPreparation()
  }, 900)
}
export { dismiss }
