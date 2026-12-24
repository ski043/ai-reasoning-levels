import { fork, type ChildProcess } from 'node:child_process'
import fs from 'node:fs'
import fsp from 'node:fs/promises'
import path from 'node:path'
import { RATE } from '../shared/audio.ts'
import { exactFps, frameCount, projectDuration, timescale } from '../shared/time.ts'
import type { ExportInfo, ExportOptions, Project } from '../shared/types.ts'
import { usedMedia } from '../shared/validate.ts'
import { CORES, dirs, PIECE_SECONDS, RENDERERS, ROOT } from './config.ts'
import { exportsDb, media, type ExportRow, type MediaRow } from './db.ts'
import { runTool } from './ff.ts'
import { collectGarbage, ensureSound } from './media.ts'
import type { Job, Reply } from './render-worker.ts'

// ---------------------------------------------------------------- workers

interface Task { job: Job; owner: string; onFrames?: (n: number) => void; ok: () => void; no: (e: Error) => void; tries: number }
interface Worker { proc: ChildProcess; task: Task | null; idle?: NodeJS.Timeout }

const workers: Worker[] = []
const lanes = new Map<string, Task[]>()          // waiting tasks of each owner, served in turn
let turn = 0, closing = false

function nextTask(): Task | undefined {
  const first = lanes.get('still')
  if (first?.length) return first.shift()
  const owners = [...lanes.keys()].filter((k) => lanes.get(k)?.length)
  return owners.length ? lanes.get(owners[turn++ % owners.length])?.shift() : undefined
}

function pump() {
  if (closing) return
  while (true) {
    let w = workers.find((x) => !x.task)
    const waiting = [...lanes.values()].some((l) => l.length)
    if (!waiting) return
    if (!w) { if (workers.length >= RENDERERS) return; w = spawnWorker() }
    const t = nextTask() as Task
    clearTimeout(w.idle)
    w.task = t
    w.proc.send(t.job)
  }
}

function spawnWorker(): Worker {
  const proc = fork(path.join(ROOT, 'server/render-worker.ts'), [], { stdio: ['ignore', 'ignore', 'inherit', 'ipc'], execArgv: ['--disable-warning=ExperimentalWarning'] })
  const w: Worker = { proc, task: null }
  workers.push(w)
  proc.on('message', (m: Reply) => {
    const t = w.task
    if (!t) return
    if ('frames' in m) { t.onFrames?.(m.frames); return }
    w.task = null
    w.idle = setTimeout(() => proc.kill(), 60_000)
    w.idle.unref()
    if ('done' in m) t.ok(); else t.no(new Error(m.error))
    pump()
  })
  const gone = () => {
    const i = workers.indexOf(w)
    if (i < 0) return
    workers.splice(i, 1)
    clearTimeout(w.idle)
    const t = w.task
    w.task = null
    if (t && !closing) {
      if (t.tries++ < 2 && lanes.has(t.owner)) lanes.get(t.owner)?.unshift(t); else t.no(new Error('The renderer stopped unexpectedly.'))
      pump()
    }
  }
  proc.on('exit', gone); proc.on('error', gone)
  return w
}

export function render(job: Job, owner: string, onFrames?: (n: number) => void): Promise<void> {
  return new Promise((ok, no) => {
    const l = lanes.get(owner) ?? []
    lanes.set(owner, l)
    l.push({ job, owner, onFrames, ok, no, tries: 0 })
    pump()
  })
}
/** Drops everything an owner waits for and stops its running work. */
function stopOwner(owner: string) {
  const l = lanes.get(owner)
  lanes.delete(owner)
  for (const t of l ?? []) t.no(new Error('cancelled'))
  for (const w of workers) if (w.task?.owner === owner) { const t = w.task; w.task = null; w.proc.kill('SIGKILL'); t.no(new Error('cancelled')) }
}
export function closeWorkers() { closing = true; for (const w of workers) w.proc.kill('SIGKILL') }

// ---------------------------------------------------------------- exports

const MAX_ACTIVE = 4
interface Run { stop: boolean; progress: number; since: number; from: number }
const runs = new Map<string, Run>()
const folder = (id: string) => path.join(dirs.exports, id)
export const exportFile = (id: string) => path.join(folder(id), 'video.mp4')

export function mediaOf(p: Project): MediaRow[] {
  return [...usedMedia(p)].map((id) => media.any(id)).filter((m): m is MediaRow => !!m)
}

export function sizeOf(p: Project, height?: number): [number, number] {
  if (!height || height === p.height) return [p.width, p.height]
  const e = (n: number) => Math.max(16, Math.round(n / 2) * 2)
  return [e((p.width * height) / p.height), e(height)]
}
function rangeOf(p: Project, o: ExportOptions): { from: number; frames: number } {
  const total = frameCount(projectDuration(p), p.fps), fps = exactFps(p.fps)
  const from = Math.min(Math.max(0, Math.round((o.from ?? 0) * fps)), Math.max(0, total - 1))
  const to = o.to === undefined ? total : Math.min(total, Math.max(from + 1, Math.round(o.to * fps)))
  return { from, frames: to - from }
}

export function exportInfo(r: ExportRow): ExportInfo {
  const run = runs.get(r.id), progress = r.status === 'done' ? 1 : Math.max(r.progress, run?.progress ?? 0)
  const spent = run ? (Date.now() - run.since) / 1000 : 0, made = run ? progress - run.from : 0
  const [width, height] = sizeOf(r.project, r.options.height), { frames } = rangeOf(r.project, r.options)
  return {
    id: r.id, projectId: r.projectId, status: r.status, progress: Math.min(1, progress), error: r.error,
    name: r.project.name, createdAt: r.createdAt, finishedAt: r.finishedAt, size: r.size, options: r.options,
    eta: r.status === 'running' && made > 0.02 && spent > 1 ? Math.round((spent / made) * (1 - progress)) : null,
    width, height, duration: frames / exactFps(r.project.fps),
  }
}

export function startExport(p: Project, o: ExportOptions): ExportRow { const r = exportsDb.create(p, o); schedule(); return r }

export function schedule() {
  if (closing) return
  for (const r of exportsDb.open()) {
    if (runs.size >= MAX_ACTIVE) return
    if (runs.has(r.id)) continue
    const run: Run = { stop: false, progress: r.progress, since: Date.now(), from: r.progress }
    runs.set(r.id, run)
    exportsDb.set(r.id, 'running', r.progress)
    work(r, run).catch((e: Error) => {
      if (run.stop || closing) return
      const full = /ENOSPC|No space left/i.test(e.message)
      exportsDb.set(r.id, 'failed', run.progress, full ? 'The disk is full.' : `The export failed. ${e.message}`)
      stopOwner(r.id)
      fsp.rm(folder(r.id), { recursive: true, force: true }).catch(() => {})
    }).finally(() => { runs.delete(r.id); lanes.delete(r.id); if (!closing) { schedule(); collectGarbage().catch(() => {}) } })
  }
}

async function work(r: ExportRow, run: Run) {
  const p = r.project, dir = folder(r.id), rows = mediaOf(p), [W, H] = sizeOf(p, r.options.height)
  await fsp.mkdir(dir, { recursive: true })
  const { from, frames } = rangeOf(p, r.options), fps = exactFps(p.fps)
  if (!frames) throw new Error('There is nothing in this project.')
  const per = Math.max(1, Math.round(PIECE_SECONDS * fps)), count = Math.ceil(frames / per)
  const file = (i: number) => path.join(dir, `piece-${String(i).padStart(5, '0')}.mp4`)
  const soundFile = path.join(dir, 'sound.m4a')
  const made = new Array<number>(count).fill(0)
  let soundDone = 0, saved = Date.now()
  const report = (now = false) => {
    const v = Math.min(0.99, (made.reduce((a, b) => a + b, 0) / frames) * 0.95 + soundDone * 0.02)
    // People only ever see progress that is also saved, so it cannot go back after a restart.
    if (v > run.progress && (now || Date.now() - saved > 250)) { saved = Date.now(); if (exportsDb.set(r.id, 'running', v)) run.progress = v }
  }

  await Promise.all(rows.map(ensureSound))
  if (run.stop) return
  const tasks: Promise<void>[] = []
  if (fs.existsSync(soundFile)) soundDone = 1
  else {
    const part = path.join(dir, 'sound.part')
    const start = Math.round((from / fps) * RATE), samples = Math.round((frames / fps) * RATE)
    tasks.push(render({ kind: 'sound', project: p, media: rows, from: start, samples, out: part }, r.id).then(() => fsp.rename(part, soundFile)).then(() => { soundDone = 1; report() }))
  }
  for (let i = 0; i < count; i++) {
    const n = Math.min(per, frames - i * per)
    if (fs.existsSync(file(i))) { made[i] = n; continue }        // finished before the server stopped
    const part = path.join(dir, `piece-${i}.part`)
    tasks.push(render({ kind: 'piece', project: p, media: rows, from: from + i * per, count: n, out: part, options: r.options, W, H, threads: Math.max(2, Math.ceil(CORES / Math.min(RENDERERS, count))) }, r.id, (f) => { made[i] = f; report() })
      .then(() => fsp.rename(part, file(i))).then(() => { made[i] = n; report(true) }))
  }
  report()
  for (const t of tasks) t.catch(() => {})
  await Promise.all(tasks)
  if (run.stop) return

  const list = path.join(dir, 'pieces.txt'), part = path.join(dir, 'video.part')
  await fsp.writeFile(list, Array.from({ length: count }, (_, i) => `file '${path.basename(file(i))}'\n`).join(''))
  await runTool('ffmpeg', ['-v', 'error', '-nostdin', '-f', 'concat', '-safe', '0', '-i', list, '-i', soundFile, '-map', '0:v:0', '-map', '1:a:0', '-c', 'copy', '-movflags', '+faststart', '-metadata', `title=${p.name.slice(0, 200)}`, '-video_track_timescale', String(timescale(p.fps)), '-f', 'mp4', '-y', part])
  if (run.stop) return
  const f = await fsp.open(part, 'r+'); try { await f.sync() } finally { await f.close() }
  await fsp.rename(part, exportFile(r.id))
  const { size } = await fsp.stat(exportFile(r.id))
  if (!exportsDb.set(r.id, 'done', 1, null, size)) return
  for (const x of await fsp.readdir(dir)) if (x !== 'video.mp4') await fsp.rm(path.join(dir, x), { force: true }).catch(() => {})
}

/** Returns false if the export has already ended. */
export function cancelExport(id: string): boolean {
  const run = runs.get(id)
  if (!exportsDb.set(id, 'cancelled', run?.progress ?? 0)) return false
  if (run) run.stop = true
  stopOwner(id)
  setTimeout(() => fsp.rm(folder(id), { recursive: true, force: true }).catch(() => {}), 150)
  collectGarbage().catch(() => {})
  return true
}

/** Goes on with exports that a stop interrupted, and removes folders nobody knows. */
export async function resumeExports() {
  for (const d of await fsp.readdir(dirs.exports)) {
    const r = exportsDb.get(d)
    if (!r || r.status === 'cancelled' || r.status === 'failed') await fsp.rm(folder(d), { recursive: true, force: true }).catch(() => {})
    else if (r.status !== 'done') for (const f of await fsp.readdir(folder(d))) if (f.endsWith('.part')) await fsp.rm(path.join(folder(d), f), { force: true })
  }
  schedule()
}
