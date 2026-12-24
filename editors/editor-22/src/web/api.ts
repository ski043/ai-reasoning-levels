// Everything the editor says to the server.
import type { ExportInfo, ExportQuality, MediaItem, Project, ProjectData } from '../shared/model.ts';

export const clientId = `w_${Math.random().toString(36).slice(2, 10)}`;

export class ApiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

async function request<T>(method: string, url: string, body?: unknown, init: RequestInit = {}): Promise<T> {
  let res: Response;
  try {
    res = await fetch(url, {
      method,
      headers: { 'X-Client-Id': clientId, ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}) },
      body: body === undefined ? undefined : JSON.stringify(body),
      ...init,
    });
  } catch {
    throw new ApiError(0, 'The server cannot be reached.');
  }
  if (res.status === 204) return undefined as T;
  let data: unknown = null;
  try {
    data = await res.json();
  } catch {
    // no body
  }
  if (!res.ok) throw new ApiError(res.status, (data as { error?: string })?.error ?? `The server answered ${res.status}.`);
  return data as T;
}

export interface Transcript {
  status: 'none' | 'queued' | 'running' | 'done' | 'failed';
  progress: number;
  language?: string;
  words?: { start: number; end: number; text: string }[];
  error?: string;
}

export const api = {
  media: () => request<{ media: MediaItem[] }>('GET', '/api/media').then((r) => r.media),
  mediaItem: (id: string) => request<MediaItem>('GET', `/api/media/${id}`),
  deleteMedia: (id: string) => request<void>('DELETE', `/api/media/${id}`),
  projects: () => request<{ projects: Project[] }>('GET', '/api/projects').then((r) => r.projects),
  projectDates: () => request<Record<string, { createdAt: string; updatedAt: string }>>('GET', '/api/project-dates'),
  project: (id: string) => request<Project>('GET', `/api/projects/${id}`),
  createProject: (data: ProjectData) => request<Project>('POST', '/api/projects', data),
  saveProject: (project: Project, init?: RequestInit) => request<Project>('PUT', `/api/projects/${project.id}`, project, init),
  deleteProject: (id: string) => request<void>('DELETE', `/api/projects/${id}`),
  startExport: (projectId: string, quality: ExportQuality) => request<ExportInfo>('POST', `/api/projects/${projectId}/exports`, { quality }),
  exports: (projectId: string) => request<{ exports: ExportInfo[] }>('GET', `/api/projects/${projectId}/exports`).then((r) => r.exports),
  exportInfo: (id: string) => request<ExportInfo>('GET', `/api/exports/${id}`),
  cancelExport: (id: string) => request<ExportInfo>('DELETE', `/api/exports/${id}`),
  transcribe: (id: string, language: string) => request<Transcript>('POST', `/api/media/${id}/transcribe`, { language }),
  transcript: (id: string, language: string) => request<Transcript>('GET', `/api/media/${id}/transcript?language=${language}`),
  beats: (id: string) => request<{ beats: number[] }>('GET', `/api/media/${id}/beats`),
};

export const urls = {
  file: (id: string) => `/api/media/${id}/file`,
  poster: (id: string) => `/api/media/${id}/poster`,
  preview: (id: string) => `/api/media/${id}/preview`,
  proxy: (id: string) => `/api/media/${id}/proxy`,
  proxyIndex: (id: string) => `/api/media/${id}/proxy-index`,
  thumbs: (id: string) => `/api/media/${id}/thumbs`,
  thumbsImage: (id: string) => `/api/media/${id}/thumbs.jpg`,
  peaks: (id: string) => `/api/media/${id}/peaks`,
  pcm: (id: string, variant: string) => `/api/media/${id}/pcm${variant ? `?fx=${variant}` : ''}`,
  still: (id: string, t: number) => `/api/media/${id}/still?t=${t.toFixed(4)}`,
  frame: (projectId: string, t: number, width?: number, download = false) =>
    `/api/projects/${projectId}/frame?t=${t.toFixed(4)}${width ? `&w=${width}` : ''}${download ? '&download' : ''}`,
  exportFile: (id: string) => `/api/exports/${id}/file`,
};

export interface UploadHandle {
  done: Promise<MediaItem>;
  abort: () => void;
}

/** Uploads one file, reporting how much has been sent. */
export function uploadMedia(file: Blob, name: string, onProgress: (fraction: number) => void): UploadHandle {
  const xhr = new XMLHttpRequest();
  const done = new Promise<MediaItem>((resolve, reject) => {
    xhr.open('POST', `/api/media?name=${encodeURIComponent(name)}`);
    xhr.setRequestHeader('X-Client-Id', clientId);
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable) onProgress(e.loaded / e.total);
    };
    xhr.onload = () => {
      let body: { error?: string } & Partial<MediaItem> = {};
      try {
        body = JSON.parse(xhr.responseText);
      } catch {
        // not JSON
      }
      if (xhr.status === 201) resolve(body as MediaItem);
      else reject(new ApiError(xhr.status, body.error ?? `Upload failed (${xhr.status}).`));
    };
    xhr.onerror = () => reject(new ApiError(0, 'The upload failed: the server cannot be reached.'));
    xhr.onabort = () => reject(new ApiError(0, 'Upload cancelled.'));
    xhr.send(file);
  });
  return { done, abort: () => xhr.abort() };
}

export interface ServerEvents {
  media: (m: MediaItem) => void;
  'media-removed': (e: { id: string }) => void;
  project: (e: { id: string; version: number; client: string | null }) => void;
  'project-removed': (e: { id: string; client: string | null }) => void;
  export: (e: ExportInfo) => void;
  transcript: (e: { mediaId: string; language: string; status: Transcript['status']; progress: number }) => void;
  /** The connection came (back) up; state may have been missed. */
  open: () => void;
}

export function connectEvents(handlers: Partial<ServerEvents>): () => void {
  const source = new EventSource('/api/events');
  source.onopen = () => handlers.open?.();
  for (const type of ['media', 'media-removed', 'project', 'project-removed', 'export', 'transcript'] as const) {
    source.addEventListener(type, (e) => {
      const data = JSON.parse((e as MessageEvent).data);
      (handlers[type] as ((d: unknown) => void) | undefined)?.(data);
    });
  }
  return () => source.close();
}
