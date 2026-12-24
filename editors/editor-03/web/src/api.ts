import type { MediaInfo, Project } from '../../shared/model.ts';

export class ApiError extends Error { status: number; constructor(status: number, m: string) { super(m); this.status = status; } }

export async function call<T = any>(method: string, url: string, body?: unknown, init: RequestInit = {}): Promise<T> {
  let r: Response;
  try { r = await fetch(url, { method, body: body === undefined ? undefined : JSON.stringify(body), headers: body === undefined ? undefined : { 'content-type': 'application/json' }, ...init }); }
  catch { throw new ApiError(0, 'The server cannot be reached.'); }
  const t = await r.text(); let j: any = null; try { j = t ? JSON.parse(t) : null; } catch { /* not JSON */ }
  if (!r.ok) throw new ApiError(r.status, j?.error ?? `The server answered with ${r.status}.`);
  return j;
}

export interface ExportItem { id: string; projectId: string; status: 'queued' | 'running' | 'done' | 'failed' | 'cancelled'; progress: number; error: string | null; createdAt: number; finishedAt: number | null; name: string; width: number; height: number; fps: number; duration: number; size: number | null }
export interface ProjectCard { id: string; version: number; name: string; width: number; height: number; fps: number; createdAt: number; updatedAt: number; poster: string | null; duration: number; items: number }

export const api = {
  media: () => call<{ media: MediaInfo[] }>('GET', '/api/media').then((r) => r.media),
  deleteMedia: (id: string) => call('DELETE', `/api/media/${id}`),
  renameMedia: (id: string, name: string) => call<MediaInfo>('PATCH', `/api/media/${id}`, { name }),
  still: (id: string, t: number) => call<MediaInfo>('POST', `/api/media/${id}/still?t=${t}`),
  projects: () => call<{ projects: ProjectCard[] }>('GET', '/api/projects?summary').then((r) => r.projects),
  project: (id: string) => call<Project>('GET', `/api/projects/${id}`),
  create: (p: Omit<Project, 'id' | 'version'>) => call<Project>('POST', '/api/projects', p),
  save: (p: Project, keepalive = false) => call<Project>('PUT', `/api/projects/${p.id}`, p, keepalive ? { keepalive } : {}),
  deleteProject: (id: string) => call('DELETE', `/api/projects/${id}`),
  history: (id: string) => call<{ versions: { id: number; version: number; savedAt: number }[] }>('GET', `/api/projects/${id}/history`).then((r) => r.versions),
  historyDoc: (id: string, v: number) => call<Project>('GET', `/api/projects/${id}/history/${v}`),
  exports: (id: string) => call<{ exports: ExportItem[] }>('GET', `/api/projects/${id}/exports`).then((r) => r.exports),
  startExport: (id: string, o: unknown) => call<ExportItem>('POST', `/api/projects/${id}/exports`, o),
  cancelExport: (id: string) => call<ExportItem>('DELETE', `/api/exports/${id}`),
};

export function uploadFile(file: Blob, name: string, onProgress: (p: number) => void, signal?: AbortSignal): Promise<MediaInfo> {
  return new Promise((res, rej) => {
    const x = new XMLHttpRequest(); x.open('POST', `/api/media?name=${encodeURIComponent(name)}`);
    x.upload.onprogress = (e) => onProgress(e.lengthComputable ? e.loaded / e.total : 0);
    x.onload = () => { let j: any = null; try { j = JSON.parse(x.responseText); } catch { /* not JSON */ } if (x.status === 201) res(j); else rej(new ApiError(x.status, j?.error ?? 'The upload failed.')); };
    x.onerror = () => rej(new ApiError(0, `The connection was lost while "${name}" was uploading.`)); x.onabort = () => rej(new ApiError(0, 'cancelled'));
    signal?.addEventListener('abort', () => x.abort()); x.send(file);
  });
}

export function listen(on: Record<string, (d: any) => void>, onReconnect: () => void) {
  const es = new EventSource('/api/events'); let first = true;
  es.onopen = () => { if (!first) onReconnect(); first = false; };
  for (const [k, f] of Object.entries(on)) es.addEventListener(k, (e) => f(JSON.parse((e as MessageEvent).data)));
  return () => es.close();
}
