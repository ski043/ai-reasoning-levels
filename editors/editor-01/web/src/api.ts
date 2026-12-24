import type { ExportJob, MediaItem, Project, ProjectBody } from '../../shared/types.ts';

export class ApiError extends Error { status: number; constructor(status: number, message: string) { super(message); this.status = status; } }
async function call<T>(method: string, path: string, body?: unknown, opt: RequestInit = {}): Promise<T> {
  let r: Response;
  try { r = await fetch(path, { method, body: body === undefined ? undefined : JSON.stringify(body), headers: body === undefined ? undefined : { 'content-type': 'application/json' }, ...opt }); }
  catch { throw new ApiError(0, 'The server cannot be reached.'); }
  const t = await r.text(); let j: any = null; try { j = t ? JSON.parse(t) : null; } catch { /* not JSON */ }
  if (!r.ok) throw new ApiError(r.status, j?.error || `The server answered with an error (${r.status}).`);
  return j as T;
}
export interface Info { size?: number; fps?: number; codec?: string; hdr?: boolean; loudness?: number; samples?: number; peaks?: boolean; proxy?: boolean; thumbs?: { interval: number; count: number; cols: number; tw: number; th: number }; failed?: Record<string, string>; sound?: string; createdAt?: number }
export interface LibItem extends MediaItem { info: Info }
export interface Summary { id: string; name: string; width: number; height: number; duration: number; cover: string | null; coverTime: number; updatedAt: number }
export interface ExportInfo extends ExportJob { createdAt?: number; finishedAt?: number | null; name?: string; options?: { quality: string; height: number | null } }
export interface SoundInfo { id: string; label: string; kind: 'effect' | 'music'; duration: number }

export const api = {
  library: () => call<{ media: LibItem[] }>('GET', '/api/library').then((r) => r.media),
  upload(file: Blob, name: string, onProgress: (p: number) => void): { done: Promise<MediaItem>; abort: () => void } {
    const x = new XMLHttpRequest();
    const done = new Promise<MediaItem>((res, rej) => {
      x.open('POST', '/api/media?name=' + encodeURIComponent(name));
      x.upload.onprogress = (e) => e.lengthComputable && onProgress(e.loaded / e.total);
      x.onload = () => { let j: any = {}; try { j = JSON.parse(x.responseText); } catch { /* ignore */ } if (x.status === 201) res(j); else rej(new ApiError(x.status, j.error || 'The upload failed.')); };
      x.onerror = () => rej(new ApiError(0, 'The connection was lost during the upload.')); x.onabort = () => rej(new ApiError(-1, 'Cancelled'));
      x.send(file);
    });
    return { done, abort: () => x.abort() };
  },
  renameMedia: (id: string, name: string) => call<MediaItem>('PATCH', '/api/media/' + id, { name }),
  deleteMedia: (id: string) => call<void>('DELETE', '/api/media/' + id),
  freeze: (id: string, time: number) => call<MediaItem>('POST', `/api/media/${id}/frame`, { time }),
  reverse: (id: string, a: number, b: number) => call<MediaItem>('POST', `/api/media/${id}/reverse`, { in: a, out: b }),
  sounds: () => call<{ sounds: SoundInfo[] }>('GET', '/api/sounds').then((r) => r.sounds),
  addSound: (id: string) => call<MediaItem>('POST', '/api/sounds/' + id),
  projects: () => call<{ projects: Summary[] }>('GET', '/api/projects?view=summary').then((r) => r.projects),
  project: (id: string) => call<Project>('GET', '/api/projects/' + id),
  create: (p: ProjectBody) => call<Project>('POST', '/api/projects', p),
  save: (p: Project, keepalive = false) => call<Project>('PUT', '/api/projects/' + p.id, p, keepalive ? { keepalive: true } : {}),
  deleteProject: (id: string) => call<void>('DELETE', '/api/projects/' + id),
  history: (id: string) => call<{ history: { version: number; savedAt: number }[] }>('GET', `/api/projects/${id}/history`).then((r) => r.history),
  historyGet: (id: string, v: number) => call<ProjectBody>('GET', `/api/projects/${id}/history/${v}`),
  startExport: (id: string, o: { quality: string; height: number | null }) => call<ExportJob>('POST', `/api/projects/${id}/exports`, o),
  exports: (id: string) => call<{ exports: ExportInfo[] }>('GET', `/api/projects/${id}/exports`).then((r) => r.exports),
  exportStatus: (id: string) => call<ExportJob>('GET', '/api/exports/' + id),
  cancelExport: (id: string) => call<ExportJob>('DELETE', '/api/exports/' + id),
};
