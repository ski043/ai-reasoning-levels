// Who has which project open right now. Editors say so again and again; whoever falls silent has left.
import type { Events } from './events';

/** Browsers wake hidden pages only once a minute, so an editor in the background needs more time than that. */
const SILENCE = 90_000;
/** More are not counted; no real group of people comes near this. */
const MOST = 1000;

export class Presence {
  /** For each project the editors and when they count as gone. */
  private readonly rooms = new Map<string, Map<string, NodeJS.Timeout>>();

  constructor(private readonly events: Events, private readonly silence = SILENCE) {
    events.on('project-removed', ({ id }) => {
      for (const timer of this.rooms.get(id)?.values() ?? []) clearTimeout(timer);
      this.rooms.delete(id);
    });
  }

  /** `client` has the project open. Returns how many others have. */
  here(projectId: string, client: string): number {
    const room = this.rooms.get(projectId) ?? new Map<string, NodeJS.Timeout>();
    this.rooms.set(projectId, room);
    const known = room.get(client);
    if (known) known.refresh();
    else if (room.size < MOST) {
      room.set(client, setTimeout(() => this.left(projectId, client), this.silence).unref());
      this.tell(projectId, room.size);
    }
    return room.size - (room.has(client) ? 1 : 0);
  }

  left(projectId: string, client: string): void {
    const room = this.rooms.get(projectId), timer = room?.get(client);
    if (!room || !timer) return;
    clearTimeout(timer);
    room.delete(client);
    if (!room.size) this.rooms.delete(projectId);
    this.tell(projectId, room.size);
  }

  /** So many have it open. */
  count(projectId: string): number { return this.rooms.get(projectId)?.size ?? 0; }

  private tell(projectId: string, count: number): void { this.events.emit('presence', { projectId, count }); }
}
