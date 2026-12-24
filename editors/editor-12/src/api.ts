import { newProject, type Media, type Project } from './model'
export class HTTPError extends Error {
  constructor(
    message: string,
    public status: number
  ) {
    super(message)
  }
}
export async function api<T>(path: string, method = 'GET', data?: unknown): Promise<T> {
  const res = await fetch('/api/' + path, {
    method,
    cache: 'no-store',
    ...(data ? { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) } : {})
  })
  if (res.status === 204) return undefined as T
  const body = await res.json()
  if (!res.ok) throw new HTTPError(body.error || 'Something went wrong.', res.status)
  return body
}
export type Job = {
  id: string
  projectId: string
  status: 'queued' | 'running' | 'done' | 'failed' | 'cancelled'
  progress: number
  error: string | null
  name: string
  createdAt: string
}
export const fileURL = (id: string, suffix = 'preview') => '/api/media/' + id + '/' + suffix
export const projectURL = (id: string) => '/?project=' + encodeURIComponent(id)
export function upload(file: File, update: (progress: number) => void, signal: AbortSignal) {
  return new Promise<Media>((resolve, reject) => {
    const xhr = new XMLHttpRequest()
    signal.addEventListener('abort', () => xhr.abort(), { once: true })
    xhr.open('POST', '/api/media?name=' + encodeURIComponent(file.name))
    xhr.responseType = 'json'
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable) update(e.loaded / e.total)
    }
    xhr.onload = () =>
      xhr.status === 201
        ? resolve(xhr.response)
        : reject(new Error(xhr.response?.error ?? 'The upload did not finish.'))
    xhr.onerror = () => reject(new Error('The connection was interrupted. Try importing again.'))
    xhr.onabort = () => reject(new Error('Cancelled'))
    xhr.send(file)
  })
}
const draftKey = (id: string) => 'forma:draft:' + id
// A second tab may be editing the same version. Its successful PUT must not
// clear this tab's unsaved local state.
export function backUp(p: Project) {
  const value = JSON.stringify(p)
  localStorage.setItem(draftKey(p.id), value)
  sessionStorage.setItem(draftKey(p.id), value)
}
export function discardDraft(id: string) {
  const key = draftKey(id)
  if (sessionStorage.getItem(key) === localStorage.getItem(key)) localStorage.removeItem(key)
  sessionStorage.removeItem(key)
}
export async function loadWorkspace() {
  const id = new URLSearchParams(location.search).get('project')
  const remembered = localStorage.getItem('forma:last')
  const getProject = async () => {
    if (!id) {
      const { projects } = await api<{ projects: Project[] }>('projects')
      return projects.find((p) => p.id === remembered) ?? projects.at(-1)
    }
    try {
      return await api<Project>('projects/' + encodeURIComponent(id))
    } catch (e) {
      const backup = sessionStorage.getItem(draftKey(id)) || localStorage.getItem(draftKey(id))
      if (backup && e instanceof HTTPError && e.status === 404) return JSON.parse(backup) as Project
      throw e
    }
  }
  let [p, { media }] = await Promise.all([getProject(), api<{ media: Media[] }>('media')])
  if (!id && !p && !media.length && !localStorage.getItem('forma:started')) {
    const first = await api<{ project: Project | null; media: Media[] }>('starter', 'POST')
    p = first.project ?? undefined
    media = first.media
  }
  if (!p) p = await api<Project>('projects', 'POST', newProject())
  localStorage.setItem('forma:started', '1')
  history.replaceState(null, '', projectURL(p.id))
  localStorage.setItem('forma:last', p.id)
  const draft = sessionStorage.getItem(draftKey(p.id)) || localStorage.getItem(draftKey(p.id))
  if (draft) {
    try {
      const local = JSON.parse(draft) as Project
      if (local.id === p.id && local.version <= p.version) {
        if (
          local.version === p.version ||
          JSON.stringify({ ...local, version: p.version }) !== JSON.stringify(p)
        ) {
          backUp(local)
          return { project: local, media, dirty: true }
        }
        sessionStorage.setItem(draftKey(local.id), draft)
        discardDraft(local.id)
      }
    } catch {}
  }
  return { project: p, media, dirty: false }
}
