import { spawn, type ChildProcess } from "node:child_process";
import { createServer } from "node:net";
import { dirname } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));

export type Answer<T = Record<string, unknown>> = { status: number; body: T; headers: Headers };

/** The real app, started the way the hotel starts it: `npm start`. */
export class Hotel {
  readonly url: string;
  readonly #env: Record<string, string>;
  #process: ChildProcess | null = null;

  private constructor(url: string, env: Record<string, string>) {
    this.url = url;
    this.#env = env;
  }

  static async open(env: Record<string, string>): Promise<Hotel> {
    const port = await freePort();
    const hotel = new Hotel(`http://127.0.0.1:${port}`, { ...env, PORT: String(port) });
    await hotel.start();
    return hotel;
  }

  async start(): Promise<void> {
    let log = "";
    const child = spawn("npm", ["start"], {
      cwd: ROOT,
      env: { ...process.env, ...this.#env },
      detached: true, // Its own process group, so that `kill` reaches npm's child too.
      stdio: ["ignore", "pipe", "pipe"],
    });
    child.stdout!.on("data", (chunk) => (log += chunk));
    child.stderr!.on("data", (chunk) => (log += chunk));
    this.#process = child;
    for (let attempt = 0; attempt < 200; attempt++) {
      if (child.exitCode !== null) break;
      try {
        await fetch(`${this.url}/api/room`);
        return;
      } catch {
        await sleep(50);
      }
    }
    throw new Error(`The app did not start:\n${log}`);
  }

  /** SIGKILL is a crash: the app gets no chance to tidy up. */
  async stop(signal: NodeJS.Signals = "SIGKILL"): Promise<void> {
    const child = this.#process;
    if (!child?.pid || child.exitCode !== null) return;
    const gone = new Promise((resolve) => child.once("exit", resolve));
    process.kill(-child.pid, signal);
    await gone;
    for (let attempt = 0; attempt < 100; attempt++) {
      try {
        await fetch(this.url);
        await sleep(20);
      } catch {
        return;
      }
    }
  }

  async call<T = Record<string, unknown>>(
    method: string,
    path: string,
    body?: unknown,
  ): Promise<Answer<T>> {
    const response = await fetch(this.url + path, {
      method,
      ...(body === undefined
        ? {}
        : {
            headers: { "Content-Type": "application/json" },
            body: typeof body === "string" ? body : JSON.stringify(body),
          }),
    });
    const text = await response.text();
    return {
      status: response.status,
      body: (text ? JSON.parse(text) : null) as T,
      headers: response.headers,
    };
  }
}

export const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const probe = createServer();
    probe.once("error", reject);
    probe.listen(0, "127.0.0.1", () => {
      const address = probe.address();
      probe.close(() => resolve(typeof address === "object" && address ? address.port : 0));
    });
  });
}
