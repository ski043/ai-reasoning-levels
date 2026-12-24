// Puts the server together: opens the data folder, wires the parts, listens, and shuts everything down again.
import { createServer, type RequestListener, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { openDatabase } from './db';
import { codeOf, logError } from './errors';
import { Events } from './events';
import { createExportManager } from './export/index';
import { killAll } from './ffmpeg';
import { TempFiles } from './files';
import { bringKnownBack, clearFound, putUnknownAside } from './found';
import { answerBrokenRequest } from './http';
import { Media } from './media';
import { Presence } from './presence';
import { Projects } from './projects';
import { handle, type ServerContext } from './routes';
import { createSpeechManager } from './speech/index';
import { Storage } from './storage';

export interface AppOptions {
  /** 0: any free port. */
  port: number;
  /** Undefined: only this computer. */
  host: string | undefined;
  /** Absolute. */
  dataDir: string;
  /** Names besides its own that the server answers to. */
  allowedHosts: string[];
}
export interface App { port: number; stop(): Promise<void> }

const COLLECT_EVERY = 10 * 60_000;

export async function startApp(options: AppOptions): Promise<App> {
  // The port comes first: if this server already runs, the data folder must not be touched.
  let ready: (ctx: ServerContext) => void = () => {};
  const context = new Promise<ServerContext>((resolve) => { ready = resolve; });
  const { servers, port } = await listen(options, async (req, res) => { void handle(await context, req, res); });
  let ctx: ServerContext;
  try { ctx = await open(options); } catch (e) { for (const s of servers) s.close(); throw e; }
  ready(ctx);

  ctx.media.resume();
  ctx.exports.start();
  ctx.speech.start();
  const collect = async () => {
    try {
      ctx.projects.collect();
      await ctx.media.collect();
      await clearFound(ctx.dataDir);
      ctx.projects.removeBlank((id) => ctx.presence.count(id) > 0);
    } catch (e) { logError('cleaning up', e); }
  };
  void collect();
  const timer = setInterval(() => void collect(), COLLECT_EVERY).unref();

  return {
    port,
    async stop() {
      clearInterval(timer);
      for (const s of servers) s.close();
      ctx.events.close();
      ctx.media.close();
      ctx.speech.stop();
      await ctx.exports.stop();
      killAll();
      for (const s of servers) s.closeAllConnections();
      ctx.db.close();
    },
  };
}

async function open({ dataDir, allowedHosts }: AppOptions): Promise<ServerContext> {
  await mkdir(join(dataDir, 'exports'), { recursive: true });
  const db = openDatabase(dataDir);
  const temp = new TempFiles(join(dataDir, 'tmp'));
  await temp.clean();
  await bringKnownBack(dataDir, db);
  await putUnknownAside(dataDir, db);
  const events = new Events();
  // The parts know each other through this object, so it is filled step by step.
  const ctx = { dataDir, db, events, presence: new Presence(events), allowedHosts } as ServerContext;
  ctx.storage = new Storage(ctx);
  ctx.media = new Media(ctx, temp);
  ctx.projects = new Projects(ctx);
  ctx.exports = createExportManager(ctx);
  ctx.speech = createSpeechManager(ctx);
  await ctx.media.tidy();
  return ctx;
}

/**
 * Without a host the server can be reached from other computers too, because several people may work with it. The
 * loopback addresses are tried first: with a program already on 127.0.0.1, a listener on all addresses would start
 * without an error and never be reached.
 */
async function listen({ port, host }: AppOptions, listener: RequestListener): Promise<{ servers: Server[]; port: number }> {
  const servers: Server[] = [];
  const start = (address: string, at: number) => new Promise<number>((resolve, reject) => {
    const server = createServer({ requestTimeout: 0, headersTimeout: 60_000, keepAliveTimeout: 30_000, noDelay: true }, listener);
    // A client that asks before it sends a big file gets its "no" before the file; routes.ts sends the "yes".
    server.on('checkContinue', listener);
    server.on('clientError', answerBrokenRequest);
    server.once('error', reject);
    server.listen(at, address, () => {
      server.off('error', reject);
      server.on('error', (e) => logError('server', e));
      servers.push(server);
      resolve((server.address() as AddressInfo).port);
    });
  });
  if (host) return { port: await start(host, port), servers };
  let actual = port;
  for (const address of ['127.0.0.1', '::1']) {
    try { actual = await start(address, actual); } catch (e) {
      // No IPv6 on this computer is fine; somebody else on the same port is not.
      if (codeOf(e) === 'EADDRINUSE' || address === '127.0.0.1') { for (const s of servers) s.close(); throw e; }
    }
  }
  await Promise.all(servers.splice(0).map((s) => new Promise((resolve) => s.close(resolve))));
  try { await start('::', actual); } catch (e) {
    if (codeOf(e) === 'EADDRINUSE') throw e;
    await start('0.0.0.0', actual);
  }
  return { port: actual, servers };
}
