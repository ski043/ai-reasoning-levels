// Server-sent events: tells open editors about processing, exports and saves.
import type { IncomingMessage, ServerResponse } from 'node:http';

export class Events {
  private clients = new Set<ServerResponse>();
  private timer: NodeJS.Timeout;

  constructor() {
    this.timer = setInterval(() => {
      for (const res of this.clients) res.write(': ping\n\n');
    }, 15000);
    this.timer.unref();
  }

  connect(req: IncomingMessage, res: ServerResponse): void {
    res.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-store',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
    });
    res.write('retry: 1500\n\n');
    this.clients.add(res);
    req.on('close', () => this.clients.delete(res));
    res.on('error', () => this.clients.delete(res));
  }

  send(type: string, data: unknown): void {
    const msg = `event: ${type}\ndata: ${JSON.stringify(data)}\n\n`;
    for (const res of this.clients) res.write(msg);
  }

  close(): void {
    clearInterval(this.timer);
    for (const res of this.clients) res.end();
    this.clients.clear();
  }
}
