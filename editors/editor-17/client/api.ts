import type {
  ExportJob,
  FilmstripMeta,
  MediaItem,
  Project,
  ProjectData,
  WaveformData,
} from '../shared/types.ts';

export class ApiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

async function parseError(res: Response): Promise<string> {
  try {
    const json = (await res.json()) as { error?: string };
    if (json && typeof json.error === 'string') return json.error;
  } catch {
    // ignore
  }
  return `Request failed (${res.status})`;
}

async function apiJson<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, init);
  if (!res.ok) {
    throw new ApiError(res.status, await parseError(res));
  }
  if (res.status === 204) return undefined as T;
  return (await res.json()) as T;
}

// ---------------- Media ----------------

export async function listMedia(): Promise<MediaItem[]> {
  const data = await apiJson<{ media: MediaItem[] }>('/api/media');
  return data.media;
}

export function uploadMediaFile(
  file: File,
  onProgress?: (fraction: number) => void
): Promise<MediaItem> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', `/api/media?name=${encodeURIComponent(file.name)}`);
    xhr.setRequestHeader('Content-Type', file.type || 'application/octet-stream');

    xhr.upload.onprogress = (ev) => {
      if (ev.lengthComputable && onProgress) {
        onProgress(Math.min(0.99, ev.loaded / Math.max(1, ev.total)));
      }
    };

    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        try {
          const item = JSON.parse(xhr.responseText) as MediaItem;
          onProgress?.(1);
          resolve(item);
        } catch {
          reject(new ApiError(xhr.status, 'Invalid server response'));
        }
      } else {
        let msg = `Upload failed (${xhr.status})`;
        try {
          const parsed = JSON.parse(xhr.responseText) as { error?: string };
          if (parsed.error) msg = parsed.error;
        } catch {
          // ignore
        }
        reject(new ApiError(xhr.status, msg));
      }
    };

    xhr.onerror = () => reject(new ApiError(0, 'Network error while uploading file'));
    xhr.onabort = () => reject(new ApiError(0, 'Upload aborted'));
    xhr.send(file);
  });
}

export async function deleteMedia(id: string): Promise<void> {
  await apiJson<void>(`/api/media/${encodeURIComponent(id)}`, { method: 'DELETE' });
}

export function getMediaFileUrl(id: string): string {
  return `/api/media/${encodeURIComponent(id)}/file`;
}

export function getMediaPlayableUrl(id: string): string {
  return `/api/media/${encodeURIComponent(id)}/playable`;
}

export function getMediaThumbnailUrl(id: string): string {
  return `/api/media/${encodeURIComponent(id)}/thumbnail`;
}

export function getMediaFilmstripUrl(id: string): string {
  return `/api/media/${encodeURIComponent(id)}/filmstrip`;
}

export async function getMediaFilmstripMeta(id: string): Promise<FilmstripMeta> {
  return apiJson<FilmstripMeta>(`/api/media/${encodeURIComponent(id)}/filmstrip.json`);
}

export async function getMediaWaveform(id: string): Promise<WaveformData> {
  return apiJson<WaveformData>(`/api/media/${encodeURIComponent(id)}/waveform`);
}

// ---------------- Projects ----------------

export async function listProjects(): Promise<Project[]> {
  const data = await apiJson<{ projects: Project[] }>('/api/projects');
  return data.projects;
}

export async function getProject(id: string): Promise<Project> {
  return apiJson<Project>(`/api/projects/${encodeURIComponent(id)}`);
}

export async function createProject(data: ProjectData): Promise<Project> {
  return apiJson<Project>('/api/projects', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
  });
}

export async function updateProject(
  id: string,
  project: Project,
  options: { keepalive?: boolean } = {}
): Promise<Project> {
  return apiJson<Project>(`/api/projects/${encodeURIComponent(id)}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(project),
    keepalive: options.keepalive,
  });
}

export async function deleteProject(id: string): Promise<void> {
  await apiJson<void>(`/api/projects/${encodeURIComponent(id)}`, { method: 'DELETE' });
}

// ---------------- Exports ----------------

export async function startExport(projectId: string): Promise<ExportJob> {
  return apiJson<ExportJob>(`/api/projects/${encodeURIComponent(projectId)}/exports`, {
    method: 'POST',
  });
}

export async function listProjectExports(projectId: string): Promise<ExportJob[]> {
  const data = await apiJson<{ exports: ExportJob[] }>(
    `/api/projects/${encodeURIComponent(projectId)}/exports`
  );
  return data.exports;
}

export async function getExport(exportId: string): Promise<ExportJob> {
  return apiJson<ExportJob>(`/api/exports/${encodeURIComponent(exportId)}`);
}

export async function cancelExport(exportId: string): Promise<ExportJob> {
  return apiJson<ExportJob>(`/api/exports/${encodeURIComponent(exportId)}`, {
    method: 'DELETE',
  });
}

export function getExportFileUrl(exportId: string): string {
  return `/api/exports/${encodeURIComponent(exportId)}/file`;
}
