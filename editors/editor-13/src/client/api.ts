import {
  type Asset,
  type AssetMap,
  type HistoryJob,
  type Job,
  type Media,
  type Project,
  type SavedVersion,
} from '../shared/model'

export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message)
  }
}
export async function request<T>(
  path: string,
  method = 'GET',
  body?: unknown,
  signal?: AbortSignal,
): Promise<T> {
  const r = await fetch('/api/' + path, {
    method,
    headers: body ? { 'Content-Type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined,
    signal,
  })
  if (r.status === 204) return undefined as T
  const data = await r.json()
  if (!r.ok) throw new ApiError(r.status, data.error || 'Could not complete the request.')
  return data
}
export const api = {
  projects: async () => (await request<{ projects: Project[] }>('projects')).projects,
  project: (id: string) => request<Project>('projects/' + id),
  versions: async (id: string) =>
    (await request<{ versions: SavedVersion[] }>('projects/' + id + '/versions')).versions,
  version: (id: string, n: number) => request<Project>('projects/' + id + '/versions?version=' + n),
  save: (p: Project) => request<Project>('projects/' + p.id, 'PUT', p),
  create: (p: Project) => request<Project>('projects', 'POST', p),
  starter: (copy = false) => request<Project>('starter' + (copy ? '?copy=1' : ''), 'POST'),
  delete: (id: string) => request<void>('projects/' + id, 'DELETE'),
  assets: async (): Promise<AssetMap> =>
    Object.fromEntries((await request<{ media: Asset[] }>('media?details=1')).media.map(m => [m.id, m])),
  media: (id: string) => request<Asset>('media/' + id),
  retry: (id: string) => request<Asset>('media/' + id + '/retry', 'POST'),
  remove: (id: string) => request<void>('media/' + id, 'DELETE'),
  sound: (id: string) => request<Asset>('sounds/' + id, 'POST'),
  history: async () => (await request<{ exports: HistoryJob[] }>('exports')).exports,
  render: (id: string, range?: [number, number]) =>
    request<Job>(
      'projects/' + id + '/exports' + (range ? '?from=' + range[0] + '&to=' + range[1] : ''),
      'POST',
    ),
  stop: (id: string) => request<Job>('exports/' + id, 'DELETE'),
}
export const url = (id: string, type = 'preview') => '/api/media/' + id + '/' + type
// Pin a media element to one byte stream for its entire lifetime. A proxy
// can finish while that element still has range requests in flight.
export const playbackUrl = (m: Asset) => url(m.id, m.direct && m.proxy !== 'ready' ? 'file' : 'preview')
export function upload(file: File, onProgress: (n: number) => void, signal: AbortSignal) {
  return new Promise<Media>((resolve, reject) => {
    const xhr = new XMLHttpRequest()
    xhr.open('POST', '/api/media?name=' + encodeURIComponent(file.name))
    xhr.upload.onprogress = e => onProgress(e.loaded / file.size)
    xhr.onload = () => {
      let data
      try {
        data = JSON.parse(xhr.responseText)
      } catch {
        reject(Error('The upload did not finish.'))
        return
      }
      if (xhr.status === 201) resolve(data)
      else reject(new ApiError(xhr.status, data.error || 'Import failed.'))
    }
    xhr.onerror = () => reject(Error('Check the connection to Cutroom and try again.'))
    xhr.onabort = () => reject(new DOMException('Upload cancelled', 'AbortError'))
    signal.addEventListener('abort', () => xhr.abort(), { once: true })
    if (signal.aborted) {
      reject(new DOMException('Upload cancelled', 'AbortError'))
      return
    }
    xhr.send(file)
  })
}
export function download(data: Blob, name: string) {
  const link = document.createElement('a')
  link.href = URL.createObjectURL(data)
  link.download = name
  link.click()
  setTimeout(() => URL.revokeObjectURL(link.href), 30000)
}
