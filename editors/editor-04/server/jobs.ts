import { fork, type ChildProcess } from 'node:child_process'
import fs from 'node:fs'
import fsp from 'node:fs/promises'
import path from 'node:path'
import { Worker } from 'node:worker_threads'
import { RATE } from '../shared/audio.ts'
import { projectDuration } from '../shared/time.ts'
import type { Project } from '../shared/types.ts'
import { dirs, MODELS, ROOT } from './config.ts'
import { newId, type MediaRow } from './db.ts'
import { mediaOf, render } from './exports.ts'
import { runTool } from './ff.ts'
import { ensureSound } from './media.ts'
import { pcmPath, sourcePath } from './source.ts'

/** Short helpers for the editor. They live in memory: nothing is lost if one is started again. */
export interface JobState { id: string; status: 'running' | 'done' | 'failed'; progress: number; result?: unknown; error?: string }
const jobs = new Map<string, JobState & { stop: AbortController }>()

export const getJob = (id: string): JobState | undefined => { const j = jobs.get(id); if (!j) return undefined; const { stop, ...rest } = j; void stop; return rest }
export function stopJob(id: string) { jobs.get(id)?.stop.abort() }
function begin(f: (j: JobState, signal: AbortSignal) => Promise<unknown>): JobState {
  const j = { id: newId(), status: 'running' as JobState['status'], progress: 0, stop: new AbortController() } as JobState & { stop: AbortController }
  jobs.set(j.id, j)
  f(j, j.stop.signal).then((r) => { j.result = r; j.progress = 1; j.status = 'done' }, (e: Error) => { j.error = e.message; j.status = 'failed' }).finally(() => { setTimeout(() => jobs.delete(j.id), 30 * 60_000).unref() })
  return getJob(j.id) as JobState
}

export async function analyze<T>(m: MediaRow, task: 'loudness' | 'beats', from: number, to: number): Promise<T> {
  await ensureSound(m)
  return new Promise((ok, no) => {
    const w = new Worker(path.join(ROOT, 'server/analyze-worker.ts'), { workerData: { task, file: pcmPath(m.id), from, to } })
    w.once('message', ok); w.once('error', no)
  })
}

export const scenes = (m: MediaRow, threshold: number) => begin(async (j, signal) => {
  const cuts: number[] = [], dur = m.duration as number
  let left = ''
  await runTool('ffmpeg', ['-v', 'error', '-nostdin', '-i', sourcePath(m), '-map', `0:${m.internal.video}`, '-an', '-vf', `scale=320:-2:flags=fast_bilinear,scdet=threshold=${threshold}:sc_pass=0,metadata=mode=print:file=-`, '-f', 'null', '-'], {
    signal,
    onData(b) {
      const lines = (left + b.toString()).split('\n')
      left = lines.pop() as string
      for (const l of lines) {
        const t = /pts_time:([\d.]+)/.exec(l); if (t) j.progress = Math.min(0.99, Number(t[1]) / dur)
        const c = /lavfi\.scd\.time[=:]\s*([\d.]+)/.exec(l); if (c) cuts.push(Number(c[1]))
      }
    },
  })
  return cuts.filter((t, i) => t > 0.2 && t < dur - 0.2 && (i === 0 || t - cuts[i - 1] > 0.2))
})

export const canTranscribe = () => fs.existsSync(path.join(MODELS, 'whisper', 'config.json')) && fs.existsSync(path.join(MODELS, 'whisper', 'onnx', 'decoder_model_merged_quantized.onnx'))
let speech: ChildProcess | null = null, line: Promise<unknown> = Promise.resolve(), rest: NodeJS.Timeout | undefined

/** Writes down what is said in the edit, with the time of every word. */
export const transcribe = (p: Project, language: string) => begin((j, signal) => {
  const next = line.then(async () => {
    if (signal.aborted) throw new Error('Stopped.')
    // Only voices: music and sounds that dip under speech are left out.
    const only: Project = { ...p, audio: p.audio.filter((a) => a.role !== 'music' && a.role !== 'sfx' && !a.duck) }
    const rows = mediaOf(only), dur = projectDuration(only), id = newId()
    const a = path.join(dirs.tmp, `${id}.m4a`), b = path.join(dirs.tmp, `${id}.f32`)
    try {
      await Promise.all(rows.map(ensureSound))
      await render({ kind: 'sound', project: only, media: rows, from: 0, samples: Math.max(RATE, Math.ceil(dur * RATE)), out: a }, `speech-${id}`)
      await runTool('ffmpeg', ['-v', 'error', '-i', a, '-ac', '1', '-ar', '16000', '-f', 'f32le', '-y', b], { signal })
      j.progress = 0.05
      return await new Promise((ok, no) => {
        clearTimeout(rest)
        speech ??= fork(path.join(ROOT, 'server/speech-worker.ts'), [], { stdio: ['ignore', 'ignore', 'ignore', 'ipc'], execArgv: ['--disable-warning=ExperimentalWarning'] })
        const c = speech
        const clean = () => { c.off('message', hear); c.off('exit', gone); signal.removeEventListener('abort', halt); rest = setTimeout(() => { speech?.kill(); speech = null }, 120_000); rest.unref() }
        const hear = (m: any) => { if (m.progress) j.progress = 0.05 + m.progress * 0.94; else { clean(); if (m.error) no(new Error(m.error)); else ok(m.words) } }
        const gone = () => { speech = null; clean(); no(new Error(signal.aborted ? 'Stopped.' : 'Speech recognition stopped unexpectedly.')) }
        const halt = () => c.kill('SIGKILL')
        c.on('message', hear); c.on('exit', gone); signal.addEventListener('abort', halt)
        c.send({ file: b, language })
      })
    } finally { await fsp.rm(a, { force: true }); await fsp.rm(b, { force: true }) }
  })
  line = next.catch(() => {})
  return next
})
export function closeJobs() { speech?.kill('SIGKILL') }
