// A small stand-in for the browser and the server, for the state tests. The rules are those of SPEC.md.
import { vi } from 'vitest';
import type { MediaItem, Project } from '../src/shared/types';

export const mediaItem = (id: string, o: Partial<MediaItem> = {}): MediaItem => ({
  id, name: `${id}.mp4`, type: 'video', duration: 20, width: 1920, height: 1080, hasAudio: true, fps: 30, previewFps: 30,
  size: 1000, createdAt: '', loudness: null, peak: null, codec: 'h264', hdr: false, alpha: false, derived: { audio: 'ready', video: 'ready', progress: 1 }, ...o,
});
export const emptyProject = (o: Partial<Project> = {}): Project => ({ id: 'p1', version: 1, name: 'Test', width: 1920, height: 1080, fps: 30, clips: [], audio: [], titles: [], ...o });

class FakeStorage {
  data = new Map<string, string>();
  limit = Infinity;
  get length() { return this.data.size; }
  key(i: number) { return [...this.data.keys()][i] ?? null; }
  getItem(k: string) { return this.data.get(k) ?? null; }
  setItem(k: string, v: string) { if (v.length > this.limit) throw new DOMException('full', 'QuotaExceededError'); this.data.set(k, v); }
  removeItem(k: string) { this.data.delete(k); }
}

/** Locks of all tabs of a browser. What a page holds goes with it. */
class FakeLocks {
  static held: { name: string; owner: FakeStorage }[] = [];
  static free = (owner: FakeStorage) => { FakeLocks.held = FakeLocks.held.filter((l) => l.owner !== owner); };
  constructor(private readonly owner: FakeStorage) {}
  async request(name: string, o: { mode?: string }, hold: () => Promise<void>): Promise<void> {
    if (o.mode !== 'shared' && FakeLocks.held.some((l) => l.name === name)) throw new DOMException('timed out', 'TimeoutError');
    const lock = { name, owner: this.owner };
    FakeLocks.held.push(lock);
    await hold();
    FakeLocks.held = FakeLocks.held.filter((l) => l !== lock);
  }
  query = async () => ({ held: FakeLocks.held.map(({ name }) => ({ name })) });
}

type Answer = { status: number; body?: unknown };

export class FakeServer {
  projects = new Map<string, Project>();
  media = new Map<string, MediaItem>();
  deleted = new Map<string, MediaItem>();
  /** Every saved state, by "id/version". */
  versions = new Map<string, Project>();
  log: string[] = [];
  /** Runs before a request reaches the server. Throw to lose the request. */
  before: (method: string, path: string) => void | Promise<void> = () => {};
  /** Runs after the server did its work. Throw to lose the answer. */
  after: (method: string, path: string) => void | Promise<void> = () => {};
  refuse: ((p: Project) => string | null) | null = null;
  private made = 1;

  puts = () => this.log.filter((l) => l.startsWith('PUT')).length;

  fetch = async (path: string, init: RequestInit = {}): Promise<Response> => {
    const method = init.method ?? 'GET';
    await this.before(method, path);
    this.log.push(`${method} ${path}`);
    const { status, body } = this.handle(method, path, init.body ? JSON.parse(init.body as string) : undefined);
    // Handed out as text, like a real answer: nothing is shared with the server's own state.
    const text = JSON.stringify(body);
    await this.after(method, path);
    return new Response(status === 204 ? null : text, { status, headers: { 'Content-Type': 'application/json' } });
  };

  private handle(method: string, path: string, body?: Project): Answer {
    const [, , kind, id, more] = path.split('?')[0].split('/');
    const missing = { status: 404, body: { error: 'It does not exist.' } };
    if (kind === 'media') {
      if (!id) return { status: 200, body: { media: [...this.media.values()] } };
      if (method === 'DELETE') {
        const item = this.media.get(id);
        if (!item) return missing;
        const user = [...this.projects.values()].find((p) => [...p.clips, ...p.audio].some((c) => c.mediaId === id));
        if (user) return { status: 409, body: { error: `It is used in "${user.name}".` } };
        this.media.delete(id);
        this.deleted.set(id, item);
        return { status: 204 };
      }
      if (more === 'restore') {
        const item = this.deleted.get(id) ?? this.media.get(id);
        if (!item) return missing;
        this.deleted.delete(id);
        this.media.set(id, item);
        return { status: 200, body: item };
      }
    }
    if (kind === 'exports') return { status: 200, body: { exports: [] } };
    if (method === 'POST') {
      const p = { ...body!, id: `n${this.made++}`, version: 1 };
      this.projects.set(p.id, p);
      return { status: 201, body: p };
    }
    const now = this.projects.get(id);
    if (!now) return missing;
    if (more === 'versions') { const p = this.versions.get(`${id}/${path.split('/').at(-1)}`); return p ? { status: 200, body: p } : missing; }
    if (method === 'DELETE') { this.projects.delete(id); return { status: 204 }; }
    if (method === 'PUT') {
      if (body!.version !== now.version) return { status: 409, body: { error: 'Changed somewhere else.' } };
      const unknown = [...body!.clips, ...body!.audio].find((c) => !this.media.has(c.mediaId));
      const error = unknown ? `The project uses media that does not exist (${unknown.mediaId}).` : this.refuse?.(body!);
      if (error) return { status: 400, body: { error } };
      const next = { ...body!, version: now.version + 1 };
      this.projects.set(id, next);
      this.versions.set(`${id}/${next.version}`, next);
    }
    return { status: 200, body: this.projects.get(id) };
  }
}

/** A tab: its own session storage and freshly loaded modules, but the storage and the server of all tabs. */
async function makeTab(server: FakeServer, storage: FakeStorage, session: FakeStorage, stubs: () => void = () => {}) {
  vi.resetModules();
  // A reloaded page takes the place of the one before.
  FakeLocks.free(session);
  vi.stubGlobal('navigator', { locks: new FakeLocks(session) });
  vi.stubGlobal('localStorage', storage);
  vi.stubGlobal('sessionStorage', session);
  vi.stubGlobal('fetch', server.fetch);
  vi.stubGlobal('EventSource', FakeEvents);
  stubs();
  const [store, save, sessions, media, uploads, draft] = await Promise.all([
    import('../src/client/state/store'), import('../src/client/state/save'), import('../src/client/state/session'),
    import('../src/client/state/media'), import('../src/client/state/uploads'), import('../src/client/state/draft'),
  ]);
  return { ...store, ...save, ...sessions, ...media, ...uploads, ...draft, session, state: () => store.useEditor.getState() };
}
/** `stubs` replaces more of the browser before anything is loaded. */
export async function openTab(server: FakeServer, storage: FakeStorage, session = new FakeStorage(), stubs?: () => void): Promise<Tab> {
  const tab = await makeTab(server, storage, session, stubs);
  tabs.push(tab);
  return tab;
}
const tabs: Tab[] = [];
/** The page is gone: nothing of it may still act. */
export async function killTab(tab: Tab): Promise<void> { tab.stopSaving(); await tab.closeProject(); FakeLocks.free(tab.session); }
export async function killAllTabs(): Promise<void> { for (const tab of tabs.splice(0)) await killTab(tab); }
export type Tab = Awaited<ReturnType<typeof makeTab>>;

export class FakeEvents extends EventTarget {
  static CLOSED = 2;
  static all: FakeEvents[] = [];
  readyState = 1;
  onopen: (() => void) | null = null;
  onerror: (() => void) | null = null;
  constructor() { super(); FakeEvents.all.push(this); }
  close() { this.readyState = 2; }
  send(type: string, data: unknown) { this.dispatchEvent(Object.assign(new Event(type), { data: JSON.stringify(data) })); }
}
export { FakeStorage };
