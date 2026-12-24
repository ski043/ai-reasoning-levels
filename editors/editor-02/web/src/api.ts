import type { Media, Project } from '../../shared/types.ts';
export interface Info { status: 'working' | 'ready' | 'failed'; progress: number; proxy: boolean; peaks: boolean; poster: boolean; size: number; created: number; strip?: { interval: number; count: number; cols: number; w: number; h: number } }
export interface ExportInfo { id: string; projectId: string; status: 'queued' | 'running' | 'done' | 'failed' | 'cancelled'; progress: number; error: string | null; created?: number; ended?: number; size?: number }
export class ApiError extends Error { status: number; constructor(status: number, m: string) { super(m); this.status = status; } }

export async function api<T = any>(method: string, path: string, body?: unknown, init: RequestInit = {}): Promise<T> {
  let r: Response;
  try { r = await fetch('/api/' + path, { method, body: body === undefined ? undefined : JSON.stringify(body), ...init }); }
  catch { throw new ApiError(0, 'The server cannot be reached.'); }
  if (r.status === 204) return undefined as T;
  const j = await r.json().catch(() => ({ error: `The server answered with ${r.status}.` }));
  if (!r.ok) throw new ApiError(r.status, j.error ?? 'Something went wrong.');
  return j;
}
export const url = {
  proxy: (id: string) => `/api/media/${id}/derived/proxy.mp4`, strip: (id: string) => `/api/media/${id}/derived/strip.jpg`, poster: (id: string) => `/api/media/${id}/derived/poster.jpg`,
  image: (id: string) => `/api/media/${id}/derived/image`, peaks: (id: string) => `/api/media/${id}/derived/peaks.bin`, file: (id: string) => `/api/media/${id}/file`,
  sound: (id: string, key: string) => `/api/media/${id}/sound?key=${key}`,
};
export function upload(file: Blob, name: string, onProgress: (p: number) => void): { done: Promise<Media>; abort(): void } {
  const x = new XMLHttpRequest();
  const done = new Promise<Media>((ok, bad) => {
    x.open('POST', '/api/media?name=' + encodeURIComponent(name));
    x.upload.onprogress = (e) => e.lengthComputable && onProgress(e.loaded / e.total);
    x.onload = () => { let j: any = {}; try { j = JSON.parse(x.responseText); } catch { /* not JSON */ } if (x.status === 201) ok(j); else bad(new ApiError(x.status, j.error ?? 'The upload failed.')); };
    x.onerror = () => bad(new ApiError(0, 'The connection was lost during the upload.')); x.onabort = () => bad(new ApiError(-1, 'Cancelled'));
    x.send(file);
  });
  return { done, abort: () => x.abort() };
}
export type { Media, Project };
