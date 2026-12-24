import type { ExportDetails, ExportSettings, MediaItem, Project, ProjectBody, Saved, SavedKind } from '../../../shared/model/types.ts';
import type { SoundAnalysis } from '../../../shared/audio/analysis.ts';
import type { Fit } from '../edit/fit.ts';
import type { SpokenWord } from '../edit/script.ts';

/** Everything the editor asks the server for. */

export class ApiError extends Error {
  readonly status: number;
  readonly body: Record<string, unknown>;
  constructor(status: number, message: string, body: Record<string, unknown> = {}) {
    super(message);
    this.status = status;
    this.body = body;
  }
  /** No answer at all, for example because the server is restarting. */
  get offline(): boolean { return this.status === 0 || this.status >= 502; }
}

export async function call<T>(method: string, url: string, body?: unknown, options: RequestInit = {}): Promise<T> {
  let res: Response;
  try {
    const raw = body instanceof Blob;
    res = await fetch(url, { method, body: body === undefined ? undefined : raw ? body : JSON.stringify(body), headers: body === undefined || raw ? {} : { 'Content-Type': 'application/json' }, ...options });
  } catch (error) {
    if (options.signal?.aborted) throw error;
    throw new ApiError(0, 'The server does not answer. Your work stays safe in this browser until it is back.');
  }
  if (res.status === 204) return undefined as T;
  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) throw new ApiError(res.status, typeof data.error === 'string' ? data.error : `The server answered with ${res.status}.`, data);
  return data as T;
}

export interface ProjectSummary {
  id: string; version: number; name: string; width: number; height: number; fps: number; duration: number; cover: string | null; drawn: boolean; createdAt: number; updatedAt: number;
}
export interface Revision { version: number; createdAt: number; duration: number; clips: number }
export interface BuiltInSound { id: string; name: string; kind: 'music' | 'effect'; group: string; duration: number; bpm?: number; bar?: number; /** Seconds at which its parts begin. */ parts?: number[]; wave?: number[] }

export const api = {
  media: () => call<{ media: MediaItem[] }>('GET', '/api/media').then((r) => r.media),
  renameMedia: (id: string, name: string) => call<MediaItem>('PATCH', `/api/media/${id}`, { name }),
  deleteMedia: (id: string) => call<void>('DELETE', `/api/media/${id}`),
  analysis: (id: string) => call<SoundAnalysis>('GET', `/api/media/${id}/analysis`),
  status: () => call<{ ok: boolean; cores: number; speech: boolean }>('GET', '/api/status'),
  /** Words between two moments of a file. The server answers with what it has, so ask until it is done. */
  speech: (id: string, from: number, to: number, language: string, o: { english?: boolean; look?: boolean } = {}, signal?: AbortSignal) =>
    call<{ language: string | null; words: SpokenWord[]; ready: number; done: boolean }>('GET', `/api/media/${id}/speech?from=${from}&to=${to}&language=${language}${o.english ? '&english' : ''}${o.look ? '&look' : ''}`, undefined, { signal }),
  /** How much later the same moment is in another recording, found by the sound. */
  matchSound: (id: string, other: string, from: number, to: number) => call<{ offset: number; sure: boolean }>('GET', `/api/media/${id}/match?with=${other}&from=${from}&to=${to}`),
  /** Which parts of a piece of music, one after the other, last this long. */
  fitMusic: (id: string, length: number) => call<Fit>('GET', `/api/media/${id}/fit?length=${length}`),
  /** One picture of a video as an image, framed like the stabilised shot if `steady` is given. */
  stillFrame: (id: string, time: number, shot: { steady?: number; speed?: number } = {}) => call<MediaItem>('POST', `/api/media/${id}/still`, { time, steady: shot.steady, speed: shot.speed }),
  sounds: () => call<{ sounds: BuiltInSound[] }>('GET', '/api/sounds').then((r) => r.sounds),
  useSound: (id: string) => call<MediaItem>('POST', `/api/sounds/${id}`),

  projects: () => call<{ projects: ProjectSummary[] }>('GET', '/api/projects?summary').then((r) => r.projects),
  project: (id: string) => call<Project>('GET', `/api/projects/${id}`),
  projectVersion: (id: string) => call<{ version: number }>('GET', `/api/projects/${id}/version`).then((r) => r.version),
  createProject: (body: unknown) => call<Project>('POST', '/api/projects', body),
  /** With `keep`, the version that is replaced always goes into the history. */
  saveProject: (id: string, body: unknown, keep = false) => call<Project>('PUT', `/api/projects/${id}${keep ? '?keep' : ''}`, body),
  deleteProject: (id: string) => call<void>('DELETE', `/api/projects/${id}`),
  history: (id: string) => call<{ versions: Revision[] }>('GET', `/api/projects/${id}/history`).then((r) => r.versions),
  revision: (id: string, version: number) => call<Project>('GET', `/api/projects/${id}/history/${version}`),
  saveCover: (id: string, picture: Blob) => call<void>('PUT', `/api/projects/${id}/cover`, picture),

  saved: () => call<{ saved: Saved[] }>('GET', '/api/saved').then((r) => r.saved),
  save: (what: { kind: SavedKind; name: string; project: ProjectBody }) => call<Saved>('POST', '/api/saved', what),
  renameSaved: (id: string, name: string) => call<Saved>('PATCH', `/api/saved/${id}`, { name }),
  deleteSaved: (id: string) => call<void>('DELETE', `/api/saved/${id}`),

  startExport: (projectId: string, settings: ExportSettings) => call<ExportDetails>('POST', `/api/projects/${projectId}/exports`, settings),
  export: (id: string) => call<ExportDetails>('GET', `/api/exports/${id}`),
  exports: () => call<{ exports: ExportDetails[] }>('GET', '/api/exports').then((r) => r.exports),
  cancelExport: (id: string) => call<ExportDetails>('DELETE', `/api/exports/${id}`),
  discardExport: (id: string) => call<void>('DELETE', `/api/exports/${id}/file`),
};

export const mediaUrl = (id: string, what: string): string => `/api/media/${id}/${what}`;

/** Follows what was marked in a picture of a video through `count` pictures. The answer grows picture by picture, see `edit/things.ts`. */
export async function followThing(id: string, mark: { frame: number; x: number; y: number; w: number; h: number }, count: number, back: boolean, signal: AbortSignal, onBytes: (all: number) => void): Promise<Float32Array> {
  const gone = 'The server does not answer. Try it again in a moment.';
  let res: Response;
  try { res = await fetch(mediaUrl(id, `follow?x=${mark.x}&y=${mark.y}&w=${mark.w}&h=${mark.h}&from=${mark.frame}&count=${count}${back ? '&back' : ''}`), { signal }); } catch (error) { throw signal.aborted ? error : new ApiError(0, gone); }
  if (!res.ok) throw new ApiError(res.status, ((await res.json().catch(() => ({}))) as { error?: string }).error ?? gone);
  const parts: Uint8Array[] = [];
  let size = 0;
  const reader = res.body!.getReader();
  try {
    for (let next = await reader.read(); !next.done; next = await reader.read()) {
      parts.push(next.value);
      onBytes(size += next.value.length);
    }
  } catch (error) { throw signal.aborted ? error : new ApiError(0, gone); }
  const all = new Uint8Array(size);
  let at = 0;
  for (const part of parts) { all.set(part, at); at += part.length; }
  return new Float32Array(all.buffer, 0, size >> 2);
}

/** Uploads one file and reports how far it is. */
export function upload(file: Blob, name: string, onProgress: (part: number) => void): { done: Promise<MediaItem>; abort: () => void } {
  const xhr = new XMLHttpRequest();
  const done = new Promise<MediaItem>((resolve, reject) => {
    xhr.open('POST', `/api/media?name=${encodeURIComponent(name)}`);
    xhr.setRequestHeader('Content-Type', 'application/octet-stream');
    xhr.upload.onprogress = (e) => { if (e.lengthComputable) onProgress(e.loaded / e.total); };
    xhr.onload = () => {
      let data: Record<string, unknown> = {};
      try { data = JSON.parse(xhr.responseText) as Record<string, unknown>; } catch { /* handled below */ }
      if (xhr.status === 201) resolve(data as unknown as MediaItem);
      else reject(new ApiError(xhr.status, typeof data.error === 'string' ? data.error : 'The file could not be imported.', data));
    };
    xhr.onerror = () => reject(new ApiError(0, 'The connection was lost during the upload.'));
    xhr.onabort = () => reject(new ApiError(-1, 'Cancelled'));
    xhr.send(file);
  });
  return { done, abort: () => xhr.abort() };
}
