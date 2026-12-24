import type { IncomingMessage, ServerResponse } from 'node:http';
import { warn } from '../config.ts';
import { HttpError } from '../errors.ts';
import { sendError } from './reply.ts';

export interface Call {
  req: IncomingMessage;
  res: ServerResponse;
  url: URL;
  params: Record<string, string>;
}

type Handler = (call: Call) => Promise<void> | void;

interface Route {
  method: string;
  parts: string[];
  handler: Handler;
}

/** Finds the handler for a path like /api/media/:id/file. */
export class Router {
  private routes: Route[] = [];
  private fallback: Handler;

  constructor(fallback: Handler) {
    this.fallback = fallback;
  }

  on(method: string, pattern: string, handler: Handler): this {
    this.routes.push({ method, parts: pattern.split('/').filter(Boolean), handler });
    return this;
  }

  private match(route: Route, parts: string[]): Record<string, string> | null {
    if (route.parts.length !== parts.length) return null;
    const params: Record<string, string> = {};
    for (let i = 0; i < parts.length; i++) {
      const wanted = route.parts[i];
      if (wanted.startsWith(':')) params[wanted.slice(1)] = parts[i];
      else if (wanted !== parts[i]) return null;
    }
    return params;
  }

  private async answer(req: IncomingMessage, res: ServerResponse): Promise<void> {
    let url: URL;
    let parts: string[];
    try {
      url = new URL(req.url ?? '/', 'http://localhost');
      parts = url.pathname.split('/').filter(Boolean).map(decodeURIComponent);
    } catch {
      throw new HttpError(400, 'This address is not valid.');
    }
    const method = req.method === 'HEAD' ? 'GET' : req.method ?? 'GET';
    if (method !== 'GET' && req.headers['sec-fetch-site'] === 'cross-site') throw new HttpError(403, 'Other websites may not change anything here.');
    const allowed: string[] = [];
    for (const route of this.routes) {
      const params = this.match(route, parts);
      if (!params) continue;
      if (route.method === method) return route.handler({ req, res, url, params });
      allowed.push(route.method);
    }
    if (allowed.length > 0) {
      res.setHeader('Allow', allowed.join(', '));
      throw new HttpError(405, `${method} is not possible here.`);
    }
    if (parts[0] === 'api') throw new HttpError(404, 'This address does not exist.');
    if (method !== 'GET') throw new HttpError(405, `${method} is not possible here.`);
    return this.fallback({ req, res, url, params: {} });
  }

  handle = (req: IncomingMessage, res: ServerResponse): void => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    this.answer(req, res).catch((error: unknown) => {
      if (res.destroyed || (req.destroyed && !req.complete)) return;
      if (!(error instanceof HttpError)) warn(req.method, req.url, error);
      // A client that is still sending would otherwise miss the answer.
      if (!req.complete) req.resume();
      sendError(res, error);
    });
  };
}
