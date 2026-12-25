// Typed client of the server API.
import type { AudioAnalysis, ExportInfo, ExportOptions, MediaItem, Project, ProjectData } from '../../shared/types.ts';
import type { GenerateSpec, TranscribeJob, UserFont } from '../../server/types.ts';

export class ApiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

/** tells the server which editor window is saving, so it keeps what another one saves over */
const WINDOW = Math.random().toString(36).slice(2, 12);

/** what a request that got no answer says, in place of the browser's "Failed to fetch" */
export const UNREACHABLE = 'Cannot reach the server.';

async function request<T>(method: string, url: string, body?: unknown, init: RequestInit = {}): Promise<T> {
  let res: Response;
  try {
    res = await fetch(url, {
      method,
      body: body === undefined ? undefined : JSON.stringify(body),
      ...init,
      headers: {
        'x-reelsmith-window': WINDOW,
        ...(body === undefined ? {} : { 'content-type': 'application/json' }),
        ...(init.headers as Record<string, string> | undefined),
      },
    });
  } catch {
    // status 0: no answer at all
    throw new ApiError(0, UNREACHABLE);
  }
  if (!res.ok) {
    let message = `${method} ${url} failed (${res.status})`;
    try {
      message = (await res.json()).error ?? message;
    } catch {
      /* not JSON */
    }
    throw new ApiError(res.status, message);
  }
  return (res.status === 204 ? undefined : await res.json()) as T;
}

/** a project as the lists show it */
export type ListedProject = Project & { createdAt?: string; updatedAt?: string; deletedAt?: string };

/** an export with the video it is of */
export type ListedExport = ExportInfo & { projectName?: string | null; projectDeleted?: boolean };

export interface ProjectVersion {
  id: number;
  savedAt: string;
  reason: 'auto' | 'before-removal' | 'other-window' | 'before-restore' | 'set-aside' | 'recovered' | 'named';
  label: string | null;
  summary: { name: string; width: number; height: number; duration: number; clips: number; sounds: number; titles: number; captions: number; thumbnail: string | null };
}

export type MediaPart = 'file' | 'proxy' | 'alpha' | 'index' | 'audio' | 'peaks' | 'analysis' | 'thumbnail';

export const api = {
  mediaUrl: (id: string, part: MediaPart) => `/api/media/${encodeURIComponent(id)}/${part}`,
  stripUrl: (id: string, sheet: number) => `/api/media/${encodeURIComponent(id)}/strip/${sheet}`,
  fontUrl: (file: string) => `/fonts/${file}`,

  // uploaded fonts
  listFonts: async () => (await request<{ fonts: UserFont[] }>('GET', '/api/fonts')).fonts,
  uploadFont: (file: Blob, name: string) =>
    request<UserFont>('POST', `/api/fonts?name=${encodeURIComponent(name)}`, undefined, { body: file, headers: { 'content-type': 'application/octet-stream' } }),
  deleteFont: (key: string) => request<void>('DELETE', `/api/fonts/${encodeURIComponent(key)}`),
  fontFileUrl: (key: string) => `/api/fonts/${encodeURIComponent(key)}/file`,

  listMedia: async () => (await request<{ media: MediaItem[] }>('GET', '/api/media')).media,
  getMedia: (id: string) => request<MediaItem>('GET', `/api/media/${id}`),
  renameMedia: (id: string, name: string) => request<MediaItem>('PATCH', `/api/media/${id}`, { name }),
  deleteMedia: (id: string) => request<void>('DELETE', `/api/media/${id}`),
  analysis: (id: string) => request<AudioAnalysis>('GET', `/api/media/${id}/analysis`),
  captureFrame: (id: string, time: number) => request<MediaItem>('POST', `/api/media/${id}/frame`, { time }),
  generate: (spec: GenerateSpec) => request<MediaItem>('POST', '/api/media/generate', spec),
  /** another sound track of a file as its own sound item; `track` counts from 1 (the first) */
  extractAudioTrack: (mediaId: string, track: number) => request<MediaItem>('POST', `/api/media/${mediaId}/audio-track`, { track }),

  /** upload with progress; `abort` cancels it */
  upload(file: Blob, name: string, onProgress: (p: number) => void): { done: Promise<MediaItem>; abort: () => void } {
    const xhr = new XMLHttpRequest();
    const done = new Promise<MediaItem>((resolve, reject) => {
      xhr.open('POST', `/api/media?name=${encodeURIComponent(name)}`);
      xhr.upload.onprogress = (e) => e.lengthComputable && onProgress(e.loaded / e.total);
      xhr.onload = () => {
        let body: any = null;
        try {
          body = JSON.parse(xhr.responseText);
        } catch {
          /* not JSON */
        }
        if (xhr.status === 201) resolve(body);
        else reject(new ApiError(xhr.status, body?.error ?? `Upload failed (${xhr.status})`));
      };
      xhr.onerror = () => reject(new ApiError(0, 'Upload failed: the server cannot be reached'));
      xhr.onabort = () => reject(new ApiError(0, 'Upload cancelled'));
      xhr.send(file);
    });
    return { done, abort: () => xhr.abort() };
  },

  listProjects: async () => (await request<{ projects: ListedProject[] }>('GET', '/api/projects')).projects,
  getProject: (id: string) => request<Project>('GET', `/api/projects/${id}`),
  createProject: (data: ProjectData) => request<Project>('POST', '/api/projects', data),
  saveProject: (project: Project, keepalive = false) => request<Project>('PUT', `/api/projects/${project.id}`, project, { keepalive }),
  /** moves it to "recently deleted" */
  deleteProject: (id: string) => request<void>('DELETE', `/api/projects/${id}`),
  listDeletedProjects: async () => (await request<{ projects: ListedProject[] }>('GET', '/api/deleted-projects')).projects,
  restoreProject: (id: string) => request<Project>('POST', `/api/deleted-projects/${id}/restore`),
  destroyProject: (id: string) => request<void>('DELETE', `/api/deleted-projects/${id}`),

  // version history
  listVersions: async (projectId: string) => (await request<{ versions: ProjectVersion[] }>('GET', `/api/projects/${projectId}/versions`)).versions,
  getVersion: (projectId: string, versionId: number) => request<ProjectVersion & { project: Project }>('GET', `/api/projects/${projectId}/versions/${versionId}`),
  /** puts a state into the history: the saved one (to name it), or one only the editor has */
  keepVersion: (projectId: string, keep: { project?: ProjectData; reason?: ProjectVersion['reason']; label?: string; savedAt?: string }) =>
    request<{ added: boolean }>('POST', `/api/projects/${projectId}/versions`, keep),

  startExport: (projectId: string, options: ExportOptions = {}) => request<ExportInfo>('POST', `/api/projects/${projectId}/exports`, options),
  getExport: (id: string) => request<ExportInfo>('GET', `/api/exports/${id}`),
  listExports: async (projectId?: string) =>
    (await request<{ exports: ListedExport[] }>('GET', `/api/exports${projectId ? `?projectId=${projectId}` : ''}`)).exports,
  cancelExport: (id: string) => request<ExportInfo>('DELETE', `/api/exports/${id}`),
  removeExport: (id: string) => request<void>('POST', `/api/exports/${id}/remove`),
  /** `name`: the file name the download gets, without extension (default: the export's name) */
  exportFileUrl: (id: string, name?: string) => `/api/exports/${id}/file${name ? `?name=${encodeURIComponent(name)}` : ''}`,

  system: () => request<{ captions: boolean }>('GET', '/api/system'),
  transcribe: (mediaId: string, language?: string) => request<TranscribeJob>('POST', `/api/media/${mediaId}/transcribe`, { language }),
  getJob: (id: string) => request<TranscribeJob>('GET', `/api/jobs/${id}`),
};
