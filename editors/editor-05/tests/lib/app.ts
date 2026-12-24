import { spawn, type ChildProcess } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import type { ExportDetails, MediaItem, Project } from '../../shared/model/types.ts';

/** Starts the real server for a test, with its own port and data folder. */

export const ROOT = path.resolve(import.meta.dirname, '../..');
export const MEDIA = process.env.TEST_MEDIA ?? path.join(ROOT, 'tests/.media');
const TMP = process.env.TEST_TMP ?? os.tmpdir();

export const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

async function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const probe = createServer();
    probe.on('error', reject);
    probe.listen(0, () => {
      const { port } = probe.address() as { port: number };
      probe.close(() => resolve(port));
    });
  });
}

export interface Reply<T = Record<string, unknown>> {
  status: number;
  body: T;
  headers: Headers;
}

export class App {
  port = 0;
  readonly dataDir: string;
  private child: ChildProcess | null = null;
  private own: boolean;
  log = '';

  constructor(dataDir?: string) {
    this.own = !dataDir;
    mkdirSync(TMP, { recursive: true });
    this.dataDir = dataDir ?? mkdtempSync(path.join(TMP, 'kerf-test-'));
  }

  get url(): string { return `http://127.0.0.1:${this.port}`; }
  get pid(): number | undefined { return this.child?.pid; }

  async start(): Promise<this> {
    this.port = this.port || await freePort();
    const built = path.join(ROOT, 'dist/server/index.mjs');
    const entry = existsSync(built) && !process.env.TEST_SOURCE ? built : path.join(ROOT, 'server/index.ts');
    const child = spawn(process.execPath, [entry], { cwd: ROOT, env: { ...process.env, PORT: String(this.port), DATA_DIR: this.dataDir }, stdio: ['ignore', 'pipe', 'pipe'] });
    this.child = child;
    child.stdout.on('data', (d: Buffer) => { this.log += d.toString(); });
    child.stderr.on('data', (d: Buffer) => { this.log += d.toString(); });
    for (let i = 0; i < 200; i++) {
      if (child.exitCode !== null) throw new Error(`The server ended:\n${this.log}`);
      if (await fetch(`${this.url}/api/status`).then((r) => r.ok, () => false)) return this;
      await sleep(50);
    }
    throw new Error(`The server did not start:\n${this.log}`);
  }

  /** Ends the server, like a power cut with SIGKILL. */
  async halt(signal: NodeJS.Signals = 'SIGTERM'): Promise<void> {
    const { child } = this;
    this.child = null;
    if (!child || child.exitCode !== null) return;
    const gone = new Promise((resolve) => child.once('exit', resolve));
    child.kill(signal);
    await gone;
  }

  async stop(): Promise<void> {
    await this.halt();
    if (this.own) rmSync(this.dataDir, { recursive: true, force: true, maxRetries: 5 });
  }

  async call<T = Record<string, unknown>>(method: string, where: string, body?: unknown): Promise<Reply<T>> {
    const raw = body instanceof Uint8Array || typeof body === 'string';
    const res = await fetch(this.url + where, {
      method, body: body === undefined ? undefined : raw ? (body as BodyInit) : JSON.stringify(body), headers: body === undefined ? {} : { 'Content-Type': raw ? 'application/octet-stream' : 'application/json' },
    });
    const text = await res.text();
    let parsed: unknown = null;
    try { parsed = text ? JSON.parse(text) : null; } catch { parsed = text; }
    return { status: res.status, body: parsed as T, headers: res.headers };
  }

  async bytes(where: string, headers: Record<string, string> = {}): Promise<{ status: number; data: Buffer; headers: Headers }> {
    const res = await fetch(this.url + where, { headers });
    return { status: res.status, data: Buffer.from(await res.arrayBuffer()), headers: res.headers };
  }

  async upload(file: string, name = path.basename(file)): Promise<MediaItem> {
    const full = path.isAbsolute(file) ? file : path.join(MEDIA, file);
    const reply = await this.call<MediaItem & { error?: string }>('POST', `/api/media?name=${encodeURIComponent(name)}`, new Uint8Array(await readFile(full)));
    if (reply.status !== 201) throw new Error(`${name}: ${reply.status} ${reply.body?.error}`);
    return reply.body;
  }

  async create(project: Partial<Project>): Promise<Project> {
    const reply = await this.call<Project & { error?: string }>('POST', '/api/projects', { name: 'Test', width: 640, height: 360, fps: 30, clips: [], audio: [], titles: [], ...project });
    if (reply.status !== 201) throw new Error(`Project: ${reply.status} ${reply.body?.error}`);
    return reply.body;
  }

  async finished(id: string, seconds = 60): Promise<ExportDetails> {
    let last = 0;
    for (let i = 0; i < seconds * 10; i++) {
      const { body } = await this.call<ExportDetails>('GET', `/api/exports/${id}`);
      if (body.progress < last) throw new Error(`Progress went back from ${last} to ${body.progress}`);
      last = body.progress;
      if (body.status !== 'queued' && body.status !== 'running') return body;
      await sleep(100);
    }
    throw new Error(`The export did not end in ${seconds} s\n${this.log}`);
  }

  /** Exports a project and returns the place of the finished file. */
  async render(project: Partial<Project>, target: string, settings?: unknown): Promise<string> {
    const saved = await this.create(project);
    const started = await this.call<ExportDetails>('POST', `/api/projects/${saved.id}/exports`, settings);
    if (started.status !== 202) throw new Error(`Export: ${started.status} ${JSON.stringify(started.body)}`);
    const ended = await this.finished(started.body.id);
    if (ended.status !== 'done') throw new Error(`Export ${ended.status}: ${ended.error}\n${this.log}`);
    const { data } = await this.bytes(`/api/exports/${ended.id}/file`);
    const { writeFile } = await import('node:fs/promises');
    await writeFile(target, data);
    return target;
  }
}

export const clipOf = (mediaId: string, id: string, start: number, from: number, to: number, more = {}): Project['clips'][number] => ({ id, mediaId, start, in: from, out: to, volume: 1, fadeIn: 0, fadeOut: 0, ...more });
