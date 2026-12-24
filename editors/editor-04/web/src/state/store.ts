import { create } from 'zustand'
import type { MediaItem, Project } from '../../../shared/types.ts'
import { validateProject } from '../../../shared/validate.ts'
import type { Player } from '../engine/player.ts'
import { find, lists, tidy } from '../model/ops.ts'

export interface Snapshot { project: Project; sel: string[]; label: string; at: number; key?: string }
export interface Upload { id: string; name: string; size: number; progress: number; error?: string; stop?: () => void }
export interface Toast { id: number; text: string; kind: 'info' | 'error' | 'good'; action?: { label: string; run: () => void } }
export type SaveState = 'new' | 'saved' | 'waiting' | 'saving' | 'offline' | 'conflict' | 'error'
export type Tool = 'select' | 'blade' | 'trim'
export type Panel = 'media' | 'text' | 'captions' | 'elements' | 'transitions' | 'looks' | 'sound' | 'markers'
export type Dialog = null | 'export' | 'projects' | 'keys' | 'history' | 'record' | 'project'

export interface Prefs {
  magnetic: boolean; linked: boolean; snapping: boolean; skimming: boolean; scrubSound: boolean
  volume: number; muted: boolean; lanes: number; guides: 'none' | 'thirds' | 'safe' | 'vertical'
  left: number; right: number; bottom: number; transition: string; transitionTime: number; stillTime: number; allMedia: boolean; language: string
}
const PREFS: Prefs = { magnetic: true, linked: true, snapping: true, skimming: false, scrubSound: true, volume: 1, muted: false, lanes: 1, guides: 'none', left: 348, right: 308, bottom: 344, transition: 'dissolve', transitionTime: 0.6, stillTime: 4, allMedia: false, language: 'en' }
function loadPrefs(): Prefs { try { return { ...PREFS, ...JSON.parse(localStorage.getItem('kerf:prefs') ?? '{}') } } catch { return PREFS } }

export interface State {
  project: Project
  media: Record<string, MediaItem>
  ready: boolean
  missing: string | null                // why the project could not be opened
  sel: string[]
  cut: string | null                    // the clip whose transition is selected
  gap: number | null                    // a selected gap on the main track (time inside it)
  past: Snapshot[]
  future: Snapshot[]
  save: SaveState
  saveError: string | null
  uploads: Upload[]
  toasts: Toast[]
  tool: Tool
  panel: Panel
  dialog: Dialog
  playing: boolean
  buffering: boolean
  rate: number
  loop: boolean
  range: { from: number | null; to: number | null }
  editing: string | null                // the title that is being typed into
  cropping: string | null
  source: { id: string; from: number; to: number } | null
  transcribe: boolean
  busy: { text: string; progress: number | null; stop?: () => void } | null
  prefs: Prefs
}

export const blank = (o: Partial<Project> = {}): Project => ({ id: '', version: 0, name: 'Untitled video', width: 1920, height: 1080, fps: 30, clips: [], audio: [], titles: [], overlays: [], shapes: [], effects: [], markers: [], tracks: {}, bin: [], ...o })

export const useStore = create<State>()(() => ({
  project: blank(), media: {}, ready: false, missing: null, sel: [], cut: null, gap: null, past: [], future: [], save: 'new', saveError: null, uploads: [], toasts: [],
  tool: 'select', panel: 'media', dialog: null, playing: false, buffering: false, rate: 1, loop: false, range: { from: null, to: null }, editing: null, cropping: null, source: null, transcribe: false, busy: null, prefs: loadPrefs(),
}))
export const get = useStore.getState
export const set = useStore.setState

export const live: { player: Player } = { player: null as unknown as Player }

export function setPref<K extends keyof Prefs>(k: K, v: Prefs[K]) {
  const prefs = { ...get().prefs, [k]: v }
  set({ prefs })
  try { localStorage.setItem('kerf:prefs', JSON.stringify(prefs)) } catch { /* private window */ }
}

let toastId = 1
export function toast(text: string, kind: Toast['kind'] = 'info', action?: Toast['action']) {
  const id = toastId++
  set({ toasts: [...get().toasts.filter((t) => t.text !== text).slice(-3), { id, text, kind, action }] })
  setTimeout(() => dismiss(id), action ? 9000 : kind === 'error' ? 7000 : 3200)
  return id
}
export const dismiss = (id: number) => set({ toasts: get().toasts.filter((t) => t.id !== id) })

// ---------------------------------------------------------------- changes

const LIMIT = 400
const alive = (p: Project, sel: string[]) => { const ids = new Set(lists(p).flatMap(([, l]) => l.map((x) => x.id))); return sel.every((id) => ids.has(id)) ? sel : sel.filter((id) => ids.has(id)) }

/** Refuses a change the server would refuse, so saving can never get stuck. */
function check(p: Project): string | null {
  const m = get().media
  return validateProject({ ...p, name: p.name || 'Untitled video' }, (id) => m[id], true)
}

export interface EditOptions { key?: string; select?: string[] }
/** Every change to the project goes through here, so every change can be undone. */
export function edit(label: string, f: (p: Project) => Project, o: EditOptions = {}): boolean {
  const s = get()
  let next = f(s.project)
  if (next === s.project) { if (o.select) set({ sel: o.select, cut: null, gap: null }); return false }
  next = tidy(next)
  const bad = check(next)
  if (bad) { console.warn('refused', label, bad); toast(`That does not work here: ${bad}`, 'error'); return false }
  const last = s.past[s.past.length - 1], now = Date.now()
  const merge = o.key !== undefined && last?.key === o.key && now - last.at < 1500 && !s.future.length
  const past = merge ? [...s.past.slice(0, -1), { ...last, at: now }] : [...s.past.slice(-LIMIT), { project: s.project, sel: s.sel, label, at: now, key: o.key }]
  set({ project: next, past, future: [], sel: alive(next, o.select ?? s.sel), cut: o.select ? null : s.cut && next.clips.some((c) => c.id === s.cut && c.transition) ? s.cut : null, gap: null })
  return true
}

export interface Gesture { base: Project; update(f: (p: Project) => Project): void; commit(label: string, select?: string[]): void; cancel(): void; moved: boolean }
/** A drag: shown at once, but one single step in the history. */
export function gesture(): Gesture {
  const base = get().project, sel = get().sel
  let open = true
  // The project may get its id, or new files, while something is being dragged.
  const same = (n: Project) => { const p = get().project; return n.id === p.id && n.bin === p.bin ? n : { ...n, id: p.id, bin: p.bin } }
  const g: Gesture = {
    base, moved: false,
    update(f) { if (!open) return; const n = same(f(base)); if (n !== get().project) { g.moved = true; set({ project: n }) } },
    commit(label, select) {
      if (!open) return
      open = false
      const now = get().project
      if (now === base) { if (select) set({ sel: select }); return }
      const n = tidy(now), bad = check(n)
      if (bad) { console.warn('refused', label, bad); set({ project: base, sel }); toast(`That does not work here: ${bad}`, 'error'); return }
      set({ project: n, past: [...get().past.slice(-LIMIT), { project: base, sel, label, at: Date.now() }], future: [], sel: alive(n, select ?? get().sel) })
    },
    cancel() { if (open) { open = false; set({ project: same(base), sel }) } },
  }
  return g
}

export function undo() {
  const s = get(), last = s.past[s.past.length - 1]
  if (!last) return
  set({ project: { ...last.project, id: s.project.id, version: s.project.version, bin: s.project.bin }, sel: last.sel, cut: null, gap: null, editing: null, cropping: null, past: s.past.slice(0, -1), future: [...s.future, { project: s.project, sel: s.sel, label: last.label, at: 0 }] })
}
export function redo() {
  const s = get(), next = s.future[s.future.length - 1]
  if (!next) return
  set({ project: { ...next.project, id: s.project.id, version: s.project.version, bin: s.project.bin }, sel: next.sel, cut: null, gap: null, editing: null, cropping: null, future: s.future.slice(0, -1), past: [...s.past, { project: s.project, sel: s.sel, label: next.label, at: 0 }] })
}

export const select = (ids: string[]) => { const s = get(); if (s.sel.length !== ids.length || s.sel.some((x, i) => x !== ids[i]) || s.cut || s.gap !== null) set({ sel: ids, cut: null, gap: null, cropping: null }) }
/** The ids together with everything they are grouped with. */
export function withGroup(p: Project, ids: string[]): string[] {
  const groups = new Set(ids.map((id) => (find(p, id)?.item as { group?: string } | undefined)?.group).filter(Boolean))
  if (!groups.size) return ids
  const out = new Set(ids)
  for (const [, l] of lists(p)) for (const x of l) if (groups.has((x as { group?: string }).group)) out.add(x.id)
  return [...out]
}
