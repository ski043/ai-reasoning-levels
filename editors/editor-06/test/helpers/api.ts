// Short ways to talk to the server in tests.
import { createReadStream, statSync } from 'node:fs';
import { basename } from 'node:path';
import { request } from 'node:http';
import type { ExportJob, MediaItem, Project, ProjectInput } from '@shared/types';

export interface Answer<T = any> { status: number; headers: Headers; body: T }

export function api(base: string) {
  async function call<T = any>(method: string, path: string, body?: unknown, headers: Record<string, string> = {}): Promise<Answer<T>> {
    const raw = typeof body === 'string' || body instanceof Uint8Array;
    const r = await fetch(base + path, {
      method, body: body === undefined ? undefined : raw ? (body as BodyInit) : JSON.stringify(body),
      headers: { ...(body !== undefined && !raw ? { 'Content-Type': 'application/json' } : {}), ...headers },
    });
    const text = await r.text();
    let parsed: unknown = text;
    if (r.headers.get('content-type')?.includes('json')) parsed = JSON.parse(text);
    return { status: r.status, headers: r.headers, body: parsed as T };
  }

  /** Uploads a file from disk without reading it into memory. */
  function send(file: string, name = basename(file)): Promise<Answer<MediaItem & { error?: string }>> {
    return new Promise((done, fail) => {
      const req = request(`${base}/api/media?name=${encodeURIComponent(name)}`, { method: 'POST', headers: { 'Content-Type': 'application/octet-stream', 'Content-Length': statSync(file).size } }, (res) => {
        const parts: Buffer[] = [];
        res.on('data', (b: Buffer) => parts.push(b));
        res.on('end', () => done({ status: res.statusCode!, headers: new Headers(res.headers as Record<string, string>), body: JSON.parse(Buffer.concat(parts).toString()) }));
      });
      req.on('error', fail);
      createReadStream(file).pipe(req);
    });
  }

  return {
    call, send,
    get: <T = any>(path: string, headers?: Record<string, string>) => call<T>('GET', path, undefined, headers),
    post: <T = any>(path: string, body?: unknown, headers?: Record<string, string>) => call<T>('POST', path, body, headers),
    put: <T = any>(path: string, body: unknown) => call<T>('PUT', path, body),
    del: <T = any>(path: string) => call<T>('DELETE', path),
    /** Uploads and expects it to work. */
    async upload(file: string, name?: string): Promise<MediaItem> {
      const r = await send(file, name);
      if (r.status !== 201) throw new Error(`upload of ${file}: ${r.status} ${JSON.stringify(r.body)}`);
      return r.body;
    },
    /** Creates a project and expects it to work. */
    async create(project: ProjectInput): Promise<Project> {
      const r = await call<Project>('POST', '/api/projects', project);
      if (r.status !== 201) throw new Error(`project: ${r.status} ${JSON.stringify(r.body)}`);
      return r.body;
    },
    /** Waits until all background work of an item is over. */
    async prepared(id: string, timeout = 60_000): Promise<MediaItem> {
      const item = await until(async () => {
        const { body } = await call<MediaItem>('GET', `/api/media/${id}`);
        return body.derived.audio !== 'pending' && body.derived.video !== 'pending' ? body : undefined;
      }, timeout);
      return item;
    },
    /** Starts an export and waits until it has ended. */
    async export(projectId: string, options?: unknown, timeout = 120_000): Promise<ExportJob> {
      const started = await call<ExportJob>('POST', `/api/projects/${projectId}/exports`, options);
      if (started.status !== 202) throw new Error(`export: ${started.status} ${JSON.stringify(started.body)}`);
      return until(async () => {
        const { body } = await call<ExportJob>('GET', `/api/exports/${started.body.id}`);
        return body.status === 'queued' || body.status === 'running' ? undefined : body;
      }, timeout);
    },
  };
}

/** Asks again until there is an answer. */
export async function until<T>(ask: () => Promise<T | undefined>, timeout = 30_000): Promise<T> {
  const end = Date.now() + timeout;
  for (;;) {
    const answer = await ask();
    if (answer !== undefined) return answer;
    if (Date.now() > end) throw new Error('waited too long');
    await new Promise((r) => setTimeout(r, 50));
  }
}

/** A project with only the base fields. Clips and sounds only need `mediaId` and `out`. */
export function project(parts: { clips?: object[]; audio?: object[]; titles?: object[] } & Record<string, unknown> = {}): ProjectInput {
  const item = (prefix: string) => (x: object, i: number) => ({ id: `${prefix}${i + 1}`, start: 0, in: 0, volume: 1, fadeIn: 0, fadeOut: 0, ...x });
  const title = (x: object, i: number) => ({ id: `t${i + 1}`, text: 'Hello', start: 0, end: 1, x: 0.5, y: 0.5, size: 0.1, color: '#ffffff', ...x });
  return {
    name: 'Test', width: 1280, height: 720, fps: 30, ...parts,
    clips: (parts.clips ?? []).map(item('c')), audio: (parts.audio ?? []).map(item('a')), titles: (parts.titles ?? []).map(title),
  } as ProjectInput;
}
