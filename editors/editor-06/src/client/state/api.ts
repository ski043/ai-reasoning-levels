// Every request to the server. Errors arrive as ApiError with a message that can be shown as it is.
import type { SpeechInfo, Transcript, TranscriptNews } from '@shared/speech';
import type { DeletedThings, ExportJob, ExportOptions, MediaItem, Project, ProjectInput, RestoredProject, StorageInfo } from '@shared/types';

/** `status` 0: no answer at all (server stopped, no network). */
export class ApiError extends Error {
  constructor(readonly status: number, message: string) { super(message); this.name = 'ApiError'; }
}
export const UNREACHABLE = 'The server does not answer. Check that Rushes is still running.';

/** The server is away or in trouble; the same request may work later. */
export const isTemporary = (e: unknown): boolean => e instanceof ApiError && (e.status === 0 || e.status === 408 || e.status === 429 || e.status >= 500);
export const isCancelled = (e: unknown): boolean => e instanceof DOMException && e.name === 'AbortError';
export const messageOf = (e: unknown): string => (e instanceof Error && e.message ? e.message : 'Something went wrong.');

export interface ProjectSummary {
  id: string; name: string; version: number; width: number; height: number; fps: number; duration: number;
  createdAt: string; updatedAt: string; posterMediaId: string | null; clipCount: number;
  /** Made by the editor itself, and nobody has touched it yet. */
  blank: boolean;
}
export interface ProjectVersion { version: number; savedAt: string; name: string; clips: number; duration: number }

interface Options { body?: unknown; signal?: AbortSignal; keepalive?: boolean; /** ms */ timeout?: number }

const fallback = (status: number) => (status >= 500 ? 'The server had a problem. Try again in a moment.' : `The server refused this (${status}).`);

async function errorFrom(res: Response): Promise<ApiError> {
  const body = await res.json().catch(() => null) as { error?: unknown } | null;
  // Without our JSON a 502 to 504 comes from something in between, because the server itself is away.
  if (typeof body?.error !== 'string' && res.status >= 502 && res.status <= 504) return new ApiError(0, UNREACHABLE);
  return new ApiError(res.status, typeof body?.error === 'string' && body.error ? body.error : fallback(res.status));
}

async function send(method: string, path: string, o: Options = {}): Promise<Response> {
  const limit = o.timeout ? AbortSignal.timeout(o.timeout) : undefined;
  const signal = o.signal && limit ? AbortSignal.any([o.signal, limit]) : o.signal ?? limit;
  let res: Response;
  try {
    res = await fetch(path, {
      method, signal, keepalive: o.keepalive,
      ...(o.body === undefined ? {} : { headers: { 'Content-Type': 'application/json' }, body: typeof o.body === 'string' ? o.body : JSON.stringify(o.body) }),
    });
  } catch (e) {
    if (o.signal?.aborted) throw new DOMException('Cancelled', 'AbortError');
    throw new ApiError(0, UNREACHABLE);
  }
  if (!res.ok) throw await errorFrom(res);
  return res;
}
async function json<T>(method: string, path: string, o?: Options): Promise<T> {
  const res = await send(method, path, o);
  try { return await res.json() as T; } catch { throw new ApiError(0, UNREACHABLE); }
}

const seg = encodeURIComponent;
const QUICK = 20_000;

/** Addresses of files, for `src` attributes, downloads and the player. */
export const urls = {
  mediaFile: (id: string, download = false) => `/api/media/${seg(id)}/file${download ? '?download=1' : ''}`,
  image: (id: string) => `/api/media/${seg(id)}/image`,
  poster: (id: string) => `/api/media/${seg(id)}/poster`,
  audio: (id: string) => `/api/media/${seg(id)}/audio`,
  peaks: (id: string) => `/api/media/${seg(id)}/peaks`,
  segment: (id: string, codec: 'h264' | 'mjpeg', n: number) => `/api/media/${seg(id)}/preview/${codec}/${n}`,
  strip: (id: string, n: number) => `/api/media/${seg(id)}/strips/${n}`,
  /** With `version`, the present one, the browser keeps the picture. */
  frame: (projectId: string, t: number, height?: number, version?: number) => `/api/projects/${seg(projectId)}/frame?t=${t}${height ? `&h=${height}` : ''}${version ? `&v=${version}` : ''}`,
  exportFile: (id: string, download = false) => `/api/exports/${seg(id)}/file${download ? '?download=1' : ''}`,
  exportCaptions: (id: string, format: 'srt' | 'vtt') => `/api/exports/${seg(id)}/captions?format=${format}`,
  /** One file with the project and the originals of its media. */
  projectPackage: (id: string) => `/api/projects/${seg(id)}/package`,
  events: '/api/events',
};

export interface UploadOptions { name?: string; /** Id of the project it is imported in. */ project?: string; onProgress?: (loaded: number, total: number) => void; signal?: AbortSignal }

/** fetch cannot report upload progress, XMLHttpRequest can. */
function sendFile<T extends { id: string }>(path: string, file: Blob, o: Pick<UploadOptions, 'onProgress' | 'signal'>): Promise<T> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    const cancelled = () => new DOMException('Cancelled', 'AbortError');
    if (o.signal?.aborted) { reject(cancelled()); return; }
    const stop = () => xhr.abort();
    o.signal?.addEventListener('abort', stop, { once: true });
    xhr.upload.onprogress = (e) => o.onProgress?.(e.loaded, e.lengthComputable ? e.total : file.size);
    xhr.upload.onload = () => o.onProgress?.(file.size, file.size);
    xhr.onloadend = () => o.signal?.removeEventListener('abort', stop);
    xhr.onabort = () => reject(cancelled());
    xhr.onerror = () => reject(new ApiError(0, 'The upload was interrupted. Check that Rushes is still running, then try again.'));
    xhr.onload = () => {
      let body: (T & { error?: string }) | null = null;
      try { body = JSON.parse(xhr.responseText); } catch { /* handled below */ }
      if (xhr.status >= 200 && xhr.status < 300 && body?.id) resolve(body);
      else reject(new ApiError(xhr.status, body?.error ?? fallback(xhr.status)));
    };
    xhr.open('POST', path);
    // A plain type keeps the browser from guessing one; the server looks into the file.
    xhr.setRequestHeader('Content-Type', 'application/octet-stream');
    xhr.send(file);
  });
}
const upload = (file: Blob, o: UploadOptions = {}): Promise<MediaItem> =>
  sendFile(`/api/media?name=${seg(o.name ?? (file instanceof File ? file.name : 'file'))}${o.project ? `&project=${seg(o.project)}` : ''}`, file, o);

export const api = {
  // media
  listMedia: () => json<{ media: MediaItem[] }>('GET', '/api/media', { timeout: QUICK }).then((r) => r.media),
  getMedia: (id: string) => json<MediaItem>('GET', `/api/media/${seg(id)}`, { timeout: QUICK }),
  upload,
  renameMedia: (id: string, name: string) => json<MediaItem>('PATCH', `/api/media/${seg(id)}`, { body: { name }, timeout: QUICK }),
  deleteMedia: (id: string) => send('DELETE', `/api/media/${seg(id)}`, { timeout: QUICK }).then(() => {}),
  restoreMedia: (id: string) => json<MediaItem>('POST', `/api/media/${seg(id)}/restore`, { timeout: QUICK }),
  /** A new image item with the picture at second `t`. */
  makeStill: (id: string, t: number, signal?: AbortSignal) => json<MediaItem>('POST', `/api/media/${seg(id)}/still?t=${t}`, { signal }),
  /** 100 buckets per second, each peak and rms as 0..255. */
  peaks: (id: string, signal?: AbortSignal) => send('GET', urls.peaks(id), { signal }).then(async (r) => new Uint8Array(await r.arrayBuffer())),

  // speech
  speechInfo: () => json<SpeechInfo>('GET', '/api/speech', { timeout: QUICK }),
  /** Of every file that has one, without the words. */
  transcripts: () => json<TranscriptNews[]>('GET', '/api/transcripts', { timeout: QUICK }),
  transcript: (mediaId: string) => json<Transcript>('GET', `/api/media/${seg(mediaId)}/transcript`, { timeout: QUICK }),
  /** `language`: 'auto' or a code. Answers with the one that exists or runs already, if it is in that language. */
  startTranscript: (mediaId: string, language: string, again = false) => json<Transcript>('POST', `/api/media/${seg(mediaId)}/transcript`, { body: { language, again }, timeout: QUICK }),
  deleteTranscript: (mediaId: string) => send('DELETE', `/api/media/${seg(mediaId)}/transcript`, { timeout: QUICK }).then(() => {}),

  // projects
  listProjects: () => json<{ projects: Project[] }>('GET', '/api/projects', { timeout: QUICK }).then((r) => r.projects),
  overview: () => json<{ projects: ProjectSummary[] }>('GET', '/api/overview', { timeout: QUICK }).then((r) => r.projects),
  createProject: (project: ProjectInput) => json<Project>('POST', '/api/projects', { body: project, timeout: QUICK }),
  getProject: (id: string, signal?: AbortSignal) => json<Project>('GET', `/api/projects/${seg(id)}`, { signal, timeout: QUICK }),
  /** `body`: the whole project with the version it is based on, as an object or as JSON text. */
  saveProject: (id: string, body: Project | string, o: { keepalive?: boolean } = {}) => json<Project>('PUT', `/api/projects/${seg(id)}`, { body, keepalive: o.keepalive, timeout: 30_000 }),
  deleteProject: (id: string) => send('DELETE', `/api/projects/${seg(id)}`, { timeout: QUICK }).then(() => {}),
  /** Undoes a deletion. Works for 24 hours. */
  restoreProject: (id: string) => json<RestoredProject>('POST', `/api/projects/${seg(id)}/restore`, { timeout: QUICK }),
  projectVersions: (id: string) => json<{ versions: ProjectVersion[] }>('GET', `/api/projects/${seg(id)}/versions`, { timeout: QUICK }).then((r) => r.versions),
  projectVersion: (id: string, version: number) => json<Project>('GET', `/api/projects/${seg(id)}/versions/${version}`, { timeout: QUICK }),
  /** Makes a project from a file that `urls.projectPackage` gave. */
  openPackage: (file: Blob, o: Pick<UploadOptions, 'onProgress' | 'signal'> = {}) => sendFile<Project>('/api/projects/package', file, o),
  /** A finished frame as PNG, drawn by the export renderer. */
  frame: (id: string, t: number, height?: number, signal?: AbortSignal) => send('GET', urls.frame(id, t, height), { signal }).then((r) => r.blob()),

  // exports
  startExport: (projectId: string, options: ExportOptions = {}) => json<ExportJob>('POST', `/api/projects/${seg(projectId)}/exports`, { body: options, timeout: QUICK }),
  listExports: (projectId?: string) => json<{ exports: ExportJob[] }>('GET', `/api/exports${projectId ? `?projectId=${seg(projectId)}` : ''}`, { timeout: QUICK }).then((r) => r.exports),
  getExport: (id: string) => json<ExportJob>('GET', `/api/exports/${seg(id)}`, { timeout: QUICK }),
  cancelExport: (id: string) => json<ExportJob>('DELETE', `/api/exports/${seg(id)}`, { timeout: QUICK }),
  /** Takes an export that has ended out of the list and off the disk. */
  removeExport: (id: string) => send('POST', `/api/exports/${seg(id)}/remove`, { timeout: QUICK }).then(() => {}),

  // room on the disk
  /** What was deleted in the last 24 hours and can be brought back. */
  deleted: () => json<DeletedThings>('GET', '/api/deleted', { timeout: QUICK }),
  storage: () => json<StorageInfo>('GET', '/api/storage', { timeout: QUICK }),
  /** Deleted files go for good. */
  emptyTrash: () => json<StorageInfo>('POST', '/api/storage/empty-trash'),

  // who else is there
  /** Says that this editor has the project open; the answer is how many others have. Good for 45 seconds. */
  present: (projectId: string, client: string) => json<{ others: number }>('POST', `/api/projects/${seg(projectId)}/presence`, { body: { client }, timeout: QUICK }).then((r) => r.others),
  /** Also works while the page is closing. */
  leave: (projectId: string, client: string) => send('DELETE', `/api/projects/${seg(projectId)}/presence`, { body: { client }, keepalive: true }).then(() => {}),
};
