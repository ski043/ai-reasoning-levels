import { existsSync, mkdtempSync, renameSync } from 'node:fs'
import { open, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { exportsDir, finishJob, moviePath, recordProgress, sync, takeJob, work } from './store.mjs'

const active = new Map()
let stopping = false

async function runJob(job, signal) {
  const { id } = job
  let directory
  try {
    // The previous process may have stopped after rename and before updating SQL.
    if (!existsSync(moviePath(id))) {
      directory = mkdtempSync(join(work, 'studio-'))
      const output = join(directory, 'render.mp4')
      let lastUpdate = 0
      function onProgress(progress) {
        if (signal.aborted || !Number.isFinite(progress) || Date.now() - lastUpdate < 100) return
        recordProgress(id, Math.min(0.999, Math.max(0, progress)))
        lastUpdate = Date.now()
      }
      const { render } = await import('./render.mjs')
      if (signal.aborted) return
      await render({ ...job, output, signal, onProgress })
      if (signal.aborted) return
      // A large movie may take time to flush. Keep serving previews and
      // cancellation requests while waiting for the durable write.
      const file = await open(output, 'r')
      try {
        await file.sync()
      } finally {
        await file.close()
      }
      if (signal.aborted) return
      renameSync(output, moviePath(id))
      sync(exportsDir)
    }
    finishJob(id, 'done')
  } catch (err) {
    if (signal.aborted) return
    console.error('Export error', id, err)
    const message =
      err.cause && err.message
        ? err.message
        : 'The video could not be rendered. Check your sources and try again.'
    finishJob(id, 'failed', message)
  } finally {
    if (directory) await rm(directory, { recursive: true, force: true })
  }
}

export function pump() {
  while (!stopping && active.size < 2) {
    const job = takeJob()
    if (!job) break
    const controller = new AbortController()
    active.set(job.id, controller)
    runJob(job, controller.signal)
      .catch((err) => console.error('Could not finalize export', job.id, err))
      .finally(() => {
        active.delete(job.id)
        setImmediate(pump)
      })
  }
}

export function cancelJob(id) {
  finishJob(id, 'cancelled')
  active.get(id)?.abort()
}

export function stopJobs() {
  // Leave running rows intact so they will be retried on restart.
  stopping = true
  for (const controller of active.values()) controller.abort()
}
