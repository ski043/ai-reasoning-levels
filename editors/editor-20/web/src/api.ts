/** Calls to the server. */
import type { ExportJob, Media, Project, ProjectData, Word } from '../../shared/types.ts';

export class ApiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

async function call<T>(method: string, url: string, body?: unknown, init: RequestInit = {}): Promise<T> {
  let res: Response;
  try {
    res = await fetch(url, {
      method,
      headers: body === undefined ? undefined : { 'content-type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
      ...init,
    });
  } catch {
    throw new ApiError(0, 'The server cannot be reached');
  }
  if (res.status === 204) return undefined as T;
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiError(res.status, data.error ?? `Request failed (${res.status})`);
  return data as T;
}

export interface LibraryTrack { id: string; name: string; kind: 'music' | 'sfx'; duration: number }
export interface Transcript { status: 'none' | 'running' | 'done' | 'failed'; progress: number; words?: Word[]; language?: string; error?: string }
export interface ProjectSummary extends Project { updatedAt?: string }

export const api = {
  listMedia: () => call<{ media: Media[] }>('GET', '/api/media').then((r) => r.media),
  deleteMedia: (id: string) => call<void>('DELETE', `/api/media/${id}`),
  freeze: (id: string, t: number) => call<Media>('POST', `/api/media/${id}/freeze?t=${t}`),

  listProjects: () => call<{ projects: ProjectSummary[] }>('GET', '/api/projects').then((r) => r.projects),
  getProject: (id: string) => call<Project>('GET', `/api/projects/${id}`),
  createProject: (data: ProjectData) => call<Project>('POST', '/api/projects', data),
  saveProject: (p: Project, init?: RequestInit) => call<Project>('PUT', `/api/projects/${p.id}`, p, init),
  deleteProject: (id: string) => call<void>('DELETE', `/api/projects/${id}`),

  startExport: (projectId: string, quality: string) => call<ExportJob>('POST', `/api/projects/${projectId}/exports`, { quality }),
  getExport: (id: string) => call<ExportJob>('GET', `/api/exports/${id}`),
  listExports: (projectId: string) => call<{ exports: ExportJob[] }>('GET', `/api/projects/${projectId}/exports`).then((r) => r.exports),
  cancelExport: (id: string) => call<ExportJob>('DELETE', `/api/exports/${id}`),

  library: () => call<{ tracks: LibraryTrack[] }>('GET', '/api/library').then((r) => r.tracks),
  addFromLibrary: (id: string) => call<Media>('POST', `/api/library/${id}`),

  speech: () => call<{ available: boolean }>('GET', '/api/speech'),
  transcript: (id: string) => call<Transcript>('GET', `/api/media/${id}/transcript`),
  transcribe: (id: string, language: string, again = false) => call<Transcript>('POST', `/api/media/${id}/transcript`, { language: language || undefined, again }),
};

/** Upload one file, reporting how much has arrived. */
export function uploadFile(file: Blob, name: string, onProgress: (p: number) => void): { done: Promise<Media>; abort: () => void } {
  const xhr = new XMLHttpRequest();
  const done = new Promise<Media>((resolve, reject) => {
    xhr.open('POST', `/api/media?name=${encodeURIComponent(name)}`);
    xhr.setRequestHeader('content-type', 'application/octet-stream');
    xhr.upload.onprogress = (e) => { if (e.lengthComputable) onProgress(e.loaded / e.total); };
    xhr.onload = () => {
      let body: any = {};
      try { body = JSON.parse(xhr.responseText); } catch { /* not JSON */ }
      if (xhr.status === 201) resolve(body as Media);
      else reject(new ApiError(xhr.status, body.error ?? 'The upload failed'));
    };
    xhr.onerror = () => reject(new ApiError(0, 'The connection was lost during the upload'));
    xhr.onabort = () => reject(new ApiError(0, 'Upload cancelled'));
    xhr.send(file);
  });
  return { done, abort: () => xhr.abort() };
}
