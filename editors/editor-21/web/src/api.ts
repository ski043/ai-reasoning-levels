// The server API, typed. Everything the editor stores or reads goes through here.

import type { MediaItem, Project } from '../../shared/model.ts';

export class ApiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

async function request<T>(method: string, url: string, body?: unknown, init?: RequestInit): Promise<T> {
  let res: Response;
  try {
    res = await fetch(url, {
      method,
      headers: body === undefined ? undefined : { 'content-type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
      ...init,
    });
  } catch {
    throw new ApiError(0, 'The server cannot be reached.');
  }
  if (res.status === 204) return undefined as T;
  const data = (await res.json().catch(() => null)) as { error?: string } | null;
  if (!res.ok) throw new ApiError(res.status, data?.error ?? `The server answered ${res.status}.`);
  return data as T;
}

export interface ExportJob {
  id: string;
  projectId: string;
  status: 'queued' | 'running' | 'done' | 'failed' | 'cancelled';
  progress: number;
  error: string | null;
  name?: string;
  quality?: string;
  size?: number | null;
  createdAt?: string;
  finishedAt?: string | null;
}

export interface CaptionJob {
  id: string;
  status: 'running' | 'done' | 'failed';
  progress: number;
  error: string | null;
  words?: { text: string; start: number; end: number }[];
}

export const api = {
  status: () => request<{ ok: boolean; captions: boolean }>('GET', '/api/status'),

  listMedia: () => request<{ media: MediaItem[] }>('GET', '/api/media').then((r) => r.media),
  deleteMedia: (id: string) => request<void>('DELETE', `/api/media/${id}`),

  /** XMLHttpRequest, because fetch cannot report upload progress. */
  upload(file: Blob, name: string, onProgress: (part: number) => void): { promise: Promise<MediaItem>; abort: () => void } {
    const xhr = new XMLHttpRequest();
    const promise = new Promise<MediaItem>((resolve, reject) => {
      xhr.open('POST', `/api/media?name=${encodeURIComponent(name)}`);
      xhr.upload.onprogress = (e) => e.lengthComputable && onProgress(e.loaded / e.total);
      xhr.onload = () => {
        let data: any = null;
        try {
          data = JSON.parse(xhr.responseText);
        } catch {}
        if (xhr.status === 201) resolve(data as MediaItem);
        else reject(new ApiError(xhr.status, data?.error ?? `The server answered ${xhr.status}.`));
      };
      xhr.onerror = () => reject(new ApiError(0, 'The upload was interrupted.'));
      xhr.onabort = () => reject(new ApiError(0, 'Upload cancelled.'));
      xhr.send(file);
    });
    return { promise, abort: () => xhr.abort() };
  },

  listProjects: () => request<{ projects: Project[] }>('GET', '/api/projects').then((r) => r.projects),
  getProject: (id: string) => request<Project>('GET', `/api/projects/${id}`),
  createProject: (p: Omit<Project, 'id' | 'version'>) => request<Project>('POST', '/api/projects', p),
  saveProject: (p: Project, keepalive = false) => request<Project>('PUT', `/api/projects/${p.id}`, p, { keepalive }),
  deleteProject: (id: string) => request<void>('DELETE', `/api/projects/${id}`),

  startExport: (projectId: string, quality: string, name: string) => request<ExportJob>('POST', `/api/projects/${projectId}/exports`, { quality, name }),
  getExport: (id: string) => request<ExportJob>('GET', `/api/exports/${id}`),
  listExports: (projectId: string) => request<{ exports: ExportJob[] }>('GET', `/api/projects/${projectId}/exports`).then((r) => r.exports),
  cancelExport: (id: string) => request<ExportJob>('DELETE', `/api/exports/${id}`),

  transcribe: (projectId: string, language: string) => request<CaptionJob>('POST', `/api/projects/${projectId}/transcribe`, { language }),
  job: (id: string) => request<CaptionJob>('GET', `/api/jobs/${id}`),
};
