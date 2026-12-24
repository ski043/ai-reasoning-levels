import type { ExportJob, MediaInfo, Project, ProjectData } from '../../shared/types.ts';
import type { Thumbs } from './types.ts';

export type MediaItem = MediaInfo & { thumbs?: Thumbs; error?: string };

export class ApiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

async function call<T>(method: string, url: string, body?: unknown, extra: RequestInit = {}): Promise<T> {
  let res: Response;
  try {
    res = await fetch(url, { method, body: body === undefined ? undefined : JSON.stringify(body), headers: body === undefined ? {} : { 'content-type': 'application/json' }, ...extra });
  } catch {
    throw new ApiError(0, 'The server cannot be reached');
  }
  if (res.status === 204) return undefined as T;
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiError(res.status, data.error ?? `Request failed (${res.status})`);
  return data as T;
}

export const api = {
  media: () => call<{ media: MediaItem[] }>('GET', '/api/media').then((r) => r.media),
  deleteMedia: (id: string) => call<void>('DELETE', `/api/media/${id}`),
  frame: (id: string, time: number) => call<MediaItem>('POST', `/api/media/${id}/frame`, { time }),
  transcript: (id: string) => call<any>('GET', `/api/media/${id}/transcript`),
  transcribe: (id: string, language: string) => call<any>('POST', `/api/media/${id}/transcript`, { language }),
  projects: () => call<{ projects: Project[] }>('GET', '/api/projects').then((r) => r.projects),
  project: (id: string) => call<Project>('GET', `/api/projects/${id}`),
  createProject: (data: ProjectData) => call<Project>('POST', '/api/projects', data),
  saveProject: (p: Project, keepalive = false) => call<Project>('PUT', `/api/projects/${p.id}`, p, { keepalive }),
  deleteProject: (id: string) => call<void>('DELETE', `/api/projects/${id}`),
  startExport: (id: string, quality: string) => call<ExportJob>('POST', `/api/projects/${id}/exports`, { quality }),
  getExport: (id: string) => call<ExportJob>('GET', `/api/exports/${id}`),
  exports: (projectId: string) => call<{ exports: ExportJob[] }>('GET', `/api/exports?projectId=${projectId}`).then((r) => r.exports),
  cancelExport: (id: string) => call<ExportJob>('DELETE', `/api/exports/${id}`),
  features: () => call<{ speech: boolean }>('GET', '/api/features'),
};

/** Uploads one file with progress. */
export function upload(file: Blob, name: string, onProgress: (p: number) => void): Promise<MediaItem> {
  return new Promise((resolve, reject) => {
    const x = new XMLHttpRequest();
    x.open('POST', `/api/media?name=${encodeURIComponent(name)}`);
    x.upload.onprogress = (e) => e.lengthComputable && onProgress(e.loaded / e.total);
    x.onload = () => {
      let data: any = {};
      try {
        data = JSON.parse(x.responseText);
      } catch { /* not JSON */ }
      if (x.status === 201) resolve(data);
      else reject(new ApiError(x.status, data.error ?? 'Upload failed'));
    };
    x.onerror = () => reject(new ApiError(0, 'Upload failed: the server cannot be reached'));
    x.send(file);
  });
}
