import { type ChildProcess, spawn } from "node:child_process";
import { once } from "node:events";
import { existsSync, mkdirSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Booking } from "../../../lib/booking/types.ts";

const PROJECT = join(import.meta.dirname, "../../..");
const BUILD = process.env.NEXT_DIST_DIR || ".next";

/** The reason to skip the HTTP tests, or false if they can run. */
export const NO_BUILD = existsSync(join(PROJECT, BUILD, "BUILD_ID"))
  ? false
  : `There is no production build in ${BUILD}. Run "npm run build" first to include the HTTP tests.`;

export interface Answer<Body> {
  status: number;
  body: Body;
  headers: Headers;
}

interface ServerOptions {
  /** Relative to the temporary folder of this test run. The same name means the same bookings. */
  dataDir: string;
  /** Undefined leaves the variable out. */
  holdSeconds?: number;
  /** Starts the server with a clock that is fast by this much. */
  clockAheadMs?: number;
  /** Starts the server with a clock that only moves when the test moves it. */
  clock?: SteeredClock;
  /** Where the server stands. The room must not care. Default: a place where it is already tomorrow. */
  timeZone?: string;
}

/** The first server creates it. */
const temporaryFolder = join(tmpdir(), `mitzihorn-http-${process.pid}`);
const runningServers = new Set<RealServer>();

/** Stops whatever is still running and removes all test data. */
export async function cleanUp(): Promise<void> {
  await Promise.all([...runningServers].map((server) => server.kill()));
  rmSync(temporaryFolder, { recursive: true, force: true });
}

/** A clock that several servers can share and that stands still until the test sets it. */
export class SteeredClock {
  readonly file: string;
  now = 0;

  constructor(name: string, time: string | number) {
    mkdirSync(temporaryFolder, { recursive: true });
    this.file = join(temporaryFolder, `${name}.clock`);
    this.set(time);
  }

  set(time: string | number): void {
    this.now = new Date(time).getTime();
    // Renaming keeps a server from ever reading a half-written time.
    writeFileSync(`${this.file}.new`, String(this.now));
    renameSync(`${this.file}.new`, this.file);
  }

  advance(milliseconds: number): void {
    this.set(this.now + milliseconds);
  }
}

/** The production server, in a process of its own, as a guest meets it. */
export class RealServer {
  readonly api: string;
  private readonly process: ChildProcess;
  private readonly exited: Promise<unknown>;
  private output = "";

  private constructor(port: number, options: ServerOptions) {
    this.api = `http://127.0.0.1:${port}/api`;
    const environment: NodeJS.ProcessEnv = {
      ...process.env,
      PORT: String(port),
      DATA_DIR: join(temporaryFolder, options.dataDir),
      NEXT_TELEMETRY_DISABLED: "1",
      TZ: options.timeZone ?? "Pacific/Kiritimati",
    };
    delete environment.HOLD_SECONDS;
    // The test runner's own settings are not meant for the server.
    delete environment.NODE_TEST_CONTEXT;
    if (options.holdSeconds !== undefined) environment.HOLD_SECONDS = String(options.holdSeconds);
    if (options.clockAheadMs) {
      environment.CLOCK_AHEAD_MS = String(options.clockAheadMs);
      environment.NODE_OPTIONS = `--require "${join(import.meta.dirname, "fastClock.cjs")}"`;
    }
    if (options.clock) {
      environment.CLOCK_FILE = options.clock.file;
      environment.NODE_OPTIONS = `--require "${join(import.meta.dirname, "steeredClock.cjs")}"`;
    }
    this.process = spawn(process.execPath, ["node_modules/next/dist/bin/next", "start"], {
      cwd: PROJECT,
      env: environment,
      stdio: ["ignore", "pipe", "pipe"],
    });
    this.process.stdout!.on("data", (text) => (this.output += text));
    this.process.stderr!.on("data", (text) => (this.output += text));
    this.exited = once(this.process, "exit");
    runningServers.add(this);
  }

  static async start(options: ServerOptions): Promise<RealServer> {
    const server = new RealServer(await freePort(), options);
    await server.waitUntilReady();
    return server;
  }

  /** Ends the server like a power cut: no warning, no time to tidy up. */
  async kill(): Promise<void> {
    this.process.kill("SIGKILL");
    await this.exited;
    runningServers.delete(this);
  }

  /** Ends the server the normal way. */
  async stop(): Promise<void> {
    this.process.kill("SIGTERM");
    await this.exited;
    runningServers.delete(this);
  }

  async request<Body = Booking>(method: string, path: string, body?: unknown): Promise<Answer<Body>> {
    const isRaw = typeof body === "string" || body instanceof Uint8Array;
    const response = await fetch(this.api + path, {
      method,
      headers: body === undefined ? undefined : { "Content-Type": "application/json" },
      body: body === undefined ? undefined : isRaw ? (body as BodyInit) : JSON.stringify(body),
    });
    const text = await response.text();
    return { status: response.status, body: text === "" ? undefined : JSON.parse(text), headers: response.headers };
  }

  book(guestName: string, checkIn: string, checkOut: string, extra: Record<string, unknown> = {}) {
    return this.request("POST", "/bookings", { guestName, checkIn, checkOut, ...extra });
  }

  async list(): Promise<Booking[]> {
    return (await this.request<{ bookings: Booking[] }>("GET", "/bookings")).body.bookings;
  }

  private async waitUntilReady(): Promise<void> {
    const deadline = Date.now() + 20_000;
    while (Date.now() < deadline && this.process.exitCode === null) {
      try {
        if ((await fetch(`${this.api}/room`)).ok) return;
      } catch {
        // Not listening yet.
      }
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
    await this.kill();
    throw new Error(`The server did not start:\n${this.output}`);
  }
}

async function freePort(): Promise<number> {
  const probe = createServer().listen(0, "127.0.0.1");
  await once(probe, "listening");
  const { port } = probe.address() as { port: number };
  probe.close();
  await once(probe, "close");
  return port;
}
