import type { ExportItem, MediaItem, Project, ProjectData } from './types';

async function parseError(res: Response): Promise<string> {
  try {
    const data = (await res.json()) as { error?: string };
    if (data && typeof data.error === 'string') return data.error;
  } catch {
    // ignore
  }
  return `Request failed (${res.status})`;
}

export class ApiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export async function listMedia(): Promise<MediaItem[]> {
  const res = await fetch('/api/media');
  if (!res.ok) throw new ApiError(res.status, await parseError(res));
  const data = (await res.json()) as { media: MediaItem[] };
  return data.media;
}

export function uploadMedia(
  file: File,
  onProgress?: (pct: number) => void
): Promise<MediaItem> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', `/api/media?name=${encodeURIComponent(file.name)}`);
    xhr.upload.onprogress = (ev) => {
      if (ev.lengthComputable && onProgress) {
        onProgress(ev.loaded / ev.total);
      }
    };
    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        try {
          resolve(JSON.parse(xhr.responseText) as MediaItem);
        } catch {
          reject(new ApiError(xhr.status, 'Invalid response from server'));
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
    xhr.onerror = () => reject(new ApiError(0, 'Network error during upload'));
    xhr.send(file);
  });
}

export async function deleteMedia(id: string): Promise<void> {
  const res = await fetch(`/api/media/${encodeURIComponent(id)}`, { method: 'DELETE' });
  if (!res.ok) throw new ApiError(res.status, await parseError(res));
}

export function getMediaFileUrl(id: string): string {
  return `/api/media/${encodeURIComponent(id)}/file`;
}

export function getMediaThumbUrl(id: string, time = 0, width = 160): string {
  return `/api/media/${encodeURIComponent(id)}/thumbnail?t=${time.toFixed(1)}&w=${width}`;
}

export async function getMediaWaveform(id: string): Promise<number[]> {
  const res = await fetch(`/api/media/${encodeURIComponent(id)}/waveform`);
  if (!res.ok) return [];
  const data = (await res.json()) as { peaks: number[] };
  return data.peaks ?? [];
}

export async function listProjects(): Promise<Project[]> {
  const res = await fetch('/api/projects');
  if (!res.ok) throw new ApiError(res.status, await parseError(res));
  const data = (await res.json()) as { projects: Project[] };
  return data.projects;
}

export async function getProject(id: string): Promise<Project> {
  const res = await fetch(`/api/projects/${encodeURIComponent(id)}`);
  if (!res.ok) throw new ApiError(res.status, await parseError(res));
  return (await res.json()) as Project;
}

export async function createProject(data: ProjectData): Promise<Project> {
  const res = await fetch('/api/projects', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
  });
  if (!res.ok) throw new ApiError(res.status, await parseError(res));
  return (await res.json()) as Project;
}

export async function saveProject(project: Project): Promise<Project> {
  const res = await fetch(`/api/projects/${encodeURIComponent(project.id)}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(project),
  });
  if (!res.ok) throw new ApiError(res.status, await parseError(res));
  return (await res.json()) as Project;
}

export async function deleteProject(id: string): Promise<void> {
  const res = await fetch(`/api/projects/${encodeURIComponent(id)}`, { method: 'DELETE' });
  if (!res.ok) throw new ApiError(res.status, await parseError(res));
}

export async function startExport(projectId: string): Promise<ExportItem> {
  const res = await fetch(`/api/projects/${encodeURIComponent(projectId)}/exports`, {
    method: 'POST',
  });
  if (!res.ok) throw new ApiError(res.status, await parseError(res));
  return (await res.json()) as ExportItem;
}

export async function listProjectExports(projectId: string): Promise<ExportItem[]> {
  const res = await fetch(`/api/projects/${encodeURIComponent(projectId)}/exports`);
  if (!res.ok) return [];
  const data = (await res.json()) as { exports: ExportItem[] };
  return data.exports ?? [];
}

export async function getExport(id: string): Promise<ExportItem> {
  const res = await fetch(`/api/exports/${encodeURIComponent(id)}`);
  if (!res.ok) throw new ApiError(res.status, await parseError(res));
  return (await res.json()) as ExportItem;
}

export async function cancelExport(id: string): Promise<ExportItem> {
  const res = await fetch(`/api/exports/${encodeURIComponent(id)}`, { method: 'DELETE' });
  if (!res.ok) throw new ApiError(res.status, await parseError(res));
  return (await res.json()) as ExportItem;
}

export function getExportDownloadUrl(id: string): string {
  return `/api/exports/${encodeURIComponent(id)}/file`;
}
