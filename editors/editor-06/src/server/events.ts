// Server-sent events: tells every open editor what changed.
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { TranscriptNews } from '@shared/speech';
import type { ExportJob, MediaItem } from '@shared/types';

export interface EventMap {
  media: MediaItem;
  'media-removed': { id: string };
  project: { id: string; version: number };
  'project-removed': { id: string };
  export: ExportJob;
  'export-removed': { id: string };
  /** `count`: how many editors have it open now. */
  presence: { projectId: string; count: number };
  transcript: TranscriptNews;
  /** Nothing is left of it. */
  'transcript-removed': { mediaId: string };
}

const HEARTBEAT = 15_000;
/** A client that reads nothing is cut off; it reconnects and loads everything again. */
const MAX_BACKLOG = 4 << 20;

export class Events {
  private clients = new Set<ServerResponse>();
  private listeners: { [K in keyof EventMap]?: ((data: EventMap[K]) => void)[] } = {};
  private timer = setInterval(() => this.write(': still here\n\n'), HEARTBEAT).unref();

  connect(req: IncomingMessage, res: ServerResponse) {
    res.writeHead(200, { 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-store', 'X-Accel-Buffering': 'no' });
    if (req.method === 'HEAD') { res.end(); return; }
    res.write('retry: 1000\n: connected\n\n');
    this.clients.add(res);
    const gone = () => this.clients.delete(res);
    res.once('close', gone);
    res.once('error', gone);
  }

  /** For other parts of the server. */
  on<K extends keyof EventMap>(type: K, listener: (data: EventMap[K]) => void) {
    const list: ((data: EventMap[K]) => void)[] = this.listeners[type] ??= [];
    list.push(listener);
  }

  emit<K extends keyof EventMap>(type: K, data: EventMap[K]) {
    this.listeners[type]?.forEach((listener) => listener(data));
    if (this.clients.size) this.write(`event: ${type}\ndata: ${JSON.stringify(data)}\n\n`);
  }

  private write(text: string) {
    for (const res of this.clients) {
      if (res.writableLength > MAX_BACKLOG) res.destroy(); else res.write(text);
    }
  }

  close() {
    clearInterval(this.timer);
    for (const res of this.clients) res.end();
    this.clients.clear();
  }
}
