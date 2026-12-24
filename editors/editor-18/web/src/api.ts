import type { ExportJob, Media, Project, ProjectData } from '../../shared/types.ts';

export class ApiError extends Error {
  status: number;
  constructor(status: number, message: string) { super(message); this.status = status; }
}

async function call<T>(path: string, init?: RequestInit): Promise<T> {
  let res: Response;
  try { res = await fetch(path, init); }
  catch { throw new ApiError(0, 'The server cannot be reached.'); }
  if (res.status === 204) return undefined as T;
  const body = await res.json().catch(() => null);
  if (!res.ok) throw new ApiError(res.status, body?.error ?? `Request failed (${res.status}).`);
  return body as T;
}
const send = (method: string, body: unknown): RequestInit => ({ method, headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });

export interface ExportInfo extends ExportJob {
  name: string; duration: number; quality: string; createdAt: number; width: number; height: number; fps: number;
}

export const api = {
  media: () => call<{ media: Media[] }>('/api/media').then((r) => r.media),
  deleteMedia: (id: string) => call<void>(`/api/media/${id}`, { method: 'DELETE' }),
  projects: () => call<{ projects: Project[] }>('/api/projects').then((r) => r.projects),
  project: (id: string) => call<Project>(`/api/projects/${encodeURIComponent(id)}`),
  createProject: (data: ProjectData) => call<Project>('/api/projects', send('POST', data)),
  saveProject: (id: string, version: number, data: ProjectData) => call<Project>(`/api/projects/${id}`, send('PUT', { ...data, id, version })),
  deleteProject: (id: string) => call<void>(`/api/projects/${id}`, { method: 'DELETE' }),
  startExport: (id: string, quality: string) => call<ExportInfo>(`/api/projects/${id}/exports`, send('POST', { quality })),
  exports: (id: string) => call<{ exports: ExportInfo[] }>(`/api/projects/${id}/exports`).then((r) => r.exports),
  exportJob: (id: string) => call<ExportInfo>(`/api/exports/${id}`),
  cancelExport: (id: string) => call<ExportInfo>(`/api/exports/${id}`, { method: 'DELETE' }),
};

export function uploadFile(file: Blob, name: string, onProgress: (p: number) => void): Promise<Media> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', `/api/media?name=${encodeURIComponent(name)}`);
    xhr.upload.onprogress = (e) => { if (e.lengthComputable) onProgress(e.loaded / e.total); };
    xhr.onload = () => {
      let body: any = null;
      try { body = JSON.parse(xhr.responseText); } catch {}
      if (xhr.status === 201) resolve(body);
      else reject(new ApiError(xhr.status, body?.error ?? 'The upload failed.'));
    };
    xhr.onerror = () => reject(new ApiError(0, 'The upload was interrupted. Is the server running?'));
    xhr.send(file);
  });
}
