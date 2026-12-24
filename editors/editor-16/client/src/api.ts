import type { ExportJob, MediaItem, Project, ProjectData, WaveformData } from '@shared/types';

export class ApiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

async function parseError(res: Response): Promise<string> {
  try {
    const body = (await res.json()) as { error?: string };
    if (body && typeof body.error === 'string') return body.error;
  } catch {
    // ignore
  }
  return `Request failed with status ${res.status}`;
}

async function requestJson<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, init);
  if (!res.ok) {
    throw new ApiError(res.status, await parseError(res));
  }
  if (res.status === 204) {
    return undefined as T;
  }
  return (await res.json()) as T;
}

// =========================================================================
// MEDIA
// =========================================================================

export async function listMedia(): Promise<MediaItem[]> {
  const data = await requestJson<{ media: MediaItem[] }>('/api/media');
  return data.media;
}

export function uploadMedia(
  file: File,
  onProgress?: (fraction: number) => void
): Promise<MediaItem> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', `/api/media?name=${encodeURIComponent(file.name)}`);
    xhr.upload.onprogress = (ev) => {
      if (ev.lengthComputable && onProgress) {
        onProgress(ev.loaded / Math.max(1, ev.total));
      }
    };
    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        try {
          resolve(JSON.parse(xhr.responseText) as MediaItem);
        } catch {
          reject(new ApiError(xhr.status, 'Invalid server response'));
        }
      } else {
        let msg = `Upload failed (${xhr.status})`;
        try {
          const err = JSON.parse(xhr.responseText) as { error?: string };
          if (err.error) msg = err.error;
        } catch {
          // ignore
        }
        reject(new ApiError(xhr.status, msg));
      }
    };
    xhr.onerror = () => reject(new ApiError(0, 'Network error during upload'));
    xhr.send(file);
  });
}

export async function deleteMedia(id: string): Promise<void> {
  await requestJson<void>(`/api/media/${encodeURIComponent(id)}`, { method: 'DELETE' });
}

export function getMediaFileUrl(id: string): string {
  return `/api/media/${encodeURIComponent(id)}/file`;
}

export function getMediaPreviewUrl(id: string): string {
  return `/api/media/${encodeURIComponent(id)}/preview`;
}

export function getMediaThumbnailUrl(id: string): string {
  return `/api/media/${encodeURIComponent(id)}/thumbnail`;
}

export function getMediaFilmstripUrl(id: string): string {
  return `/api/media/${encodeURIComponent(id)}/filmstrip`;
}

export async function fetchWaveform(id: string): Promise<WaveformData> {
  return requestJson<WaveformData>(`/api/media/${encodeURIComponent(id)}/waveform`);
}

// =========================================================================
// PROJECTS
// =========================================================================

export async function listProjects(): Promise<Project[]> {
  const data = await requestJson<{ projects: Project[] }>('/api/projects');
  return data.projects;
}

export async function getProject(id: string): Promise<Project> {
  return requestJson<Project>(`/api/projects/${encodeURIComponent(id)}`);
}

export async function createProject(data: ProjectData): Promise<Project> {
  return requestJson<Project>('/api/projects', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
  });
}

export async function updateProject(project: Project, keepalive = false): Promise<Project> {
  return requestJson<Project>(`/api/projects/${encodeURIComponent(project.id)}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(project),
    keepalive,
  });
}

export async function deleteProject(id: string): Promise<void> {
  await requestJson<void>(`/api/projects/${encodeURIComponent(id)}`, { method: 'DELETE' });
}

// =========================================================================
// EXPORTS
// =========================================================================

export async function startExport(projectId: string): Promise<ExportJob> {
  return requestJson<ExportJob>(`/api/projects/${encodeURIComponent(projectId)}/exports`, {
    method: 'POST',
  });
}

export async function listProjectExports(projectId: string): Promise<ExportJob[]> {
  const data = await requestJson<{ exports: ExportJob[] }>(
    `/api/projects/${encodeURIComponent(projectId)}/exports`
  );
  return data.exports;
}

export async function getExport(id: string): Promise<ExportJob> {
  return requestJson<ExportJob>(`/api/exports/${encodeURIComponent(id)}`);
}

export async function cancelExport(id: string): Promise<ExportJob> {
  return requestJson<ExportJob>(`/api/exports/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  });
}

export function getExportDownloadUrl(id: string): string {
  return `/api/exports/${encodeURIComponent(id)}/file?download=1`;
}
