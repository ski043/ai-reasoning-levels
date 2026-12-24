// Starts the real server for tests: the bundle that `npm run build:server` makes, in its own process, on a free port,
// with its own data folder. Each test process builds its own copy, so tests never run old code and never disturb a
// server that somebody else started.
import { execFileSync, spawn, type ChildProcess } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { dirname, join } from 'node:path';

/** The project folder. This file may run bundled from somewhere below it. */
const root = (() => {
  let dir = import.meta.dirname;
  while (!existsSync(join(dir, 'package.json'))) dir = dirname(dir);
  return dir;
})();
const temp = join(root, '.tmp');
const work = join(temp, `test-${process.pid}`);
let bundle: string | undefined;

function build(): string {
  if (bundle) return bundle;
  bundle = join(work, 'server');
  sweep();
  execFileSync(process.execPath, [join(root, 'scripts/build.mjs'), '--server', `--outdir=${bundle}`], { stdio: ['ignore', 'ignore', 'inherit'] });
  return bundle;
}

/** Removes what test processes left behind that were killed. */
function sweep(): void {
  if (!existsSync(temp)) return;
  for (const name of readdirSync(temp)) {
    const pid = Number(/^test-(\d+)$/.exec(name)?.[1]);
    if (pid && !isAlive(pid)) rmSync(join(temp, name), { recursive: true, force: true });
  }
}

function isAlive(pid: number): boolean {
  try { process.kill(pid, 0); return true; } catch (e) { return (e as NodeJS.ErrnoException).code === 'EPERM'; }
}

const running = new Set<ChildProcess>();
process.once('exit', () => {
  for (const c of running) c.kill('SIGKILL');
  rmSync(work, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
});
// Vitest ends its workers with a signal, and then nothing runs at "exit".
for (const signal of ['SIGTERM', 'SIGINT', 'SIGHUP'] as const) process.once(signal, () => process.exit(1));

export interface ServerOptions {
  env?: Record<string, string>;
  /** Default: a new empty folder, removed at the end. */
  dataDir?: string;
  /** Default: any free port. */
  port?: number;
}

export interface TestServer {
  /** http://127.0.0.1:<port>, without a slash at the end. */
  url: string;
  port: number;
  dataDir: string;
  process: ChildProcess;
  /** Everything the server has printed so far. */
  log(): string;
  /** Asks it to stop (SIGTERM) and waits. Resolves to the time that took in ms. */
  stop(): Promise<number>;
  /** kill -9 */
  kill(): Promise<void>;
  /** Starts it again with the same data, port and environment. Stops it first if it still runs. */
  restart(): Promise<TestServer>;
}

export function newDataDir(): string {
  mkdirSync(work, { recursive: true });
  return mkdtempSync(join(work, 'data-'));
}

/** Resolves once the server answers. Rejects with its output when it ends instead. */
export function startServer(options: ServerOptions = {}): Promise<TestServer> {
  const dataDir = options.dataDir ?? newDataDir();
  const child = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', '--enable-source-maps', join(build(), 'index.js')], {
    cwd: root,
    env: { ...process.env, HOST: '', ...options.env, PORT: String(options.port ?? 0), DATA_DIR: dataDir },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  running.add(child);
  let output = '';
  const ended = new Promise<void>((done) => child.once('close', () => { running.delete(child); done(); }));
  return new Promise((done, fail) => {
    const listen = (data: Buffer) => {
      output += data.toString();
      const port = Number(/running at http:\/\/[^\s]*:(\d+)/.exec(output)?.[1]);
      if (!port) return;
      const stop = async () => { const t = performance.now(); child.kill('SIGTERM'); await ended; return performance.now() - t; };
      done({
        url: `http://127.0.0.1:${port}`, port, dataDir, process: child, log: () => output, stop,
        kill: async () => { child.kill('SIGKILL'); await ended; },
        restart: async () => { if (running.has(child)) await stop(); return startServer({ ...options, dataDir, port }); },
      });
    };
    child.stdout.on('data', listen);
    child.stderr.on('data', listen);
    void ended.then(() => fail(new Error(`The server ended: ${output}`)));
  });
}
