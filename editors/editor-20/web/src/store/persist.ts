/**
 * Saving. Every change is first written to the browser's storage (instantly) and
 * then to the server, so nothing is lost by a reload or a short outage.
 */
import { ApiError, api } from '../api.ts';
import type { Project } from '../../../shared/types.ts';

export type SaveState = 'saved' | 'saving' | 'unsaved' | 'offline' | 'conflict' | 'error';

interface Draft { version: number; project: Project; sent: string | null }

const key = (id: string) => `kerf.draft.${id}`;
/** What matters for comparing two copies of a project: everything but id, version and server extras. */
export const body = (p: Project) => {
  const { id: _i, version: _v, ...rest } = p as Project & { updatedAt?: string };
  delete (rest as any).updatedAt;
  return JSON.stringify(rest, (_k, v) => (v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => (a < b ? -1 : 1))) : v));
};

export function readDraft(id: string): Draft | null {
  try { return JSON.parse(localStorage.getItem(key(id)) ?? 'null'); } catch { return null; }
}
export const clearDraft = (id: string) => localStorage.removeItem(key(id));

export interface SaverHooks {
  onState: (s: SaveState, message?: string) => void;
  onVersion: (id: string, version: number) => void;
  onConflict: (theirs: Project) => void;
}

export class Saver {
  private current: Project | null = null;
  private version = 0;
  private savedBody = '';
  private sent: string | null = null;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private inFlight: Promise<void> | null = null;
  private blocked = false;
  private hooks: SaverHooks;

  constructor(hooks: SaverHooks) { this.hooks = hooks; }

  /** Begin with a project as the server has it. */
  attach(server: Project): void {
    if (this.timer) clearTimeout(this.timer);
    this.current = server;
    this.version = server.version;
    this.savedBody = body(server);
    this.sent = null;
    this.blocked = false;
    this.hooks.onState('saved');
  }

  /** Forget the project, for example after deleting it. */
  detach(): void {
    if (this.timer) clearTimeout(this.timer);
    this.current = null;
  }

  get dirty(): boolean { return !!this.current && body(this.current) !== this.savedBody; }

  private writeDraft(): void {
    if (!this.current) return;
    const draft: Draft = { version: this.version, project: this.current, sent: this.sent };
    try { localStorage.setItem(key(this.current.id), JSON.stringify(draft)); } catch { /* storage full: the server save still runs */ }
  }

  change(project: Project): void {
    this.current = project;
    this.writeDraft();
    if (this.blocked) return;
    this.hooks.onState('unsaved');
    this.plan(350);
  }

  private plan(delay: number): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => void this.flush(), delay);
  }

  /** Save now. Resolves when the newest state is on the server (or cannot be). */
  async flush(): Promise<void> {
    if (this.timer) { clearTimeout(this.timer); this.timer = null; }
    while (this.inFlight) await this.inFlight;
    if (!this.current || this.blocked || !this.dirty) {
      if (this.current && !this.blocked && !this.dirty) { clearDraft(this.current.id); this.hooks.onState('saved'); }
      return;
    }
    const project = this.current;
    const sending = body(project);
    this.sent = sending;
    this.writeDraft();
    this.hooks.onState('saving');
    this.inFlight = (async () => {
      try {
        const saved = await api.saveProject({ ...project, version: this.version });
        if (this.current?.id !== project.id) return;
        this.version = saved.version;
        this.savedBody = sending;
        this.hooks.onVersion(project.id, saved.version);
        if (body(this.current) === sending) { clearDraft(project.id); this.hooks.onState('saved'); }
        else { this.writeDraft(); this.plan(150); }
      } catch (err) {
        const e = err as ApiError;
        if (e.status === 409) await this.resolve(project.id, sending);
        else if (e.status === 400) this.hooks.onState('error', e.message);
        else if (e.status === 404) { this.blocked = true; this.hooks.onState('error', 'This project was deleted elsewhere'); }
        else { this.hooks.onState('offline'); this.plan(2000); }
      }
    })();
    await this.inFlight;
    this.inFlight = null;
  }

  private async resolve(id: string, sending: string): Promise<void> {
    try {
      const theirs = await api.getProject(id);
      if (body(theirs) === sending) {
        // Our earlier save arrived but its answer was lost.
        this.version = theirs.version;
        this.savedBody = sending;
        this.hooks.onVersion(id, theirs.version);
        this.plan(10);
        return;
      }
      this.blocked = true;
      this.hooks.onState('conflict');
      this.hooks.onConflict(theirs);
    } catch {
      this.hooks.onState('offline');
      this.plan(2000);
    }
  }

  keepMine(theirs: Project): void {
    this.version = theirs.version;
    this.savedBody = body(theirs);
    this.blocked = false;
    this.hooks.onVersion(theirs.id, theirs.version);
    this.plan(0);
  }

  /** Called when the page is going away: store the draft and try a last save. */
  leave(): void {
    if (!this.current || !this.dirty || this.blocked) return;
    const project = this.current;
    this.sent = body(project);
    this.writeDraft();
    const payload = { ...project, version: this.version };
    if (JSON.stringify(payload).length < 60000 && !this.inFlight) void api.saveProject(payload, { keepalive: true }).catch(() => {});
  }
}

/** On opening, decide whether the browser holds newer work than the server. */
export function recover(server: Project): { project: Project; recovered: boolean; discarded: Project | null } {
  const draft = readDraft(server.id);
  if (!draft) return { project: server, recovered: false, discarded: null };
  const mine = body(draft.project);
  if (mine === body(server)) { clearDraft(server.id); return { project: server, recovered: false, discarded: null }; }
  if (draft.version === server.version || (draft.sent && draft.sent === body(server))) {
    return { project: { ...draft.project, id: server.id, version: server.version }, recovered: true, discarded: null };
  }
  clearDraft(server.id);
  return { project: server, recovered: false, discarded: draft.project };
}
