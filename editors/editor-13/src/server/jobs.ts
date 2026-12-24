import { type ChildProcess, fork } from 'node:child_process'
import { rmSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { Storage, output, publish, scratch, tempOutput } from './storage'

export class Jobs {
  running = new Map<string, ChildProcess>()
  stopping = false
  constructor(public db: Storage) {}
  schedule() {
    if (this.stopping) return
    while (this.running.size < 2) {
      const job = this.db.next()
      if (!job) return
      const { id } = job
      const worker = fork(fileURLToPath(new URL('./render.mjs', import.meta.url)), [], {
        stdio: ['ignore', 'ignore', 'inherit', 'ipc'],
      })
      this.running.set(id, worker)
      let result: { done?: boolean; error?: string } = {}
      worker.on('message', (payload: { progress?: number; done?: boolean; error?: string }) => {
        if (this.stopping) return
        if (typeof payload.progress === 'number') this.db.progress(id, payload.progress)
        else result = payload
      })
      worker.on('error', e => {
        console.error(e)
        result = { error: 'The render worker could not be started.' }
      })
      worker.once('close', code => {
        this.running.delete(id)
        if (this.stopping) return
        if (this.db.job(id).status === 'running') {
          try {
            if (result.done && code === 0) {
              publish(tempOutput(id), output(id))
              this.db.finish(id, 'done')
            } else
              this.db.finish(
                id,
                'failed',
                result.error || 'The export stopped unexpectedly. Please try again.',
              )
          } catch (err) {
            console.error(err)
            if (this.db.job(id).status === 'running')
              this.db.finish(
                id,
                'failed',
                'Could not save this export. Check that you have enough free space.',
              )
          }
        }
        for (const part of [
          tempOutput(id),
          join(scratch, id + '.m4a'),
          join(scratch, id + '.ffmeta'),
          ...Array.from({ length: 12 }, (_, n) => join(scratch, id + '.' + n + '.png')),
        ])
          rmSync(part, { force: true })
        this.schedule()
      })
      worker.send(job)
    }
  }
  cancel(id: string) {
    const result = this.db.finish(id, 'cancelled')
    this.running.get(id)?.kill('SIGTERM')
    return result
  }
  stop() {
    this.stopping = true
    for (const child of this.running.values()) child.kill('SIGTERM')
  }
}
