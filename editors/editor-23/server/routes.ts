// The router. Route handlers live in routes-*.ts.
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { ProjectRepo } from './db.ts';
import type { FontStore } from './fonts/store.ts';
import { refusal } from './guard.ts';
import { badRequest, HttpError, notFound, refuse, sendJson } from './http.ts';
import type { Ingest } from './media/ingest.ts';
import type { Processor } from './media/process.ts';
import type { MediaStore } from './media/store.ts';
import { exportRoutes } from './routes-exports.ts';
import { fontRoutes } from './routes-fonts.ts';
import { mediaRoutes } from './routes-media.ts';
import { projectRoutes } from './routes-projects.ts';
import { serveStatic } from './routes-static.ts';
import { isDiskFull } from './space.ts';
import type { ExportManager, Transcriber } from './types.ts';

export interface App {
  projects: ProjectRepo;
  store: MediaStore;
  processor: Processor;
  ingest: Ingest;
  exports: ExportManager;
  transcriber: Transcriber;
  fonts: FontStore;
}

export interface Context {
  app: App;
  req: IncomingMessage;
  res: ServerResponse;
  /** values of the ":name" parts of the route */
  params: Record<string, string>;
  query: URLSearchParams;
}

export interface Route {
  method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  /** e.g. "/api/media/:id/strip/:n" */
  path: string;
  run: (c: Context) => Promise<void> | void;
}

const DISK_FULL = 'The disk is full. Delete finished exports or unused files to make room, then try again.';

export function createRouter(app: App): (req: IncomingMessage, res: ServerResponse) => void {
  const routes = [...mediaRoutes, ...projectRoutes, ...exportRoutes, ...fontRoutes].map((r) => ({ ...r, parts: r.path.split('/') }));

  async function handle(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const refused = refusal(req);
    if (refused) throw new HttpError(403, refused, { connection: 'close' });
    // split by hand: a URL parser would resolve ".." and read "//host" as another origin
    const url = req.url ?? '/';
    const q = url.indexOf('?');
    const pathname = q < 0 ? url : url.slice(0, q);
    const query = new URLSearchParams(q < 0 ? '' : url.slice(q + 1));
    const method = req.method === 'HEAD' ? 'GET' : req.method ?? 'GET';

    if (pathname !== '/api' && !pathname.startsWith('/api/')) return serveStatic(req, res, pathname);

    const parts = pathname.replace(/(.)\/$/, '$1').split('/');
    const matches = routes.filter((r) => r.parts.length === parts.length && r.parts.every((p, i) => (p.startsWith(':') ? parts[i] !== '' : p === parts[i])));
    if (!matches.length) throw notFound();
    // a literal part wins over a parameter ("/api/media/generate")
    matches.sort((a, b) => a.path.split(':').length - b.path.split(':').length);
    const route = matches.find((r) => r.method === method);
    if (!route) {
      throw new HttpError(405, 'That is not possible with this address.', { allow: [...new Set(matches.map((r) => r.method))].join(', ') });
    }
    const params: Record<string, string> = {};
    for (const [i, p] of route.parts.entries()) {
      if (!p.startsWith(':')) continue;
      try {
        params[p.slice(1)] = decodeURIComponent(parts[i]);
      } catch {
        throw badRequest('The address is not valid.');
      }
    }
    await route.run({ app, req, res, params, query });
  }

  return (req, res) => {
    res.on('error', () => {});
    handle(req, res).catch((error: unknown) => {
      const known = error instanceof HttpError;
      const full = !known && isDiskFull(error);
      if (!known) console.error(`${req.method} ${req.url} failed:`, error);
      if (res.headersSent) {
        res.destroy();
        return;
      }
      const status = known ? error.status : full ? 507 : 500;
      const message = known ? error.message : full ? DISK_FULL : 'Something went wrong on the server.';
      // answering while the client still sends needs the rest of the body to be thrown away
      const sending = !req.complete && (req.headers['content-length'] !== undefined || req.headers['transfer-encoding'] !== undefined);
      if (sending) refuse(req, res, status, message);
      else sendJson(res, status, { error: message }, known ? error.headers : {});
    });
  };
}
