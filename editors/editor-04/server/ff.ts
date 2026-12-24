import { spawn, type ChildProcess } from 'node:child_process'
import type { Cube } from '../shared/color.ts'

const live = new Set<ChildProcess>()

/** Starts a tool that is stopped together with the server. */
export function start(cmd: string, args: string[], stdio: any[] = ['ignore', 'pipe', 'pipe']): ChildProcess {
  const c = spawn(cmd, args, { stdio: stdio as any })
  live.add(c)
  c.on('close', () => live.delete(c))
  c.on('error', () => live.delete(c))
  return c
}
export const killAll = () => { for (const c of live) c.kill('SIGKILL') }

export class ToolError extends Error { code: number | null; constructor(m: string, code: number | null) { super(m); this.code = code } }

export interface RunOpts { input?: Buffer; timeout?: number; signal?: AbortSignal; nice?: boolean; onData?: (b: Buffer) => void; maxErr?: number }

/** Runs ffmpeg or ffprobe and resolves with what it wrote. */
export function runTool(cmd: string, args: string[], o: RunOpts = {}): Promise<{ out: Buffer; err: string }> {
  return new Promise((resolve, reject) => {
    if (o.signal?.aborted) { reject(new ToolError('cancelled', null)); return }
    const c = o.nice ? start('nice', ['-n', '10', cmd, ...args]) : start(cmd, args)
    const out: Buffer[] = []
    let err = '', timer: NodeJS.Timeout | undefined, late = false
    c.stdout?.on('data', (b: Buffer) => { if (o.onData) o.onData(b); else out.push(b) })
    c.stderr?.on('data', (b: Buffer) => { if (err.length < (o.maxErr ?? 6000)) err += b })
    if (o.timeout) timer = setTimeout(() => { late = true; c.kill('SIGKILL') }, o.timeout)
    const stop = () => c.kill('SIGKILL')
    o.signal?.addEventListener('abort', stop, { once: true })
    c.on('error', (e) => { clearTimeout(timer); reject(new ToolError(e.message, null)) })
    c.on('close', (code) => {
      clearTimeout(timer)
      o.signal?.removeEventListener('abort', stop)
      if (code === 0) resolve({ out: Buffer.concat(out), err })
      else reject(new ToolError(late ? `${cmd} took too long` : err.trim().split('\n').slice(-3).join(' ') || `${cmd} ended with ${code}`, code))
    })
  })
}

/** Lets only `n` tasks run at a time. A higher priority goes first. */
export class Limit {
  private n: number
  private busy = 0
  private queue: { pr: number; go: () => void }[] = []
  constructor(n: number) { this.n = n }
  async run<T>(f: () => Promise<T>, pr = 0): Promise<T> {
    if (this.busy >= this.n) await new Promise<void>((go) => { const i = this.queue.findIndex((x) => x.pr < pr); const e = { pr, go }; if (i < 0) this.queue.push(e); else this.queue.splice(i, 0, e) })
    this.busy++
    try { return await f() } finally { this.busy--; this.queue.shift()?.go() }
  }
}

export type { Cube }
