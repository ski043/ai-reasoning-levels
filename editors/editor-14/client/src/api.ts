import type { ExportItem, MediaItem, Project, ProjectBase } from '../../shared/types.js';

async function handleJson<T>(res: Response): Promise<T> {
  if (!res.ok) {
    let msg = `Request failed (${res.status})`;
    try {
      const data = (await res.json()) as { error?: string };
      if (data.error) msg = data.error;
    } catch {
      // ignore
    }
    const err = new Error(msg) as Error & { status?: number };
    err.status = res.status;
    throw err;
  }
  return (await res.json()) as T;
}

export async function fetchMedia(): Promise<MediaItem[]> {
  const res = await fetch('/api/media');
  const data = await handleJson<{ media: MediaItem[] }>(res);
  return data.media;
}

export function uploadMediaFile(
  file: File,
  onProgress?: (fraction: number) => void
): Promise<MediaItem> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', `/api/media?name=${encodeURIComponent(file.name)}`);
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable && onProgress) {
        onProgress(e.loaded / e.total);
      }
    };
    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        try {
          resolve(JSON.parse(xhr.responseText) as MediaItem);
        } catch {
          reject(new Error('Invalid server response.'));
        }
      } else {
        let msg = `Upload failed (${xhr.status})`;
        try {
          const d = JSON.parse(xhr.responseText) as { error?: string };
          if (d.error) msg = d.error;
        } catch {
          // ignore
        }
        reject(new Error(msg));
      }
    };
    xhr.onerror = () => reject(new Error('Network error during upload.'));
    xhr.send(file);
  });
}

export async function deleteMedia(id: string): Promise<void> {
  const res = await fetch(`/api/media/${encodeURIComponent(id)}`, { method: 'DELETE' });
  if (!res.ok) {
    await handleJson(res);
  }
}

export async function fetchWaveform(mediaId: string): Promise<number[]> {
  const res = await fetch(`/api/media/${encodeURIComponent(mediaId)}/waveform`);
  if (!res.ok) return [];
  const data = (await res.json()) as { peaks: number[] };
  return data.peaks || [];
}

export async function fetchProjects(): Promise<Project[]> {
  const res = await fetch('/api/projects');
  const data = await handleJson<{ projects: Project[] }>(res);
  return data.projects;
}

export async function fetchProject(id: string): Promise<Project> {
  const res = await fetch(`/api/projects/${encodeURIComponent(id)}`);
  return handleJson<Project>(res);
}

export async function createProject(base: ProjectBase): Promise<Project> {
  const res = await fetch('/api/projects', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(base),
  });
  return handleJson<Project>(res);
}

export async function saveProject(project: Project): Promise<Project> {
  const res = await fetch(`/api/projects/${encodeURIComponent(project.id)}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(project),
  });
  return handleJson<Project>(res);
}

export async function deleteProject(id: string): Promise<void> {
  const res = await fetch(`/api/projects/${encodeURIComponent(id)}`, { method: 'DELETE' });
  if (!res.ok) {
    await handleJson(res);
  }
}

export async function startExport(projectId: string): Promise<ExportItem> {
  const res = await fetch(`/api/projects/${encodeURIComponent(projectId)}/exports`, {
    method: 'POST',
  });
  return handleJson<ExportItem>(res);
}

export async function fetchExport(exportId: string): Promise<ExportItem> {
  const res = await fetch(`/api/exports/${encodeURIComponent(exportId)}`);
  return handleJson<ExportItem>(res);
}

export async function cancelExportApi(exportId: string): Promise<ExportItem> {
  const res = await fetch(`/api/exports/${encodeURIComponent(exportId)}`, {
    method: 'DELETE',
  });
  return handleJson<ExportItem>(res);
}
