import type { ExportInfo, ExportOptions, MediaItem, Project } from '../../shared/types.ts'
import { usable } from '../../shared/validate.ts'

export class ApiError extends Error { status: number; constructor(status: number, message: string) { super(message); this.status = status } }

async function ask<T>(method: string, url: string, body?: unknown, init?: RequestInit): Promise<T> {
  let r: Response
  try {
    r = await fetch(url, { method, ...(body === undefined ? {} : { body: JSON.stringify(body), headers: { 'content-type': 'application/json' } }), ...init })
  } catch { throw new ApiError(0, 'The server cannot be reached.') }
  if (r.status === 204) return undefined as T
  const j = await r.json().catch(() => null)
  if (!r.ok) throw new ApiError(r.status, j?.error ?? `The server answered with ${r.status}.`)
  return j as T
}

export interface Job<T = unknown> { id: string; status: 'running' | 'done' | 'failed'; progress: number; result?: T; error?: string }
export interface VersionInfo { seq: number; version: number; createdAt: string; clips: number }

export const api = {
  media: () => ask<{ media: MediaItem[] }>('GET', '/api/media').then((r) => r.media),
  mediaItem: (id: string) => ask<MediaItem>('GET', `/api/media/${id}`),
  renameMedia: (id: string, name: string) => ask<MediaItem>('PATCH', `/api/media/${id}`, { name }),
  removeMedia: (id: string) => ask<void>('DELETE', `/api/media/${id}`),
  still: (id: string, t: number) => ask<MediaItem>('POST', `/api/media/${id}/still?t=${t}`),
  loudness: (id: string, from: number, to: number) => ask<{ lufs: number }>('GET', `/api/media/${id}/loudness?from=${from}&to=${to}`),
  beats: (id: string) => ask<{ bpm: number; beats: number[] }>('GET', `/api/media/${id}/beats`),
  scenes: (id: string, threshold: number) => ask<Job<number[]>>('POST', `/api/media/${id}/scenes?threshold=${threshold}`),
  projects: () => ask<{ projects: Project[] }>('GET', '/api/projects').then((r) => r.projects.map((p) => usable(p))),
  project: (id: string) => ask<Project>('GET', `/api/projects/${id}`),
  createProject: (p: Omit<Project, 'id' | 'version'>) => ask<Project>('POST', '/api/projects', p),
  saveProject: (p: Project, init?: RequestInit) => ask<Project>('PUT', `/api/projects/${p.id}`, p, init),
  removeProject: (id: string) => ask<void>('DELETE', `/api/projects/${id}`),
  versions: (id: string) => ask<{ versions: VersionInfo[] }>('GET', `/api/projects/${id}/versions`).then((r) => r.versions),
  version: (id: string, seq: number) => ask<Project>('GET', `/api/projects/${id}/versions/${seq}`),
  transcribe: (id: string, language: string) => ask<Job<{ t: number; d: number; w: string }[]>>('POST', `/api/projects/${id}/transcribe`, { language }),
  startExport: (id: string, o: ExportOptions) => ask<ExportInfo>('POST', `/api/projects/${id}/exports`, o),
  exports: (id?: string) => ask<{ exports: ExportInfo[] }>('GET', id ? `/api/projects/${id}/exports` : '/api/exports').then((r) => r.exports),
  exportInfo: (id: string) => ask<ExportInfo>('GET', `/api/exports/${id}`),
  cancelExport: (id: string) => ask<ExportInfo>('DELETE', `/api/exports/${id}`),
  removeExport: (id: string) => ask<void>('POST', `/api/exports/${id}/remove`),
  job: <T,>(id: string) => ask<Job<T>>('GET', `/api/jobs/${id}`),
  stopJob: (id: string) => ask<void>('DELETE', `/api/jobs/${id}`),
  luts: () => ask<{ luts: { id: string; name: string }[] }>('GET', '/api/luts').then((r) => r.luts),
  info: () => ask<{ name: string; transcribe: boolean }>('GET', '/api/info'),
}

/** Waits for a job on the server. */
export async function follow<T>(j: Job<T>, onProgress?: (p: number) => void, signal?: AbortSignal): Promise<T> {
  let cur = j
  for (;;) {
    if (signal?.aborted) { api.stopJob(j.id).catch(() => {}); throw new DOMException('Stopped', 'AbortError') }
    if (cur.status === 'done') return cur.result as T
    if (cur.status === 'failed') throw new Error(cur.error ?? 'This did not work.')
    onProgress?.(cur.progress)
    await new Promise((r) => setTimeout(r, 300))
    cur = await api.job<T>(j.id)
  }
}

/** Uploads a file with progress. fetch cannot report how much it has sent. */
export function upload(file: Blob, name: string, onProgress: (p: number) => void, signal?: AbortSignal): Promise<MediaItem> {
  return new Promise((ok, no) => {
    const x = new XMLHttpRequest()
    x.open('POST', `/api/media?name=${encodeURIComponent(name)}`)
    x.upload.onprogress = (e) => { if (e.lengthComputable) onProgress(e.loaded / e.total) }
    x.onload = () => {
      let j: any = null
      try { j = JSON.parse(x.responseText) } catch { /* handled below */ }
      if (x.status === 201 && j) ok(j); else no(new ApiError(x.status, j?.error ?? 'The upload did not work.'))
    }
    x.onerror = () => no(new ApiError(0, 'The upload was interrupted.'))
    x.onabort = () => no(new DOMException('Stopped', 'AbortError'))
    signal?.addEventListener('abort', () => x.abort())
    x.send(file)
  })
}

export async function uploadLut(file: File): Promise<{ id: string; name: string }> {
  const r = await fetch(`/api/luts?name=${encodeURIComponent(file.name)}`, { method: 'POST', body: file })
  const j = await r.json().catch(() => null)
  if (!r.ok) throw new ApiError(r.status, j?.error ?? 'This LUT cannot be read.')
  return j
}
